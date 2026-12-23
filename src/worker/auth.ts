import { isDesktopOrigin } from '../shared/desktop-cors';

export interface SessionProfile { uid: string; provider: 'github' | 'google'; name: string; avatar: string; }
export interface AuthEnv { GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; SESSION_SECRET?: string; SYNC_ENABLED?: string; OAUTH_FETCH?: typeof fetch; }
export interface OAuthProvider {
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  profileUrl: string;
  scope: string;
  parseProfile(value: unknown): { id: string; name: string; avatar: string } | null;
}

const enc = new TextEncoder();
const COOKIE = 'dd_session';
const OAUTH_COOKIE = 'dd_oauth';
const TTL = 30 * 24 * 60 * 60;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function key(secret: string) { return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
async function sign(data: string, secret: string) { return b64(new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(data)))); }
function cookie(name: string, value: string, maxAge: number) { return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`; }
function getCookie(req: Request, name: string) { return req.headers.get('Cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1); }
const bearer = (req: Request) => req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
const B64_32 = /^[A-Za-z0-9_-]{43}$/;
/** The desktop app sends its session as a bearer token (and then any cookie is ignored); browsers use the cookie. */
export async function readSession(req: Request, secret?: string): Promise<SessionProfile | null> {
  const raw = bearer(req) ?? getCookie(req, COOKIE); if (!raw || !secret) return null;
  const [payload, mac, extra] = raw.split('.'); if (!payload || !mac || extra) return null;
  try {
    const data = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64(mac), enc.encode(payload)))) return null;
    const p = JSON.parse(data) as SessionProfile & { exp: number };
    return p.exp > Date.now() / 1000 && ['github', 'google'].includes(p.provider) && typeof p.uid === 'string' ? p : null;
  } catch { return null; }
}
async function sessionToken(profile: SessionProfile, secret: string) {
  const payload = b64(enc.encode(JSON.stringify({ ...profile, exp: Math.floor(Date.now() / 1000) + TTL })));
  return `${payload}.${await sign(payload, secret)}`;
}
export async function sessionCookie(profile: SessionProfile, secret: string) {
  return cookie(COOKIE, await sessionToken(profile, secret), TTL);
}

// ---- desktop hand-off: a two-minute code, bound to a secret that only the app holds (PKCE, RFC 8252) ----
const CODE_TTL = 120;
async function desktopCode(profile: SessionProfile, challenge: string, secret: string) {
  const payload = b64(enc.encode(JSON.stringify({ ...profile, challenge, exp: Math.floor(Date.now() / 1000) + CODE_TTL })));
  return `${payload}.${await sign(`desktop-code.${payload}`, secret)}`;
}
async function redeemDesktopCode(code: string, verifier: string, secret: string): Promise<SessionProfile | null> {
  const [payload, mac, extra] = code.split('.'); if (!payload || !mac || extra) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64(mac), enc.encode(`desktop-code.${payload}`)))) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64(payload))) as SessionProfile & { exp: number; challenge: string };
    const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
    if (!(p.exp > Date.now() / 1000) || p.challenge !== challenge) return null;
    return { uid: p.uid, provider: p.provider, name: p.name, avatar: p.avatar };
  } catch { return null; }
}
function returnToApp(link: string): Response {
  const href = link.replace(/&/g, '&amp;');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${href}"><title>Return to Decision Desk</title><style>body{font:16px system-ui,sans-serif;background:#0b1220;color:#eef2f8;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}a{display:inline-block;background:#2f6fed;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none}</style></head><body><main><h1>Signed in</h1><p><a href="${href}">Return to Decision Desk</a></p><p>Allow the browser to open the app if it asks. You can close this tab afterwards.</p></main></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': cookie(OAUTH_COOKIE, '', 0) } });
}
export function clearSessionCookie() { return cookie(COOKIE, '', 0); }
export function oauthProvider(id: string, env: AuthEnv): OAuthProvider | null {
  if (id === 'github' && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) return {
    clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET,
    authorizeUrl: 'https://github.com/login/oauth/authorize', tokenUrl: 'https://github.com/login/oauth/access_token', profileUrl: 'https://api.github.com/user', scope: 'read:user',
    parseProfile(value) { const p = value as { id?: number; login?: string; name?: string | null; avatar_url?: string }; return Number.isSafeInteger(p?.id) && p?.login ? { id: String(p.id), name: (p.name || p.login).slice(0, 100), avatar: (p.avatar_url || '').slice(0, 500) } : null; },
  };
  if (id === 'google' && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) return {
    clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', profileUrl: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid profile',
    parseProfile(value) { const p = value as { sub?: string; name?: string; picture?: string }; return typeof p?.sub === 'string' && p.sub ? { id: p.sub, name: (p.name || 'Google user').slice(0, 100), avatar: (p.picture || '').slice(0, 500) } : null; },
  };
  return null;
}
export function hasAuthConfig(env: AuthEnv): boolean { return !!env.SESSION_SECRET && !!(oauthProvider('github', env) || oauthProvider('google', env)); }
export function hasValidCsrfHeaders(request: Request, url: URL): boolean {
  const origin = request.headers.get('Origin');
  return request.headers.get('X-DD-Sync') === '1' && !!origin && (origin === url.origin || (!!bearer(request) && isDesktopOrigin(origin)));
}
export async function authRoute(request: Request, env: AuthEnv): Promise<Response | null> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/auth/')) return null;
  if (env.SYNC_ENABLED === 'false') return Response.json({ error: 'disabled' }, { status: 503 });
  const configured = hasAuthConfig(env);
  if (path === '/api/auth/me' && request.method === 'GET') {
    if (!configured) return Response.json({ signedIn: false, available: false }, { headers: { 'cache-control': 'private, max-age=60' } });
    const p = await readSession(request, env.SESSION_SECRET);
    return Response.json(p ? { signedIn: true, provider: p.provider, name: p.name, avatar: p.avatar } : { signedIn: false, available: true, providers: (['github', 'google'] as const).filter(id => oauthProvider(id, env)) }, { headers: { 'cache-control': bearer(request) ? 'no-store' : 'private, max-age=60' } });
  }
  if (!configured) return new Response('Not found', { status: 404 });
  if (path === '/api/auth/logout' && request.method === 'POST') {
    if (!hasValidCsrfHeaders(request, url)) return Response.json({ error: 'csrf' }, { status: 403 });
    return new Response(null, { status: 204, headers: { 'Set-Cookie': clearSessionCookie() } });
  }
  if (path === '/api/auth/desktop/token' && request.method === 'POST') {
    const body = await request.json().catch(() => null) as { code?: unknown; verifier?: unknown } | null;
    const p = typeof body?.code === 'string' && typeof body.verifier === 'string' ? await redeemDesktopCode(body.code, body.verifier, env.SESSION_SECRET!) : null;
    if (!p) return Response.json({ error: 'invalid' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    return Response.json({ token: await sessionToken(p, env.SESSION_SECRET!) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const login = path.match(/^\/api\/auth\/login\/(github|google)$/);
  if (login && request.method === 'GET') {
    const provider = oauthProvider(login[1], env);
    if (!provider) return new Response('Provider unavailable', { status: 404 });
    const appChallenge = url.searchParams.get('app_challenge'), appState = url.searchParams.get('app_state');
    const app = appChallenge !== null || appState !== null ? { challenge: appChallenge ?? '', state: appState ?? '' } : undefined;
    if (app && !(B64_32.test(app.challenge) && /^[A-Za-z0-9_-]{16,64}$/.test(app.state))) return new Response('Bad app sign-in request', { status: 400 });
    const state = b64(crypto.getRandomValues(new Uint8Array(24))), verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
    const redirect = new URL(`/api/auth/callback/${login[1]}`, url.origin).toString();
    const target = new URL(provider.authorizeUrl);
    target.search = new URLSearchParams({ client_id: provider.clientId, redirect_uri: redirect, scope: provider.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...(login[1] === 'google' ? { response_type: 'code' } : {}) }).toString();
    const statePayload = b64(enc.encode(JSON.stringify({ state, verifier, app })));
    return new Response(null, { status: 302, headers: { Location: target.toString(), 'Set-Cookie': cookie(OAUTH_COOKIE, statePayload, 600), 'Cache-Control': 'no-store' } });
  }
  const callback = path.match(/^\/api\/auth\/callback\/(github|google)$/);
  if (callback && request.method === 'GET') {
    const provider = oauthProvider(callback[1], env);
    if (!provider) return new Response('Provider unavailable', { status: 404 });
    const oauth = getCookie(request, OAUTH_COOKIE);
    try {
      const stored = JSON.parse(new TextDecoder().decode(unb64(oauth!))) as { state: string; verifier: string; app?: { challenge: string; state: string } };
      if (!url.searchParams.get('state') || url.searchParams.get('state') !== stored.state || !url.searchParams.get('code')) throw new Error('state');
      const fetcher = env.OAUTH_FETCH ?? fetch;
      const formBody = new URLSearchParams({ client_id: provider.clientId, client_secret: provider.clientSecret, code: url.searchParams.get('code')!, redirect_uri: new URL(`/api/auth/callback/${callback[1]}`, url.origin).toString(), code_verifier: stored.verifier, ...(callback[1] === 'google' ? { grant_type: 'authorization_code' } : {}) });
      const token = await fetcher(provider.tokenUrl, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: formBody.toString() });
      const tokenBody = await token.json() as { access_token?: string };
      if (!token.ok || !tokenBody.access_token) throw new Error('oauth');
      const response = await fetcher(provider.profileUrl, { headers: { Authorization: `Bearer ${tokenBody.access_token}`, Accept: 'application/json', ...(callback[1] === 'github' ? { 'User-Agent': 'Decision-Desk-Simulator' } : {}) } });
      const user = provider.parseProfile(await response.json());
      if (!response.ok || !user) throw new Error('profile');
      const uid = `${callback[1]}:${user.id}`;
      const p = { uid, provider: callback[1] as 'github' | 'google', name: user.name, avatar: user.avatar };
      if (stored.app) return returnToApp(`decisiondesk://auth?${new URLSearchParams({ code: await desktopCode(p, stored.app.challenge, env.SESSION_SECRET!), state: stored.app.state })}`);
      const headers = new Headers({ Location: '/', 'Cache-Control': 'no-store' });
      headers.append('Set-Cookie', await sessionCookie(p, env.SESSION_SECRET!));
      headers.append('Set-Cookie', cookie(OAUTH_COOKIE, '', 0));
      return new Response(null, { status: 302, headers });
    } catch { return new Response('OAuth callback rejected', { status: 400, headers: { 'Set-Cookie': cookie(OAUTH_COOKIE, '', 0) } }); }
  }
  return new Response('Not found', { status: 404 });
}
