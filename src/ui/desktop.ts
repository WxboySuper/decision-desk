/** Build-time API origin injected only for the desktop bundle. Empty in the web build, so web stays relative. */
const BUILD_API_ORIGIN = typeof __DESKTOP_API_ORIGIN__ !== 'undefined' ? __DESKTOP_API_ORIGIN__ : '';

type LocationLike = Pick<Location, 'protocol' | 'host'> & { origin?: string };
type TauriScope = { __TAURI__?: { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } } };

const activeLocation = (): LocationLike | undefined => typeof location !== 'undefined' ? location : undefined;
const trimOrigin = (origin: string) => origin.replace(/\/+$/, '');

/** The live API origin in the desktop build, or a relative path in the web build. */
export function apiUrl(path: string, desktopOrigin = BUILD_API_ORIGIN): string {
  return desktopOrigin ? new URL(path, `${trimOrigin(desktopOrigin)}/`).toString() : path;
}

/** The WebSocket address for an API path: live Worker on desktop, same host on the web. */
export function apiWsUrl(path: string, desktopOrigin = BUILD_API_ORIGIN, loc: LocationLike | undefined = activeLocation()): string {
  if (desktopOrigin) {
    const url = new URL(path, `${trimOrigin(desktopOrigin)}/`);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  }
  const where = loc ?? { protocol: 'http:', host: 'localhost' };
  return `${where.protocol === 'https:' ? 'wss' : 'ws'}://${where.host}${path}`;
}

/** Origin used for links shared with other people: the public website on desktop, this site on the web. */
export function publicOrigin(desktopOrigin = BUILD_API_ORIGIN, loc: LocationLike | undefined = activeLocation()): string {
  return desktopOrigin ? trimOrigin(desktopOrigin) : loc?.origin ?? '';
}

export function shareUrl(path: string, desktopOrigin = BUILD_API_ORIGIN, loc: LocationLike | undefined = activeLocation()): string {
  const origin = publicOrigin(desktopOrigin, loc);
  return origin ? `${origin}${path.startsWith('/') ? path : `/${path}`}` : path;
}

/** Where the website sends players for the Windows installer. */
export const DESKTOP_DOWNLOAD_URL = 'https://github.com/WxboySuper/decision-desk/releases/download/windows-installer/Decision-Desk-Setup.exe';

export function hasTauriShell(scope: unknown = typeof window !== 'undefined' ? window : undefined): boolean {
  return typeof (scope as TauriScope | undefined)?.__TAURI__?.core?.invoke === 'function';
}

/** Ask the native shell to open (or focus) the clean on-air output window. No-op in a browser. */
export async function openBroadcastOutput(scope: unknown = typeof window !== 'undefined' ? window : undefined): Promise<boolean> {
  const invoke = (scope as TauriScope | undefined)?.__TAURI__?.core?.invoke;
  if (!invoke) return false;
  await invoke('open_broadcast_output');
  return true;
}

export const DESKTOP_FULLSCREEN_EVENT = 'decision-desk:desktop-fullscreen';

type FullscreenScope = TauriScope & {
  dispatchEvent?: (event: Event) => boolean;
  addEventListener?: (type: string, listener: (event: Event) => void) => void;
  removeEventListener?: (type: string, listener: (event: Event) => void) => void;
};

type FullscreenDetailEvent = Event & { detail?: unknown };

function invokeDesktop<T>(scope: unknown, command: string, args?: Record<string, unknown>): Promise<T> | null {
  const invoke = (scope as TauriScope | undefined)?.__TAURI__?.core?.invoke;
  if (!invoke) return null;
  return invoke(command, args) as Promise<T>;
}

function announceFullscreen(scope: unknown, value: boolean) {
  const target = scope as FullscreenScope | undefined;
  if (typeof CustomEvent === 'function' && typeof target?.dispatchEvent === 'function') {
    target.dispatchEvent(new CustomEvent(DESKTOP_FULLSCREEN_EVENT, { detail: value }));
  }
}

/** Current fullscreen state of this native window, or null in a browser / on failure. */
export async function getDesktopFullscreen(scope: unknown = typeof window !== 'undefined' ? window : undefined): Promise<boolean | null> {
  const request = invokeDesktop<unknown>(scope, 'desktop_is_fullscreen');
  if (!request) return null;
  try {
    const value = await request;
    return typeof value === 'boolean' ? value : null;
  } catch {
    return null;
  }
}

/** Toggle native fullscreen (F11 or the settings toggle). Returns the new state, or null in a browser. */
export async function toggleDesktopFullscreen(scope: unknown = typeof window !== 'undefined' ? window : undefined): Promise<boolean | null> {
  const request = invokeDesktop<unknown>(scope, 'desktop_toggle_fullscreen');
  if (!request) return null;
  try {
    const value = await request;
    if (typeof value !== 'boolean') return null;
    announceFullscreen(scope, value);
    return value;
  } catch {
    return null;
  }
}

/** Set native fullscreen from the settings toggle. Returns the new state, or null in a browser / on failure. */
export async function setDesktopFullscreen(fullscreen: boolean, scope: unknown = typeof window !== 'undefined' ? window : undefined): Promise<boolean | null> {
  const request = invokeDesktop<unknown>(scope, 'desktop_set_fullscreen', { fullscreen });
  if (!request) return null;
  try {
    const value = await request;
    if (typeof value !== 'boolean') return null;
    announceFullscreen(scope, value);
    return value;
  } catch {
    return null;
  }
}

/** Listen for fullscreen changes made by F11, the settings checkbox, or native controls. */
export function subscribeDesktopFullscreen(listener: (fullscreen: boolean) => void, scope: unknown = typeof window !== 'undefined' ? window : undefined): () => void {
  const target = scope as FullscreenScope | undefined;
  if (typeof target?.addEventListener !== 'function') return () => {};
  const onEvent = (event: Event) => {
    const detail = (event as FullscreenDetailEvent).detail;
    if (typeof detail === 'boolean') listener(detail);
  };
  target.addEventListener(DESKTOP_FULLSCREEN_EVENT, onEvent);
  return () => target.removeEventListener?.(DESKTOP_FULLSCREEN_EVENT, onEvent);
}

/** F11 toggles native fullscreen in the desktop app only; browsers keep their own F11 behavior. */
export function installDesktopFullscreenShortcut(scope: unknown = typeof window !== 'undefined' ? window : undefined): () => void {
  if (!hasTauriShell(scope)) return () => {};
  const target = scope as FullscreenScope | undefined;
  if (typeof target?.addEventListener !== 'function') return () => {};
  const onKeyDown = (event: Event) => {
    const key = event as KeyboardEvent;
    if (key.code !== 'F11' && key.key !== 'F11') return;
    key.preventDefault?.();
    if (key.repeat) return;
    void toggleDesktopFullscreen(scope);
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener?.('keydown', onKeyDown);
}
