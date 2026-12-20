import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import {
  ALBA_BACKEND_URL,
  WITHINGS_APP_RETURN_URL,
  WITHINGS_AUTHORIZE_URL,
  WITHINGS_CLIENT_ID,
  WITHINGS_REDIRECT_URI,
  WITHINGS_SCOPES,
} from './config';
import { clearTokens, loadTokens, saveTokens, type WithingsTokens } from './tokenStore';

/**
 * OAuth Withings. Il login avviene sulla pagina ufficiale di Withings (mai password nell'app).
 * Codice → token e rinnovo passano dal backend AlbA perché Withings richiede il client_secret;
 * le chiamate ai dati vanno poi direttamente dal telefono a Withings.
 */

/** Rinnova il token se scade entro 5 minuti (dura 3 ore). */
const REFRESH_MARGIN_MS = 5 * 60_000;

/** L'utente deve ricollegare Withings (token revocato o scaduto da più di un anno). */
export class WithingsAuthError extends Error {
  constructor(message = 'withings_auth') {
    super(message);
    this.name = 'WithingsAuthError';
  }
}

export function buildAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  demo?: boolean;
}): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: opts.clientId,
    scope: WITHINGS_SCOPES.join(','),
    redirect_uri: opts.redirectUri,
    state: opts.state,
  });
  if (opts.demo) params.set('mode', 'demo');
  return `${WITHINGS_AUTHORIZE_URL}?${params.toString()}`;
}

export interface ReturnParams {
  code?: string;
  state?: string;
  error?: string;
}

/** Legge `healthcoach://withings-auth?code=…&state=…` (o `error=…`). */
export function parseReturnUrl(url: string): ReturnParams {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0]! : '';
  const params = new URLSearchParams(query);
  const out: ReturnParams = {};
  for (const key of ['code', 'state', 'error'] as const) {
    const value = params.get(key);
    if (value) out[key] = value;
  }
  return out;
}

interface BackendToken {
  userid: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
}

export function tokensFromBackend(
  body: BackendToken,
  now: number,
  connectedAt: number = now,
): WithingsTokens {
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: now + Math.max(60, Number(body.expires_in) || 10800) * 1000,
    userId: String(body.userid),
    scope: body.scope ?? '',
    connectedAt,
  };
}

export const needsRefresh = (tokens: WithingsTokens, now: number) =>
  tokens.expiresAt - now < REFRESH_MARGIN_MS;

async function callBackend(path: string, body: Record<string, string>): Promise<BackendToken> {
  const res = await fetch(`${ALBA_BACKEND_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<BackendToken> & { error?: string };
  if (res.ok && json.access_token && json.refresh_token) return json as BackendToken;
  // 400 = Withings ha rifiutato codice o refresh token: serve un nuovo collegamento.
  if (res.status === 400) throw new WithingsAuthError(json.error ?? 'withings_rejected');
  throw new Error(json.error ?? `backend_${res.status}`);
}

export type ConnectResult = 'connected' | 'cancelled';

/** Apre il login Withings, scambia il codice e salva i token nel portachiavi. */
export async function connectWithings(opts: { demo?: boolean } = {}): Promise<ConnectResult> {
  const state = Crypto.randomUUID();
  const url = buildAuthorizeUrl({
    clientId: WITHINGS_CLIENT_ID,
    redirectUri: WITHINGS_REDIRECT_URI,
    state,
    demo: opts.demo,
  });
  const result = await WebBrowser.openAuthSessionAsync(url, WITHINGS_APP_RETURN_URL);
  if (result.type !== 'success') return 'cancelled';
  const ret = parseReturnUrl(result.url);
  if (ret.error === 'access_denied') return 'cancelled';
  if (ret.error || !ret.code) throw new Error(ret.error ?? 'missing_code');
  if (ret.state !== state) throw new Error('state_mismatch');
  // Il codice Withings scade in 30 secondi: scambio subito.
  const body = await callBackend('/withings/token', { code: ret.code });
  await saveTokens(tokensFromBackend(body, Date.now()));
  return 'connected';
}

let refreshing: Promise<WithingsTokens> | null = null;

/** Rinnova una sola volta anche se più richieste partono insieme (il refresh token ruota). */
function refreshOnce(tokens: WithingsTokens): Promise<WithingsTokens> {
  refreshing ??= (async () => {
    try {
      const body = await callBackend('/withings/refresh', { refresh_token: tokens.refreshToken });
      const next = tokensFromBackend(body, Date.now(), tokens.connectedAt);
      await saveTokens(next);
      return next;
    } catch (e) {
      if (e instanceof WithingsAuthError) await clearTokens();
      throw e;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Access token valido (rinnovato se serve). `force` dopo un 401/343 di Withings. */
export async function getAccessToken(force = false): Promise<string> {
  const tokens = await loadTokens();
  if (!tokens) throw new WithingsAuthError('not_connected');
  if (!force && !needsRefresh(tokens, Date.now())) return tokens.accessToken;
  return (await refreshOnce(tokens)).accessToken;
}

export const isWithingsConnected = async () => (await loadTokens()) !== null;

/**
 * Scollega: cancella i token dal telefono. Withings non offre la revoca via API pubblica:
 * l'utente può togliere AlbA dalle app collegate nel proprio account Withings.
 */
export async function disconnectWithings(): Promise<void> {
  await clearTokens();
}
