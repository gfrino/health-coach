import * as SecureStore from 'expo-secure-store';

import { featureFlags } from '@/config/featureFlags';

import { computeAccess, type AccessState } from './access';

/**
 * Dati della prova e dell'acquisto nel portachiavi del telefono (su iPhone restano anche
 * reinstallando l'app, così la prova non riparte). Nessun server: l'acquisto lo conferma lo store.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};
const KEYS = {
  trialStartedAt: 'alba.trialStartedAt',
  purchased: 'alba.purchased',
  grandfathered: 'alba.grandfathered',
};

/**
 * Chi aveva già completato l'onboarding prima dell'arrivo del pagamento (versione 1.50.0)
 * resta gratis per sempre (decisione del titolare).
 */
export const GRANDFATHER_EXISTING_USERS = true;

const FULL_ACCESS: AccessState = { status: 'purchased', daysLeft: 0, hasAccess: true };

async function read(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key, OPTIONS);
  } catch {
    return null;
  }
}

async function write(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value, OPTIONS);
  } catch {
    // portachiavi non disponibile: si riprova al prossimo avvio
  }
}

/**
 * Stato attuale. Al primo avvio con il pagamento attivo fa partire la prova, oppure segna come
 * "già utente" chi aveva completato l'onboarding prima.
 */
export async function loadAccess(
  onboardingCompleted: boolean,
  now = Date.now(),
): Promise<AccessState> {
  if (!featureFlags.billingEnabled) return FULL_ACCESS;
  let started = Number(await read(KEYS.trialStartedAt)) || null;
  let grandfathered = (await read(KEYS.grandfathered)) === '1';
  if (started == null && !grandfathered) {
    if (GRANDFATHER_EXISTING_USERS && onboardingCompleted) {
      grandfathered = true;
      await write(KEYS.grandfathered, '1');
    } else {
      started = now;
      await write(KEYS.trialStartedAt, String(now));
    }
  }
  return computeAccess({
    trialStartedAt: started,
    purchased: (await read(KEYS.purchased)) === '1',
    grandfathered,
    now,
  });
}

export async function savePurchased(): Promise<void> {
  await write(KEYS.purchased, '1');
}

/** Per i controlli in background (notifiche): niente connessione allo store. */
export async function hasAccessNow(onboardingCompleted: boolean): Promise<boolean> {
  return (await loadAccess(onboardingCompleted)).hasAccess;
}
