/* eslint-disable import/first -- i mock devono precedere gli import */
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afu',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'state-123' }));
const mockOpenAuth = jest.fn();
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuth(...args),
}));
jest.mock('../config', () => ({
  ...jest.requireActual('../config'),
  WITHINGS_CLIENT_ID: 'cid',
}));

import { getWithingsDevices, WithingsApiError } from '../api';
import {
  buildAuthorizeUrl,
  connectWithings,
  disconnectWithings,
  getAccessToken,
  needsRefresh,
  parseReturnUrl,
  tokensFromBackend,
  WithingsAuthError,
} from '../auth';
import { loadTokens, saveTokens } from '../tokenStore';

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

const reply = (status: number, json: unknown) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => json });

const backendToken = (n: number) => ({
  userid: '42',
  access_token: `a${n}`,
  refresh_token: `r${n}`,
  expires_in: 10800,
  scope: 'user.info,user.metrics',
});

beforeEach(() => {
  mockStore.clear();
  fetchMock.mockReset();
  mockOpenAuth.mockReset();
});

describe('helper OAuth', () => {
  it("costruisce l'URL di autorizzazione (con mode=demo opzionale)", () => {
    const url = new URL(
      buildAuthorizeUrl({ clientId: 'cid', redirectUri: 'https://x/cb', state: 's', demo: true }),
    );
    expect(url.origin + url.pathname).toBe('https://account.withings.com/oauth2_user/authorize2');
    expect(url.searchParams.get('scope')).toBe(
      'user.info,user.metrics,user.activity,user.sleepevents',
    );
    expect(url.searchParams.get('redirect_uri')).toBe('https://x/cb');
    expect(url.searchParams.get('mode')).toBe('demo');
  });

  it('legge il ritorno dal backend', () => {
    expect(parseReturnUrl('healthcoach://withings-auth?code=c&state=s')).toEqual({
      code: 'c',
      state: 's',
    });
    expect(parseReturnUrl('healthcoach://withings-auth?error=access_denied')).toEqual({
      error: 'access_denied',
    });
  });

  it('calcola la scadenza e il margine di rinnovo', () => {
    const t = tokensFromBackend(backendToken(1), 1_000);
    expect(t.expiresAt).toBe(1_000 + 10_800_000);
    expect(needsRefresh(t, 1_000)).toBe(false);
    expect(needsRefresh(t, t.expiresAt - 60_000)).toBe(true);
  });
});

describe('collegamento', () => {
  it('scambia il codice tramite il backend e salva i token', async () => {
    mockOpenAuth.mockResolvedValue({
      type: 'success',
      url: 'healthcoach://withings-auth?code=c1&state=state-123',
    });
    fetchMock.mockReturnValueOnce(reply(200, backendToken(1)));
    await expect(connectWithings()).resolves.toBe('connected');
    expect(fetchMock.mock.calls[0][0]).toBe('https://alba-backend.expo.app/withings/token');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ code: 'c1' });
    expect((await loadTokens())?.accessToken).toBe('a1');
  });

  it("rifiuta uno stato diverso e gestisce l'annullamento", async () => {
    mockOpenAuth.mockResolvedValueOnce({
      type: 'success',
      url: 'healthcoach://withings-auth?code=c1&state=altro',
    });
    await expect(connectWithings()).rejects.toThrow('state_mismatch');
    mockOpenAuth.mockResolvedValueOnce({ type: 'cancel' });
    await expect(connectWithings()).resolves.toBe('cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await loadTokens()).toBeNull();
  });
});

describe('token e API', () => {
  const saved = (expiresAt: number) =>
    saveTokens({
      accessToken: 'old',
      refreshToken: 'r0',
      expiresAt,
      userId: '42',
      scope: '',
      connectedAt: 5,
    });

  it('rinnova il token scaduto e salva il nuovo refresh token', async () => {
    await saved(Date.now() - 1);
    fetchMock.mockReturnValueOnce(reply(200, backendToken(2)));
    await expect(getAccessToken()).resolves.toBe('a2');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ refresh_token: 'r0' });
    const t = await loadTokens();
    expect(t?.refreshToken).toBe('r2');
    expect(t?.connectedAt).toBe(5);
  });

  it('refresh rifiutato → token cancellati, serve ricollegare', async () => {
    await saved(Date.now() - 1);
    fetchMock.mockReturnValueOnce(reply(400, { error: 'withings_rejected' }));
    await expect(getAccessToken()).rejects.toBeInstanceOf(WithingsAuthError);
    expect(await loadTokens()).toBeNull();
  });

  it('su 401 di Withings rinnova e riprova una volta', async () => {
    await saved(Date.now() + 3_600_000);
    fetchMock
      .mockReturnValueOnce(reply(200, { status: 401 }))
      .mockReturnValueOnce(reply(200, backendToken(3)))
      .mockReturnValueOnce(
        reply(200, {
          status: 0,
          body: {
            devices: [
              { type: 'Scale', model: 'Body Scan', battery: 'high', last_session_date: 100 },
            ],
          },
        }),
      );
    await expect(getWithingsDevices()).resolves.toEqual([
      { type: 'Scale', model: 'Body Scan', battery: 'high', lastSessionAt: 100_000 },
    ]);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer a3');
  });

  it('altri errori Withings diventano WithingsApiError', async () => {
    await saved(Date.now() + 3_600_000);
    fetchMock.mockReturnValueOnce(reply(200, { status: 601 }));
    await expect(getWithingsDevices()).rejects.toBeInstanceOf(WithingsApiError);
  });

  it('scollega cancella i token', async () => {
    await saved(Date.now() + 3_600_000);
    await disconnectWithings();
    expect(await loadTokens()).toBeNull();
    await expect(getAccessToken()).rejects.toBeInstanceOf(WithingsAuthError);
  });
});
