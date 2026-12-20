/**
 * Feature flag compilati nell'app. Attivabili anche via EAS Update (sono solo JS).
 */
export const featureFlags = {
  /** Prova di 15 giorni, poi acquisto una tantum (dalla 1.50.0). */
  billingEnabled: true,
  /** Push remote per annunci non sanitari (richiede backend configurato). */
  remotePushAnnouncements: false,
  /** Integrazione Withings visibile anche in produzione (finché è false: solo dev/preview). */
  withings: false,
} as const;
