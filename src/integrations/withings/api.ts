import { getAccessToken, WithingsAuthError } from './auth';
import { WITHINGS_API_URL } from './config';

/** Errore dell'API Withings (status ≠ 0 nella risposta). */
export class WithingsApiError extends Error {
  constructor(readonly status: number) {
    super(`withings_status_${status}`);
    this.name = 'WithingsApiError';
  }
}

/** 401 / 343: token assente o non valido → si rinnova e si riprova una volta. */
const AUTH_STATUSES = new Set([401, 343]);

/**
 * Chiamata all'API Withings direttamente dal telefono (form POST con Bearer).
 * Restituisce `body` della risposta.
 */
export async function withingsRequest<T>(
  path: string,
  params: Record<string, string | number>,
): Promise<T> {
  const form = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)] as [string, string]),
  ).toString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(attempt > 0);
    const res = await fetch(`${WITHINGS_API_URL}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
    });
    const json = (await res.json()) as { status: number; body?: T };
    if (json.status === 0) return json.body as T;
    if (AUTH_STATUSES.has(json.status) && attempt === 0) continue;
    if (AUTH_STATUSES.has(json.status)) throw new WithingsAuthError('token_rejected');
    throw new WithingsApiError(json.status);
  }
  throw new WithingsAuthError('token_rejected');
}

export interface WithingsDevice {
  type: string;
  model: string;
  battery?: string;
  lastSessionAt?: number;
}

/** Dispositivi collegati all'account (verifica del collegamento, scope user.info). */
export async function getWithingsDevices(): Promise<WithingsDevice[]> {
  const body = await withingsRequest<{
    devices?: { type?: string; model?: string; battery?: string; last_session_date?: number }[];
  }>('/v2/user', { action: 'getdevice' });
  return (body.devices ?? []).map((d) => ({
    type: d.type ?? '',
    model: d.model ?? d.type ?? 'Withings',
    battery: d.battery,
    lastSessionAt: d.last_session_date ? d.last_session_date * 1000 : undefined,
  }));
}
