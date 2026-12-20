/**
 * Proxy OAuth di Withings per AlbA.
 *
 * Withings vuole il client_secret sia per lo scambio del codice sia per il rinnovo del token
 * (niente PKCE), quindi il secret non può stare nell'app. Queste funzioni fanno SOLO questo:
 * non salvano nulla, non scrivono log con token e non vedono mai dati di salute.
 * L'app chiama direttamente l'API Withings con il token ottenuto.
 */

export const WITHINGS_TOKEN_URL = 'https://wbsapi.withings.net/v2/oauth2';

/** Dove torna il browser dopo il login Withings (schema dell'app AlbA). */
export const APP_RETURN_URL = 'healthcoach://withings-auth';

export interface ProxyEnv {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface TokenBody {
  userid: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  token_type: string;
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ json(): Promise<unknown> }>;

/** Legge la configurazione dalle variabili d'ambiente EAS (secret = tipo "sensitive"). */
export function readEnv(source: Record<string, string | undefined>): ProxyEnv | null {
  const clientId = source.WITHINGS_CLIENT_ID?.trim();
  const clientSecret = source.WITHINGS_CLIENT_SECRET?.trim();
  const redirectUri = source.WITHINGS_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) return null;
  return { clientId, clientSecret, redirectUri };
}

/** Pagina di ritorno: passa codice/stato (o errore) all'app, senza toccarli. */
export function callbackRedirect(requestUrl: string): string {
  const incoming = new URL(requestUrl).searchParams;
  const out = new URLSearchParams();
  for (const key of ['code', 'state', 'error']) {
    const value = incoming.get(key);
    if (value) out.set(key, value.slice(0, 512));
  }
  if (!out.has('code') && !out.has('error')) out.set('error', 'missing_code');
  return `${APP_RETURN_URL}?${out.toString()}`;
}

export class ProxyError extends Error {
  readonly httpStatus: number;
  readonly code: string;
  readonly withingsStatus?: number;

  constructor(httpStatus: number, code: string, withingsStatus?: number) {
    super(code);
    this.httpStatus = httpStatus;
    this.code = code;
    this.withingsStatus = withingsStatus;
  }
}

async function requestToken(
  env: ProxyEnv,
  params: Record<string, string>,
  fetchImpl: FetchLike,
): Promise<TokenBody> {
  const form = new URLSearchParams({
    action: 'requesttoken',
    client_id: env.clientId,
    client_secret: env.clientSecret,
    ...params,
  });
  let json: unknown;
  try {
    const res = await fetchImpl(WITHINGS_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    json = await res.json();
  } catch {
    throw new ProxyError(502, 'withings_unreachable');
  }
  const data = json as { status?: number; body?: Partial<TokenBody> };
  const body = data.body;
  if (data.status !== 0 || !body?.access_token || !body.refresh_token) {
    // Codici Withings più comuni: 503 = codice/refresh non valido o scaduto.
    throw new ProxyError(400, 'withings_rejected', data.status);
  }
  return {
    userid: String(body.userid ?? ''),
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_in: Number(body.expires_in ?? 10800),
    scope: String(body.scope ?? ''),
    token_type: String(body.token_type ?? 'Bearer'),
  };
}

/** Scambia il codice di autorizzazione (valido 30 secondi) con i token. */
export function exchangeCode(env: ProxyEnv, code: string, fetchImpl: FetchLike = fetch) {
  return requestToken(
    env,
    { grant_type: 'authorization_code', code, redirect_uri: env.redirectUri },
    fetchImpl,
  );
}

/** Rinnova il token. Withings ruota il refresh token: l'app deve salvare quello nuovo. */
export function refreshToken(env: ProxyEnv, refresh: string, fetchImpl: FetchLike = fetch) {
  return requestToken(env, { grant_type: 'refresh_token', refresh_token: refresh }, fetchImpl);
}

/** Legge un campo stringa dal corpo JSON della richiesta dell'app. */
export async function readField(request: Request, field: string): Promise<string | null> {
  try {
    const json = (await request.json()) as Record<string, unknown>;
    const value = json?.[field];
    return typeof value === 'string' && value.length > 0 && value.length < 2048 ? value : null;
  } catch {
    return null;
  }
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** Gestore comune di /withings/token e /withings/refresh. */
export async function handleTokenRequest(
  request: Request,
  kind: 'code' | 'refresh',
  source: Record<string, string | undefined>,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  const env = readEnv(source);
  if (!env) return jsonResponse(500, { error: 'not_configured' });
  const field = kind === 'code' ? 'code' : 'refresh_token';
  const value = await readField(request, field);
  if (!value) return jsonResponse(400, { error: `missing_${field}` });
  try {
    const token =
      kind === 'code'
        ? await exchangeCode(env, value, fetchImpl)
        : await refreshToken(env, value, fetchImpl);
    return jsonResponse(200, token);
  } catch (e) {
    if (e instanceof ProxyError) {
      return jsonResponse(e.httpStatus, { error: e.code, withings_status: e.withingsStatus });
    }
    return jsonResponse(500, { error: 'internal' });
  }
}
