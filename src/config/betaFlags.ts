import * as SecureStore from 'expo-secure-store';

/**
 * Funzioni in prova attivabili solo sul singolo telefono (gesto nascosto in Impostazioni:
 * 7 tocchi sulla versione). Servono a provare in produzione funzioni non ancora pubbliche,
 * es. Withings in attesa dell'accordo con Withings.
 */
const KEY = 'hc.beta.enabled';

export function betaEnabled(): boolean {
  try {
    return SecureStore.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setBetaEnabled(enabled: boolean): void {
  try {
    SecureStore.setItem(KEY, enabled ? '1' : '0');
  } catch {
    // Non critico: resta lo stato precedente.
  }
}
