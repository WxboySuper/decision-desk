/**
 * Sign-in for the desktop app. The system browser does the whole provider sign-in on the website, which
 * hands back a two-minute code through decisiondesk://auth. Only this app holds the matching verifier
 * (PKCE, RFC 8252), so it alone can trade the code for a session token.
 */
import { apiUrl, hasTauriShell, publicOrigin } from './desktop';

const TOKEN = 'dd.desktop-session';
const PENDING = 'dd.desktop-sign-in';
const PENDING_MS = 10 * 60_000;
type Scope = { __TAURI__?: { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } } };
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
const here = (): unknown => typeof window !== 'undefined' ? window : undefined;

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage blocked: stay signed out */ }
};
export const desktopToken = () => read(TOKEN);
export const clearDesktopToken = () => write(TOKEN, null);

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

/** Open a page of our website in the system browser (the shell refuses any other address). */
export async function openExternal(url: string, scope: unknown = here()): Promise<void> {
  if (!hasTauriShell(scope)) return;
  await (scope as Scope).__TAURI__!.core!.invoke!('desktop_open_external', { url });
}

export async function startDesktopSignIn(provider: 'github' | 'google', scope: unknown = here(), origin = publicOrigin()): Promise<void> {
  const verifier = random(), state = random();
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  write(PENDING, JSON.stringify({ verifier, state, at: Date.now() }));
  const query = new URLSearchParams({ app_challenge: challenge, app_state: state });
  await openExternal(`${origin}/api/auth/login/${provider}?${query}`, scope);
}

export function parseAuthLink(raw: string): { code: string; state: string } | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'decisiondesk:' || url.host !== 'auth') return null;
    const code = url.searchParams.get('code'), state = url.searchParams.get('state');
    return code && state ? { code, state } : null;
  } catch { return null; }
}

/** True when this app asked for the link and now holds a session. Codes and tokens are never logged. */
export async function completeDesktopSignIn(link: { code: string; state: string }, fetcher: Fetcher = (i, n) => fetch(i, n), origin = publicOrigin()): Promise<boolean> {
  let pending: { verifier: string; state: string; at: number } | null = null;
  try { pending = JSON.parse(read(PENDING) ?? 'null'); } catch { /* treat as none */ }
  if (!pending || pending.state !== link.state || Date.now() - pending.at > PENDING_MS) return false;
  try {
    const response = await fetcher(apiUrl('/api/auth/desktop/token', origin), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: link.code, verifier: pending.verifier }) });
    const body = response.ok ? await response.json() as { token?: string } : {};
    if (!body.token) return false;
    write(TOKEN, body.token);
    write(PENDING, null);
    return true;
  } catch { return false; }
}
