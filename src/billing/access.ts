/**
 * Accesso all'app: 15 giorni di prova, poi acquisto una tantum (5 CHF) sullo store.
 * Funzioni pure (testabili): stato calcolato dalla data di inizio della prova e dall'acquisto.
 */

export const TRIAL_DAYS = 15;
/** Stesso id su App Store Connect e Google Play (prodotto non consumabile / acquisto singolo). */
export const FULL_PRODUCT_ID = 'ch.ticinoweb.healthcoach.full';

const DAY = 24 * 60 * 60 * 1000;

export type AccessStatus = 'trial' | 'expired' | 'purchased' | 'grandfathered';

export interface AccessState {
  status: AccessStatus;
  /** Giorni di prova rimasti (0 se finita o se non c'è prova). */
  daysLeft: number;
  /** Il coach (chat, voce, notifiche) è utilizzabile. */
  hasAccess: boolean;
}

export function computeAccess(i: {
  trialStartedAt: number | null;
  purchased: boolean;
  grandfathered: boolean;
  now: number;
}): AccessState {
  if (i.purchased) return { status: 'purchased', daysLeft: 0, hasAccess: true };
  if (i.grandfathered) return { status: 'grandfathered', daysLeft: 0, hasAccess: true };
  const start = i.trialStartedAt ?? i.now;
  const left = Math.ceil((start + TRIAL_DAYS * DAY - i.now) / DAY);
  if (left > 0) return { status: 'trial', daysLeft: Math.min(left, TRIAL_DAYS), hasAccess: true };
  return { status: 'expired', daysLeft: 0, hasAccess: false };
}
