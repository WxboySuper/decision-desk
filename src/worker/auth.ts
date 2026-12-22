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
export async function readSession(req: Request, secret?: string): Promise<SessionProfile | null> {
  const raw = getCookie(req, COOKIE); if (!raw || !secret) return null;
  const [payload, mac, extra] = raw.split('.'); if (!payload || !mac || extra) return null;
  try {
    const data = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64(mac), enc.encode(payload)))) return null;
    const p = JSON.parse(data) as SessionProfile & { exp: number };
    return p.exp > Date.now() / 1000 && ['github', 'google'].includes(p.provider) && typeof p.uid === 'string' ? p : null;
  } catch { return null; }
}
export async function sessionCookie(profile: SessionProfile, secret: string) {
  const payload = b64(enc.encode(JSON.stringify({ ...profile, exp: Math.floor(Date.now() / 1000) + TTL })));
  return cookie(COOKIE, `${payload}.${await sign(payload, secret)}`, TTL);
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
  return request.headers.get('X-DD-Sync') === '1' && !!origin && origin === url.origin;
}
export async function authRoute(request: Request, env: AuthEnv): Promise<Response | null> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/auth/')) return null;
  if (env.SYNC_ENABLED === 'false') return Response.json({ error: 'disabled' }, { status: 503 });
  const configured = hasAuthConfig(env);
  if (path === '/api/auth/me' && request.method === 'GET') {
    if (!configured) return Response.json({ signedIn: false, available: false }, { headers: { 'cache-control': 'private, max-age=60' } });
    const p = await readSession(request, env.SESSION_SECRET);
    return Response.json(p ? { signedIn: true, provider: p.provider, name: p.name, avatar: p.avatar } : { signedIn: false, available: true, providers: (['github', 'google'] as const).filter(id => oauthProvider(id, env)) }, { headers: { 'cache-control': 'private, max-age=60' } });
  }
  if (!configured) return new Response('Not found', { status: 404 });
  if (path === '/api/auth/logout' && request.method === 'POST') {
    if (!hasValidCsrfHeaders(request, url)) return Response.json({ error: 'csrf' }, { status: 403 });
    return new Response(null, { status: 204, headers: { 'Set-Cookie': clearSessionCookie() } });
  }
  const login = path.match(/^\/api\/auth\/login\/(github|google)$/);
  if (login && request.method === 'GET') {
    const provider = oauthProvider(login[1], env);
    if (!provider) return new Response('Provider unavailable', { status: 404 });
    const state = b64(crypto.getRandomValues(new Uint8Array(24))), verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
    const redirect = new URL(`/api/auth/callback/${login[1]}`, url.origin).toString();
    const target = new URL(provider.authorizeUrl);
    target.search = new URLSearchParams({ client_id: provider.clientId, redirect_uri: redirect, scope: provider.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...(login[1] === 'google' ? { response_type: 'code' } : {}) }).toString();
    const statePayload = b64(enc.encode(JSON.stringify({ state, verifier })));
    return new Response(null, { status: 302, headers: { Location: target.toString(), 'Set-Cookie': cookie(OAUTH_COOKIE, statePayload, 600), 'Cache-Control': 'no-store' } });
  }
  const callback = path.match(/^\/api\/auth\/callback\/(github|google)$/);
  if (callback && request.method === 'GET') {
    const provider = oauthProvider(callback[1], env);
    if (!provider) return new Response('Provider unavailable', { status: 404 });
    const oauth = getCookie(request, OAUTH_COOKIE);
    try {
      const stored = JSON.parse(new TextDecoder().decode(unb64(oauth!))) as { state: string; verifier: string };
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
      const headers = new Headers({ Location: '/', 'Cache-Control': 'no-store' });
      headers.append('Set-Cookie', await sessionCookie(p, env.SESSION_SECRET!));
      headers.append('Set-Cookie', cookie(OAUTH_COOKIE, '', 0));
      return new Response(null, { status: 302, headers });
    } catch { return new Response('OAuth callback rejected', { status: 400, headers: { 'Set-Cookie': cookie(OAUTH_COOKIE, '', 0) } }); }
  }
  return new Response('Not found', { status: 404 });
}
