import { hasTauriShell } from './desktop';
import { routeForDeepLink } from './desktop-invite';
import { completeDesktopSignIn, parseAuthLink } from './desktop-auth';
import { refreshMe } from './cloud';

type DeepLinkScope = {
  __TAURI__?: {
    core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> };
    event?: {
      listen?: (event: string, handler: (event: { payload: unknown }) => void) => Promise<() => void>;
    };
  };
};

type Navigate = (url: string) => void;

const defaultNavigate: Navigate = (url) => location.assign(url);

async function takePendingLinks(scope: unknown): Promise<string[]> {
  const invoke = (scope as DeepLinkScope | undefined)?.__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') return [];
  try {
    const links = await invoke('desktop_take_deep_links');
    return Array.isArray(links) ? links.filter((link): link is string => typeof link === 'string') : [];
  } catch {
    return [];
  }
}

/** Navigate to the last valid pending invite, always inside the current app origin. */
export async function drainDesktopDeepLinks(
  scope: unknown = typeof window !== 'undefined' ? window : undefined,
  navigate: Navigate = defaultNavigate,
  pathname = typeof location !== 'undefined' ? location.pathname : '/',
): Promise<boolean> {
  if (!hasTauriShell(scope)) return false;
  const links = await takePendingLinks(scope);
  let route: string | null = null;
  for (const link of links) {
    const auth = parseAuthLink(link);
    if (auth) {
      if (await completeDesktopSignIn(auth)) await refreshMe();
      continue;
    }
    const next = routeForDeepLink(link);
    if (next) route = next;
  }
  if (!route) return false;
  navigate(`${pathname}${route}`);
  return true;
}

/** Listen for invite links forwarded by the desktop shell and handle a cold-start link on mount.
 *  Invalid URLs are ignored, and invite secrets are never logged. Web builds do nothing. */
export function installDesktopDeepLinks(
  scope: unknown = typeof window !== 'undefined' ? window : undefined,
  navigate: Navigate = defaultNavigate,
): () => void {
  if (!hasTauriShell(scope)) return () => {};
  // Only the main window takes links; the output window must not swallow a sign-in.
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('output') === '1') return () => {};
  const api = (scope as DeepLinkScope).__TAURI__!;
  let disposed = false;
  let unlisten: (() => void) | undefined;
  const drain = () => {
    if (disposed) return;
    void drainDesktopDeepLinks(scope, navigate);
  };
  const listen = api.event?.listen;
  if (typeof listen === 'function') {
    void listen('desktop://deep-links', () => { drain(); })
      .then((off) => {
        if (typeof off !== 'function') return;
        if (disposed) off();
        else unlisten = off;
      })
      .catch(() => { /* Native events unavailable: cold-start drain still works. */ });
  }
  drain();
  return () => {
    disposed = true;
    try { unlisten?.(); } catch { /* already removed */ }
  };
}
