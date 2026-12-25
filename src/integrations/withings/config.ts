import { betaEnabled } from '@/config/betaFlags';
import { env } from '@/config/env';
import { featureFlags } from '@/config/featureFlags';

/**
 * Configurazione pubblica dell'integrazione Withings (nessun segreto: il client_secret vive solo
 * nel backend su EAS Hosting, vedi backend/README.md).
 */

/** Client ID dell'app registrata su developer.withings.com (pubblico). Vuoto = integrazione spenta. */
export const WITHINGS_CLIENT_ID =
  'a889b50bc292825d4d5d12a46ac7f28d3de4b51109376a5fb95722ae87b80c24';

/** Backend AlbA su EAS Hosting (solo scambio/rinnovo token, nessun dato di salute). */
export const ALBA_BACKEND_URL = 'https://alba-backend.expo.app';

/** Redirect URI registrato su Withings: la route del backend rimanda all'app. */
export const WITHINGS_REDIRECT_URI = `${ALBA_BACKEND_URL}/withings/callback`;

/** Dove il backend rimanda il browser alla fine del login (schema `healthcoach`). */
export const WITHINGS_APP_RETURN_URL = 'healthcoach://withings-auth';

export const WITHINGS_AUTHORIZE_URL = 'https://account.withings.com/oauth2_user/authorize2';
export const WITHINGS_API_URL = 'https://wbsapi.withings.net';

/**
 * Permessi chiesti all'utente: profilo/dispositivi, misure, attività (include il sonno).
 * Niente user.sleepevents: sono notifiche di andata a letto/risveglio che AlbA non usa.
 */
export const WITHINGS_SCOPES = ['user.info', 'user.metrics', 'user.activity'];

/**
 * Visibile solo se configurata e, finché non è pronta, solo nelle build di sviluppo/anteprima
 * (o con il flag acceso, o con le funzioni beta attivate sul telefono).
 */
export function withingsEnabled(): boolean {
  if (!WITHINGS_CLIENT_ID) return false;
  return featureFlags.withings || env.variant !== 'production' || betaEnabled();
}

/** Il pulsante "account demo" di Withings (mode=demo) serve solo per i test. */
export function withingsDemoAvailable(): boolean {
  return env.variant !== 'production' || __DEV__;
}
