// Desktop update channel, release selection and version comparison. Pure logic lives here so it can
// be tested without Tauri; the small bridge calls the Rust updater commands through __TAURI__.core.invoke.

export type UpdateChannel = 'stable' | 'dev';

/** A dev build follows Dev until the player chooses; anything else follows Stable. CI sets the build's channel. */
export function defaultChannel(build: string | undefined): UpdateChannel {
  return build === 'dev' ? 'dev' : 'stable';
}
export const DEFAULT_UPDATE_CHANNEL: UpdateChannel = defaultChannel((import.meta as { env?: { VITE_UPDATE_CHANNEL?: string } }).env?.VITE_UPDATE_CHANNEL);
export const UPDATE_CHANNEL_KEY = 'decision-desk:desktop-update-channel';
export const UPDATE_REPOSITORY = 'WxboySuper/decision-desk';
export const STABLE_MANIFEST_URL = `https://github.com/${UPDATE_REPOSITORY}/releases/latest/download/latest.json`;
export const DEV_RELEASES_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases?per_page=100`;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

export interface ReleaseInfo {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: ReleaseAsset[];
}

export interface UpdaterDeps {
  fetch?: typeof fetch;
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
}

export interface UpdateCheckResult {
  status: 'available' | 'current' | 'offline';
  channel: UpdateChannel;
  endpoint?: string;
  currentVersion?: string;
  version?: string;
  notes?: string;
  error?: string;
}

/** What to tell the user after a check that could not finish. Automatic checks say nothing. */
export function offlineMessage(result: UpdateCheckResult, manual: boolean): string | null {
  if (!manual || result.status !== 'offline') return null;
  let host = 'the update server';
  try {
    if (result.endpoint) host = new URL(result.endpoint).host;
  } catch {
    /* Keep the generic name. */
  }
  return `Couldn’t check for updates from ${host}.${result.error ? ` ${result.error}` : ''}`;
}

type TauriScope = { __TAURI__?: { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } } };

const browserStorage = (): StorageLike | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const defaultInvoke = (): UpdaterDeps['invoke'] => {
  if (typeof window === 'undefined') return undefined;
  const invoke = (window as TauriScope).__TAURI__?.core?.invoke;
  return typeof invoke === 'function' ? invoke.bind((window as TauriScope).__TAURI__!.core) : undefined;
};

export function parseChannel(value: string | null | undefined): UpdateChannel {
  return value === 'dev' || value === 'stable' ? value : DEFAULT_UPDATE_CHANNEL;
}

export function loadChannel(store: StorageLike | null = browserStorage()): UpdateChannel {
  try {
    return parseChannel(store?.getItem(UPDATE_CHANNEL_KEY));
  } catch {
    return DEFAULT_UPDATE_CHANNEL;
  }
}

export function saveChannel(channel: UpdateChannel, store: StorageLike | null = browserStorage()): void {
  try {
    store?.setItem(UPDATE_CHANNEL_KEY, channel);
  } catch {
    /* The setting still applies for this session. */
  }
}

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseVersion(value: string): ParsedVersion | null {
  const match = SEMVER_RE.exec(String(value ?? '').trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/** Semver precedence: negative when a is older than b, positive when newer, zero when equal. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) throw new Error(`Invalid semver version: ${!left ? a : b}`);
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (!left.prerelease.length && !right.prerelease.length) return 0;
  if (!left.prerelease.length) return 1;
  if (!right.prerelease.length) return -1;
  const count = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < count; i++) {
    const x = left.prerelease[i];
    const y = right.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNum = /^\d+$/.test(x);
    const yNum = /^\d+$/.test(y);
    if (xNum && yNum) return Number(x) > Number(y) ? 1 : -1;
    if (xNum !== yNum) return xNum ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  try {
    return compareVersions(candidate, current) > 0;
  } catch {
    return false;
  }
}

/** Selects the highest-semver non-draft pre-release published with a latest.json manifest. */
export function selectDevRelease(releases: readonly ReleaseInfo[]): { tag: string; version: string } | null {
  let best: { tag: string; version: string } | null = null;
  for (const item of releases) {
    if (!item || item.draft || item.prerelease !== true) continue;
    const tag = typeof item.tag_name === 'string' ? item.tag_name : '';
    if (!tag.startsWith('dev-')) continue;
    const version = tag.slice('dev-'.length);
    if (!parseVersion(version)) continue;
    if (!Array.isArray(item.assets) || !item.assets.some((asset) => asset?.name === 'latest.json')) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { tag, version };
  }
  return best;
}

export function manifestUrlForTag(tag: string, repo = UPDATE_REPOSITORY): string {
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/latest.json`;
}

type DevEndpoint = { status: 'endpoint'; endpoint: string } | { status: 'current' } | { status: 'offline' };

async function endpointForDev(deps: UpdaterDeps): Promise<DevEndpoint> {
  const fetchFn = deps.fetch ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!fetchFn) return { status: 'offline' };
  try {
    const response = await fetchFn(DEV_RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' } });
    if (!response.ok) return { status: 'offline' };
    const releases = await response.json() as ReleaseInfo[];
    if (!Array.isArray(releases)) return { status: 'offline' };
    const selected = selectDevRelease(releases);
    return selected ? { status: 'endpoint', endpoint: manifestUrlForTag(selected.tag) } : { status: 'current' };
  } catch {
    return { status: 'offline' };
  }
}

/** Checks the selected channel. Network or shell failures return "offline" without throwing. */
export async function checkForUpdate(channel: UpdateChannel, deps: UpdaterDeps = {}): Promise<UpdateCheckResult> {
  const invoke = deps.invoke ?? defaultInvoke();
  if (!invoke) return { status: 'offline', channel };
  let endpoint: string;
  if (channel === 'dev') {
    const resolved = await endpointForDev(deps);
    if (resolved.status !== 'endpoint') return { status: resolved.status, channel };
    endpoint = resolved.endpoint;
  } else {
    endpoint = STABLE_MANIFEST_URL;
  }
  try {
    const raw = await invoke('desktop_check_update', { endpoint });
    const info = (raw ?? {}) as { currentVersion?: unknown; version?: unknown; notes?: unknown };
    const currentVersion = typeof info.currentVersion === 'string' ? info.currentVersion : undefined;
    const version = typeof info.version === 'string' ? info.version : undefined;
    if (!version) return { status: 'current', channel, currentVersion };
    if (currentVersion && !isNewerVersion(version, currentVersion)) {
      return { status: 'current', channel, currentVersion };
    }
    return {
      status: 'available',
      channel,
      endpoint,
      currentVersion,
      version,
      notes: typeof info.notes === 'string' ? info.notes : undefined,
    };
  } catch (error) {
    return { status: 'offline', channel, endpoint, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Downloads, installs and relaunches into the update. Returns false instead of throwing. */
export async function installUpdate(endpoint: string, deps: UpdaterDeps = {}): Promise<boolean> {
  const invoke = deps.invoke ?? defaultInvoke();
  if (!invoke) return false;
  try {
    await invoke('desktop_install_update', { endpoint });
    return true;
  } catch {
    return false;
  }
}

/** Broadcaster control room and shared broadcast rooms: an update is offered as a small notice, never a modal. */
export function isBroadcastRoute(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has('broadcaster') || params.has('bcast') || params.has('output');
}

/** The native on-air output window shows only the program picture: it never shows update UI. */
export function isOutputRoute(search: string): boolean {
  return new URLSearchParams(search).has('output');
}
