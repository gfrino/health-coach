import { featureFlags } from '@/config/featureFlags';

/**
 * Pagamento: 15 giorni di prova, poi acquisto una tantum con expo-iap (vedi access.ts,
 * accessStore.ts, billingStore.ts). Disattivabile con featureFlags.billingEnabled.
 */
export const isBillingEnabled = () => featureFlags.billingEnabled;
