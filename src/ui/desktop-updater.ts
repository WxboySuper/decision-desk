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
const RELEASE_PAGE_SIZE = 100;
/** Enough pages for a long Dev history; a longer list gives up and the panel shows the newest notes only. */
const MAX_RELEASE_PAGES = 5;
const RELEASE_LIST_TIMEOUT_MS = 8000;

export function releasesPageUrl(page: number): string {
  return page > 1 ? `${DEV_RELEASES_URL}&page=${page}` : DEV_RELEASES_URL;
}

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
  /** The CHANGELOG entries this release adds (written by CI from scripts/release-meta.mjs). */
  body?: string;
}

/** Change notes grouped by CHANGELOG section, each line once, newest first. */
export interface ChangeGroup {
  section: string;
  items: string[];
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
  /** The newest release's notes from the updater manifest: what the panel shows when the full list is unavailable. */
  notes?: string;
  /** Every change between the installed version and this one on this channel, when the release list loaded. */
  changes?: ChangeGroup[];
  changesLoaded?: boolean;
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

/** Releases as far as they could be read. `complete` is false when a later page failed or the list is longer than the cap. */
export interface ReleaseListing {
  releases: ReleaseInfo[];
  complete: boolean;
}

/** Releases in the repository, newest first, page by page. Null when even the first page fails or fetch is missing. */
export async function fetchReleaseList(deps: UpdaterDeps = {}): Promise<ReleaseListing | null> {
  const fetchFn = deps.fetch ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!fetchFn) return null;
  const releases: ReleaseInfo[] = [];
  for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
    const batch = await fetchReleasePage(fetchFn, releasesPageUrl(page));
    if (!batch) return page === 1 ? null : { releases, complete: false };
    releases.push(...batch);
    if (batch.length < RELEASE_PAGE_SIZE) return { releases, complete: true };
  }
  return { releases, complete: false };
}

async function fetchReleasePage(fetchFn: typeof fetch, url: string): Promise<ReleaseInfo[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RELEASE_LIST_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { headers: { Accept: 'application/vnd.github+json' }, signal: controller.signal });
    if (!response.ok) return null;
    const batch: unknown = await response.json();
    return Array.isArray(batch) ? batch as ReleaseInfo[] : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The version a release stands for on a channel: dev-<version> pre-releases on Dev, v<version> full releases on Stable. */
export function releaseVersion(item: ReleaseInfo, channel: UpdateChannel): string | null {
  if (!item || item.draft) return null;
  const tag = typeof item.tag_name === 'string' ? item.tag_name : '';
  let version: string;
  if (channel === 'dev') {
    if (item.prerelease !== true || !tag.startsWith('dev-')) return null;
    version = tag.slice('dev-'.length);
  } else {
    if (item.prerelease === true || !tag.startsWith('v')) return null;
    version = tag.slice(1);
  }
  return parseVersion(version) ? version : null;
}

export interface ReleaseChange {
  version: string;
  body: string;
}

/** Releases on `channel` newer than `installed` and up to `target`, newest first. Null if `target` is not on that channel. */
export function releaseChangesBetween(
  releases: readonly ReleaseInfo[],
  channel: UpdateChannel,
  installed: string,
  target: string,
): ReleaseChange[] | null {
  if (!parseVersion(installed) || !parseVersion(target)) return null;
  const published: ReleaseChange[] = [];
  for (const item of releases) {
    const version = releaseVersion(item, channel);
    if (version) published.push({ version, body: typeof item.body === 'string' ? item.body : '' });
  }
  if (!published.some((item) => item.version === target)) return null;
  return published
    .filter((item) => compareVersions(item.version, installed) > 0 && compareVersions(item.version, target) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** CHANGELOG entries in one release body. Wrapped lines join their entry; any other text (the CI footer) is ignored. */
export function parseReleaseBody(body: string): { section: string; text: string }[] {
  const entries: { section: string; text: string }[] = [];
  let section = 'Changed';
  let open: { section: string; text: string } | null = null;
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('### ')) {
      section = line.slice(4).trim() || 'Changed';
      open = null;
    } else if (line.startsWith('- ')) {
      open = { section, text: line.slice(2).trim() };
      entries.push(open);
    } else if (open && /^\s+\S/.test(line)) {
      open.text += ` ${line.trim()}`;
    } else {
      open = null;
    }
  }
  return entries.filter((entry) => entry.text);
}

const SECTION_ORDER = ['Added', 'Changed', 'Fixed', 'Sim'];

/** Merges release bodies (newest first) into one list per section. Each line appears once, at its newest release. */
export function mergeChangeNotes(bodies: readonly string[]): ChangeGroup[] {
  const seen = new Set<string>();
  const groups = new Map<string, string[]>();
  for (const body of bodies) {
    for (const { section, text } of parseReleaseBody(body)) {
      const key = text.replace(/\s+/g, ' ').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      groups.set(section, [...(groups.get(section) ?? []), text]);
    }
  }
  const rank = (section: string) => {
    const index = SECTION_ORDER.indexOf(section);
    return index === -1 ? SECTION_ORDER.length : index;
  };
  return [...groups]
    .map(([section, items]) => ({ section, items }))
    .sort((a, b) => rank(a.section) - rank(b.section));
}

/** Change groups for the installed-to-target range, or null unless the whole list was read and it contains that range. */
export function changeGroupsFor(
  listing: ReleaseListing | null,
  channel: UpdateChannel,
  installed: string,
  target: string,
): ChangeGroup[] | null {
  if (!listing?.complete) return null;
  const between = releaseChangesBetween(listing.releases, channel, installed, target);
  return between ? mergeChangeNotes(between.map((change) => change.body)) : null;
}

/** Checks the selected channel. Network or shell failures return "offline" without throwing. */
export async function checkForUpdate(channel: UpdateChannel, deps: UpdaterDeps = {}): Promise<UpdateCheckResult> {
  const invoke = deps.invoke ?? defaultInvoke();
  if (!invoke) return { status: 'offline', channel };
  let endpoint: string;
  let listing: ReleaseListing | null = null;
  if (channel === 'dev') {
    listing = await fetchReleaseList(deps);
    if (!listing) return { status: 'offline', channel };
    const selected = selectDevRelease(listing.releases);
    if (!selected) return { status: 'current', channel };
    endpoint = manifestUrlForTag(selected.tag);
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
    // The full list is for the panel only. If it fails, the install still goes ahead with the manifest's notes.
    const changes = currentVersion ? changeGroupsFor(listing ?? await fetchReleaseList(deps), channel, currentVersion, version) : null;
    return {
      status: 'available',
      channel,
      endpoint,
      currentVersion,
      version,
      notes: typeof info.notes === 'string' ? info.notes : undefined,
      changes: changes ?? undefined,
      changesLoaded: changes !== null,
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
