import { create } from 'zustand';

import { featureFlags } from '@/config/featureFlags';

import { FULL_PRODUCT_ID, type AccessState } from './access';
import { loadAccess, savePurchased } from './accessStore';

/**
 * Acquisto una tantum con expo-iap (StoreKit 2 / Google Play Billing), direttamente tra il
 * telefono e lo store: nessun server nostro.
 */

type Iap = typeof import('expo-iap');
const iap = (): Iap =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('expo-iap') as Iap;

interface BillingState extends AccessState {
  ready: boolean;
  /** Prezzo localizzato dallo store (es. "CHF 5.00"); null finché non arriva. */
  price: string | null;
  busy: boolean;
  error: string | null;
  init: (onboardingCompleted: boolean) => Promise<void>;
  buy: () => Promise<void>;
  restore: () => Promise<boolean>;
  /** Carica il prezzo se manca (es. utenti storici, che all'avvio non contattano lo store). */
  loadPrice: () => Promise<void>;
}

let connected = false;
let listeners: { remove: () => void }[] = [];

const isFull = (p: { productId: string; purchaseState?: string }) =>
  p.productId === FULL_PRODUCT_ID && p.purchaseState !== 'pending';

export const useBillingStore = create<BillingState>((set, get) => {
  const markPurchased = async () => {
    await savePurchased();
    set({ status: 'purchased', hasAccess: true, daysLeft: 0, busy: false, error: null });
  };

  const connect = async (): Promise<boolean> => {
    if (connected) return true;
    const m = iap();
    await m.initConnection();
    connected = true;
    listeners.forEach((l) => l.remove());
    listeners = [
      m.purchaseUpdatedListener((purchase) => {
        if (!isFull(purchase)) return;
        void m
          .finishTransaction({ purchase, isConsumable: false })
          .catch(() => undefined)
          .then(markPurchased);
      }),
      m.purchaseErrorListener((e) => {
        const cancelled = e.code === m.ErrorCode.UserCancelled;
        set({ busy: false, error: cancelled ? null : (e.message ?? 'error') });
      }),
    ];
    return true;
  };

  /** Acquisto già fatto (anche su un altro telefono con lo stesso account dello store). */
  const checkOwned = async (): Promise<boolean> => {
    const purchases = await iap().getAvailablePurchases();
    const owned = purchases.find(isFull);
    if (!owned) return false;
    await iap()
      .finishTransaction({ purchase: owned, isConsumable: false })
      .catch(() => undefined);
    await markPurchased();
    return true;
  };

  const fetchPrice = async () => {
    const products = await iap().fetchProducts({ skus: [FULL_PRODUCT_ID], type: 'in-app' });
    const product = products?.find((p) => p.id === FULL_PRODUCT_ID);
    if (product) set({ price: product.displayPrice });
  };

  return {
    status: 'trial',
    daysLeft: 0,
    hasAccess: true,
    ready: false,
    price: null,
    busy: false,
    error: null,

    init: async (onboardingCompleted) => {
      const access = await loadAccess(onboardingCompleted);
      set({ ...access, ready: true });
      if (!featureFlags.billingEnabled || access.status === 'purchased') return;
      if (access.status === 'grandfathered') return;
      try {
        await connect();
        if (await checkOwned()) return;
        await fetchPrice();
      } catch {
        // store non raggiungibile (offline, simulatore): resta lo stato locale
      }
    },

    buy: async () => {
      if (get().busy) return;
      set({ busy: true, error: null });
      try {
        await connect();
        await iap().requestPurchase({
          request: { apple: { sku: FULL_PRODUCT_ID }, google: { skus: [FULL_PRODUCT_ID] } },
          type: 'in-app',
        });
        // L'esito arriva da purchaseUpdatedListener / purchaseErrorListener.
      } catch (e) {
        set({ busy: false, error: e instanceof Error ? e.message : 'error' });
      }
    },

    restore: async () => {
      set({ busy: true, error: null });
      try {
        await connect();
        await iap()
          .restorePurchases()
          .catch(() => undefined);
        const owned = await checkOwned();
        set({ busy: false });
        return owned;
      } catch (e) {
        set({ busy: false, error: e instanceof Error ? e.message : 'error' });
        return false;
      }
    },

    loadPrice: async () => {
      if (get().price || get().status === 'purchased') return;
      try {
        await connect();
        await fetchPrice();
      } catch {
        // store non raggiungibile: il pulsante resta senza prezzo
      }
    },
  };
});
