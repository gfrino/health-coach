import assert from 'node:assert/strict';
import { test } from 'node:test';

import { callbackRedirect, handleTokenRequest, readEnv } from './withings.ts';

const ENV = {
  WITHINGS_CLIENT_ID: 'cid',
  WITHINGS_CLIENT_SECRET: 'secret',
  WITHINGS_REDIRECT_URI: 'https://example.expo.app/withings/callback',
};

const post = (body: unknown) =>
  new Request('https://x/withings/token', { method: 'POST', body: JSON.stringify(body) });

function fakeFetch(reply: unknown) {
  const calls: { url: string; body: string }[] = [];
  const impl = async (url: string, init: { body: string }) => {
    calls.push({ url, body: init.body });
    return { json: async () => reply };
  };
  return { calls, impl };
}

test('readEnv richiede tutte e tre le variabili', () => {
  assert.equal(readEnv({}), null);
  assert.deepEqual(readEnv(ENV), {
    clientId: 'cid',
    clientSecret: 'secret',
    redirectUri: ENV.WITHINGS_REDIRECT_URI,
  });
});

test("callback passa codice e stato all'app", () => {
  assert.equal(
    callbackRedirect('https://x/withings/callback?code=abc&state=s1&foo=bar'),
    'healthcoach://withings-auth?code=abc&state=s1',
  );
  assert.equal(
    callbackRedirect('https://x/withings/callback?error=access_denied&state=s1'),
    'healthcoach://withings-auth?state=s1&error=access_denied',
  );
  assert.equal(
    callbackRedirect('https://x/withings/callback'),
    'healthcoach://withings-auth?error=missing_code',
  );
});

test('token: scambia il codice con client_secret e redirect fisso', async () => {
  const f = fakeFetch({
    status: 0,
    body: {
      userid: 42,
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 10800,
      scope: 'user.metrics',
      token_type: 'Bearer',
    },
  });
  const res = await handleTokenRequest(post({ code: 'c1' }), 'code', ENV, f.impl);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    userid: '42',
    access_token: 'a',
    refresh_token: 'r',
    expires_in: 10800,
    scope: 'user.metrics',
    token_type: 'Bearer',
  });
  const sent = new URLSearchParams(f.calls[0]!.body);
  assert.equal(sent.get('action'), 'requesttoken');
  assert.equal(sent.get('grant_type'), 'authorization_code');
  assert.equal(sent.get('client_secret'), 'secret');
  assert.equal(sent.get('code'), 'c1');
  assert.equal(sent.get('redirect_uri'), ENV.WITHINGS_REDIRECT_URI);
});

test('refresh: usa grant refresh_token', async () => {
  const f = fakeFetch({
    status: 0,
    body: { userid: 1, access_token: 'a2', refresh_token: 'r2', expires_in: 10800 },
  });
  const res = await handleTokenRequest(post({ refresh_token: 'r1' }), 'refresh', ENV, f.impl);
  assert.equal(res.status, 200);
  const sent = new URLSearchParams(f.calls[0]!.body);
  assert.equal(sent.get('grant_type'), 'refresh_token');
  assert.equal(sent.get('refresh_token'), 'r1');
});

test('errori: campo mancante, rifiuto Withings, non configurato', async () => {
  const f = fakeFetch({ status: 503, error: 'invalid' });
  assert.equal((await handleTokenRequest(post({}), 'code', ENV, f.impl)).status, 400);
  const rejected = await handleTokenRequest(post({ code: 'x' }), 'code', ENV, f.impl);
  assert.equal(rejected.status, 400);
  assert.deepEqual(await rejected.json(), { error: 'withings_rejected', withings_status: 503 });
  assert.equal((await handleTokenRequest(post({ code: 'x' }), 'code', {}, f.impl)).status, 500);
});
