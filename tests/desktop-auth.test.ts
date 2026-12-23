import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { completeDesktopSignIn, desktopToken, parseAuthLink, startDesktopSignIn, clearDesktopToken } from '../src/ui/desktop-auth';

if (!globalThis.crypto) (globalThis as { crypto?: unknown }).crypto = webcrypto;
const memory = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v); },
  removeItem: (k: string) => { memory.delete(k); },
};
let opened = '';
const scope = { __TAURI__: { core: { invoke: async (command: string, args?: Record<string, unknown>) => { assert.equal(command, 'desktop_open_external'); opened = String(args?.url); } } } };
const origin = 'https://site.example';

assert.equal(parseAuthLink('decisiondesk://invite?room=ABCDE'), null);
assert.equal(parseAuthLink('https://auth?code=a&state=b'), null);
assert.deepEqual(parseAuthLink('decisiondesk://auth?code=a.b&state=s'), { code: 'a.b', state: 's' });

await startDesktopSignIn('google', scope, origin);
const url = new URL(opened);
assert.equal(url.origin + url.pathname, 'https://site.example/api/auth/login/google');
const state = url.searchParams.get('app_state')!;
assert.match(url.searchParams.get('app_challenge')!, /^[A-Za-z0-9_-]{43}$/);

let calls = 0;
const fetcher = async (input: string, init?: RequestInit) => {
  calls++;
  assert.equal(input, 'https://site.example/api/auth/desktop/token');
  const body = JSON.parse(String(init?.body)) as { code: string; verifier: string };
  assert.equal(body.code, 'c.d');
  assert.ok(body.verifier.length >= 43 && !opened.includes(body.verifier), 'the verifier never leaves through the browser');
  return Response.json({ token: 'session.token' });
};
assert.equal(await completeDesktopSignIn({ code: 'c.d', state: 'wrong' }, fetcher, origin), false, 'a link this app did not ask for is ignored');
assert.equal(calls, 0);
assert.equal(await completeDesktopSignIn({ code: 'c.d', state }, fetcher, origin), true);
assert.equal(desktopToken(), 'session.token');
assert.equal(await completeDesktopSignIn({ code: 'c.d', state }, fetcher, origin), false, 'a link works once');
clearDesktopToken();
assert.equal(desktopToken(), null);
console.log('desktop sign-in ok');
