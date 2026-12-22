import {
  DEFAULT_UPDATE_CHANNEL,
  defaultChannel,
  DEV_RELEASES_URL,
  STABLE_MANIFEST_URL,
  changeGroupsFor,
  checkForUpdate,
  fetchReleaseList,
  mergeChangeNotes,
  offlineMessage,
  parseReleaseBody,
  releaseChangesBetween,
  releaseVersion,
  releasesPageUrl,
  compareVersions,
  installUpdate,
  isBroadcastRoute,
  isOutputRoute,
  isNewerVersion,
  loadChannel,
  manifestUrlForTag,
  parseChannel,
  saveChannel,
  selectDevRelease,
  type ReleaseInfo,
  type StorageLike,
} from '../src/ui/desktop-updater';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };
const throws = (fn: () => unknown, message: string) => {
  checks++;
  try { fn(); } catch { return; }
  throw new Error(message);
};

// Channel setting: Stable is the default; only explicit "dev" selects Dev; storage failures are harmless.
eq(DEFAULT_UPDATE_CHANNEL, 'stable', 'Stable is the default channel');
eq(parseChannel(null), 'stable', 'unset channel is Stable');
eq(defaultChannel('dev'), 'dev', 'a dev build follows Dev until the player chooses');
eq(defaultChannel('stable'), 'stable', 'a stable build follows Stable');
eq(defaultChannel(undefined), 'stable', 'a local build follows Stable');
eq(parseChannel('dev'), 'dev', 'dev is Dev');
eq(parseChannel('stable'), 'stable', 'stable is Stable');
eq(parseChannel('DEV'), 'stable', 'unknown case falls back to Stable');
eq(parseChannel('beta'), 'stable', 'unknown channel falls back to Stable');
const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
};
const store = memory();
eq(loadChannel(store), 'stable', 'empty storage loads Stable');
saveChannel('dev', store);
eq(loadChannel(store), 'dev', 'saved channel loads back');
saveChannel('stable', store);
eq(loadChannel(store), 'stable', 'saved Stable loads back');
const broken: StorageLike = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
eq(loadChannel(broken), 'stable', 'blocked storage still defaults to Stable');
saveChannel('dev', broken);
eq(loadChannel(null), 'stable', 'no storage defaults to Stable');

// Semver ordering, including prereleases and build metadata.
ok(compareVersions('0.1.0', '0.1.0') === 0, 'equal versions compare equal');
ok(compareVersions('0.1.0', '0.0.9') > 0, 'higher patch compares higher');
ok(compareVersions('1.0.0', '0.9.9') > 0, 'higher major compares higher');
ok(compareVersions('0.1.0-dev.2', '0.1.0-dev.10') < 0, 'numeric prerelease identifiers compare numerically');
ok(compareVersions('0.1.0-dev.10', '0.1.0') < 0, 'prerelease is older than the release');
ok(compareVersions('0.1.0-dev', '0.1.0-dev.1') < 0, 'shorter prerelease list is older');
ok(compareVersions('1.0.0-alpha', '1.0.0-alpha.1') < 0, 'alpha compares before alpha.1');
ok(compareVersions('1.0.0-alpha.1', '1.0.0-beta') < 0, 'lexical prerelease order');
ok(compareVersions('1.0.0+build.1', '1.0.0+build.2') === 0, 'build metadata is ignored');
ok(isNewerVersion('0.1.0-dev.43', '0.1.0-dev.42'), 'next dev build is newer');
ok(isNewerVersion('0.1.0', '0.1.0-dev.42'), 'stable is newer than its prerelease');
ok(!isNewerVersion('0.1.0-dev.42', '0.1.0'), 'prerelease is not newer than stable');
ok(!isNewerVersion('0.1.0', '0.1.0'), 'same version is not newer');
ok(!isNewerVersion('not-a-version', '0.1.0'), 'invalid candidate is not newer');
throws(() => compareVersions('1.2', '1.2.3'), 'compareVersions rejects invalid semver');

// Dev release selection from GitHub releases: only non-draft pre-releases with a latest.json asset.
const release = (tag_name: string, extra: Partial<ReleaseInfo> = {}): ReleaseInfo => ({
  tag_name,
  draft: false,
  prerelease: true,
  assets: [{ name: 'latest.json' }, { name: 'installer.exe' }],
  ...extra,
});
const releases: ReleaseInfo[] = [
  release('dev-0.1.0-dev.9'),
  release('v0.1.0', { prerelease: false }),
  release('dev-0.1.0-dev.11', { draft: true }),
  release('dev-0.1.0-dev.10'),
  release('dev-0.1.0-dev.12', { assets: [{ name: 'installer.exe' }] }),
  release('dev-broken'),
  { tag_name: 'dev-0.1.0-dev.13', prerelease: true },
  release('dev-0.0.9-dev.999'),
];
eq(selectDevRelease(releases)?.version, '0.1.0-dev.10', 'picks the highest semver dev pre-release');
eq(selectDevRelease(releases)?.tag, 'dev-0.1.0-dev.10', 'returns the release tag');
eq(selectDevRelease([]), null, 'no releases means no dev update');
eq(manifestUrlForTag('dev-0.1.0-dev.10'), 'https://github.com/WxboySuper/decision-desk/releases/download/dev-0.1.0-dev.10/latest.json', 'dev manifest URL uses the release tag');

// Stable checks use the latest full release manifest. The release list is read only to show what changed.
const stableCalls: { command: string; args?: Record<string, unknown> }[] = [];
const stableResult = await checkForUpdate('stable', {
  fetch: async () => { throw new Error('offline'); },
  invoke: async (command, args) => {
    stableCalls.push({ command, args });
    return { currentVersion: '0.1.0-dev.42', version: '0.2.0', notes: 'Stable notes', date: null };
  },
});
eq(stableResult.status, 'available', 'newer stable version is available');
eq(stableResult.version, '0.2.0', 'available version is reported');
eq(stableResult.currentVersion, '0.1.0-dev.42', 'current version is reported');
eq(stableResult.endpoint, STABLE_MANIFEST_URL, 'stable endpoint is the latest release manifest');
eq(stableCalls.length, 1, 'stable check invokes the updater once');
eq(stableCalls[0]?.command, 'desktop_check_update', 'stable check calls the desktop updater command');
eq(stableCalls[0]?.args?.endpoint, STABLE_MANIFEST_URL, 'stable check passes the manifest endpoint');

const currentResult = await checkForUpdate('stable', {
  invoke: async () => ({ currentVersion: '0.2.0', version: null, notes: null, date: null }),
});
eq(currentResult.status, 'current', 'no newer release is current');
eq(currentResult.currentVersion, '0.2.0', 'current version is kept when up to date');

const olderResult = await checkForUpdate('stable', {
  invoke: async () => ({ currentVersion: '0.2.0', version: '0.1.0', notes: null, date: null }),
});
eq(olderResult.status, 'current', 'an older manifest version does not offer a downgrade');

const offlineStable = await checkForUpdate('stable', {
  invoke: async () => { throw new Error('offline'); },
});
eq(offlineStable.status, 'offline', 'updater network failure is reported as offline');
const noShell = await checkForUpdate('stable', {});
eq(noShell.status, 'offline', 'a browser without the desktop shell fails silently offline');

// Dev checks list releases, select the newest pre-release, then ask the updater to verify that manifest.
const devCalls: string[] = [];
const devFetch: typeof fetch = async (input) => {
  const url = String(input);
  devCalls.push(url);
  if (url !== DEV_RELEASES_URL) throw new Error(`unexpected fetch ${url}`);
  return new Response(JSON.stringify(releases), { status: 200, headers: { 'content-type': 'application/json' } });
};
const devInvokes: { command: string; args?: Record<string, unknown> }[] = [];
const devResult = await checkForUpdate('dev', {
  fetch: devFetch,
  invoke: async (command, args) => {
    devInvokes.push({ command, args });
    return { currentVersion: '0.1.0-dev.9', version: '0.1.0-dev.10', notes: 'Dev notes', date: null };
  },
});
eq(devResult.status, 'available', 'newer dev build is available');
eq(devResult.version, '0.1.0-dev.10', 'dev version is from the selected release manifest');
eq(devResult.endpoint, 'https://github.com/WxboySuper/decision-desk/releases/download/dev-0.1.0-dev.10/latest.json', 'dev endpoint is that release manifest');
eq(devCalls.length, 1, 'dev check lists releases once');
eq(devInvokes[0]?.command, 'desktop_check_update', 'dev check invokes the updater');
eq(devInvokes[0]?.args?.endpoint, devResult.endpoint, 'dev check passes the selected manifest');

const noDev = await checkForUpdate('dev', {
  fetch: async () => new Response(JSON.stringify([]), { status: 200 }),
  invoke: async () => { throw new Error('should not invoke without a release'); },
});
eq(noDev.status, 'current', 'no dev pre-release means up to date');

const devOffline = await checkForUpdate('dev', {
  fetch: async () => { throw new Error('offline'); },
  invoke: async () => { throw new Error('should not invoke offline'); },
});
eq(devOffline.status, 'offline', 'dev release list failure is offline');

const devHttpError = await checkForUpdate('dev', {
  fetch: async () => new Response('rate limited', { status: 403 }),
  invoke: async () => { throw new Error('should not invoke on HTTP error'); },
});
eq(devHttpError.status, 'offline', 'non-OK GitHub response is offline');

// Installing is a separate user action.
const installCalls: { command: string; args?: Record<string, unknown> }[] = [];
const installed = await installUpdate('https://github.com/example/latest.json', {
  invoke: async (command, args) => { installCalls.push({ command, args }); return null; },
});
ok(installed, 'installUpdate reports success');
eq(installCalls[0]?.command, 'desktop_install_update', 'install calls the desktop install command');
eq(installCalls[0]?.args?.endpoint, 'https://github.com/example/latest.json', 'install passes the manifest endpoint');
ok(!(await installUpdate('https://github.com/example/latest.json', {
  invoke: async () => { throw new Error('offline'); },
})), 'install failure reports false');

// What changed since the installed version: release bodies in the (installed, target] range on one channel.
const notesBody = (...lines: string[]) => `${lines.join('\n')}\n\n---\nDevelopment pre-release for the Dev channel, built by CI run #1 from commit abc.\n`;
const rangeReleases: ReleaseInfo[] = [
  release('dev-0.1.0-dev.8', { body: notesBody('### Added', '- Before the install. (#8)') }),
  release('dev-0.1.0-dev.9', { body: notesBody('### Fixed', '- Already installed. (#9)') }),
  release('dev-0.1.0-dev.12', { body: notesBody('### Fixed', '- Twelve fixed. (#12)', '### Sim', '- A sim change. (#12)') }),
  release('dev-0.1.0-dev.10', { body: notesBody('### Added', '- Ten added. (#10)') }),
  release('dev-0.1.0-dev.13', { body: '### Added\n- Ten added. (#10)\n' }),
  release('dev-0.1.0-dev.11', { body: notesBody('### Added', '- Eleven added. (#11)') }),
  release('dev-0.1.0-dev.14', { body: 'No player-facing changes since the last release.\n' }),
  release('dev-0.1.0-dev.15', { body: notesBody('### Changed', '- A long entry', '  wrapped onto a second line. (#15)') }),
  release('dev-0.1.0-dev.16', { draft: true, body: notesBody('### Added', '- Draft only. (#16)') }),
  release('v0.1.0', { prerelease: false, body: notesBody('### Added', '- A stable release. (#99)') }),
];
const rangeDevGroups = [
  { section: 'Added', items: ['Ten added. (#10)', 'Eleven added. (#11)'] },
  { section: 'Changed', items: ['A long entry wrapped onto a second line. (#15)'] },
  { section: 'Fixed', items: ['Twelve fixed. (#12)'] },
  { section: 'Sim', items: ['A sim change. (#12)'] },
];

eq(releaseVersion(release('dev-0.1.0-dev.10'), 'dev'), '0.1.0-dev.10', 'a dev tag is its version on Dev');
eq(releaseVersion(release('v0.1.0', { prerelease: false }), 'dev'), null, 'a stable release is not a Dev release');
eq(releaseVersion(release('dev-0.1.0-dev.10'), 'stable'), null, 'a Dev pre-release is not a Stable release');
eq(releaseVersion(release('v0.2.0', { prerelease: false }), 'stable'), '0.2.0', 'a v tag is its version on Stable');
eq(releaseVersion(release('windows-installer'), 'stable'), null, 'the installer-only release is ignored');
eq(releaseVersion(release('dev-0.1.0-dev.11', { draft: true }), 'dev'), null, 'drafts are ignored');

const between = releaseChangesBetween(rangeReleases, 'dev', '0.1.0-dev.9', '0.1.0-dev.15') ?? [];
eq(between.map((change) => change.version).join(' '), '0.1.0-dev.15 0.1.0-dev.14 0.1.0-dev.13 0.1.0-dev.12 0.1.0-dev.11 0.1.0-dev.10', 'range is newer than installed, up to the target, newest first, compared numerically');
eq(releaseChangesBetween(rangeReleases, 'stable', '0.1.0-dev.9', '0.1.0')?.map((change) => change.version).join(' '), '0.1.0', 'Stable range holds only full releases');
eq(releaseChangesBetween(rangeReleases, 'dev', '0.1.0-dev.9', '0.1.0-dev.99'), null, 'a target missing from the channel means the range is unknown');
eq(releaseChangesBetween(rangeReleases, 'dev', 'not-a-version', '0.1.0-dev.15'), null, 'an invalid installed version means the range is unknown');
eq(releaseChangesBetween(rangeReleases, 'dev', '0.1.0-dev.15', '0.1.0-dev.15')?.length, 0, 'installing the same build has nothing new');

eq(parseReleaseBody('### Added\n- One. (#1)\n  two. (#1)\n### Fixed\n- Three. (#3)\nfooter text\n').map((e) => `${e.section}:${e.text}`).join('|'), 'Added:One. (#1) two. (#1)|Fixed:Three. (#3)', 'wrapped lines join their entry and footer text is ignored');
eq(parseReleaseBody('### Added\n- <img src=x onerror=alert(1)> stays text\n')[0]?.text, '<img src=x onerror=alert(1)> stays text', 'release text is kept as plain text, never as HTML');

const merged = mergeChangeNotes(between.map((change) => change.body));
eq(JSON.stringify(merged), JSON.stringify(rangeDevGroups), 'ranged notes merge by section, newest first, each line once');
eq(JSON.stringify(mergeChangeNotes([notesBody('### Sim', '- Later sim. (#2)'), notesBody('### Added', '- Earlier. (#1)')]).map((g) => g.section)), '["Added","Sim"]', 'sections come out in Added, Changed, Fixed, Sim order');
eq(mergeChangeNotes([notesBody()]).length, 0, 'release bodies with no entries add no groups');

// The release list pages through GitHub; a list that is cut short is not a complete range.
eq(releasesPageUrl(1), DEV_RELEASES_URL, 'page one is the releases URL');
eq(releasesPageUrl(2), `${DEV_RELEASES_URL}&page=2`, 'later pages add the page number');
const pageRequests: string[] = [];
const paged = await fetchReleaseList({
  fetch: async (input) => {
    const url = String(input);
    pageRequests.push(url);
    const page = url.includes('&page=2') ? rangeReleases.slice(0, 3) : Array.from({ length: 100 }, (_, i) => release(`dev-0.1.0-dev.${200 - i}`));
    return new Response(JSON.stringify(page), { status: 200 });
  },
});
eq(paged?.releases.length, 103, 'every page is read until a short page');
eq(paged?.complete, true, 'a short last page makes the listing complete');
eq(pageRequests.length, 2, 'two pages are requested');
const endless = await fetchReleaseList({
  fetch: async () => new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => release(`dev-0.1.0-dev.${i + 1}`))), { status: 200 }),
});
eq(endless?.complete, false, 'a list longer than the page cap is incomplete');
eq((await fetchReleaseList({ fetch: async () => new Response('nope', { status: 500 }) })), null, 'a failing first page gives no listing');
eq(changeGroupsFor(endless, 'dev', '0.1.0-dev.1', '0.1.0-dev.100'), null, 'an incomplete listing gives no change list');

// Full list in the panel: a Dev install gets every build since the installed one, merged once.
const devFull = await checkForUpdate('dev', {
  fetch: async () => new Response(JSON.stringify(rangeReleases), { status: 200 }),
  invoke: async () => ({ currentVersion: '0.1.0-dev.9', version: '0.1.0-dev.15', notes: 'Newest only', date: null }),
});
eq(devFull.status, 'available', 'the dev update is still offered');
eq(devFull.changesLoaded, true, 'the full list loaded');
eq(JSON.stringify(devFull.changes), JSON.stringify(rangeDevGroups), 'the panel gets every change in the range');
eq(devFull.notes, 'Newest only', 'the manifest notes are kept too');

// A Stable install gets Stable notes only.
const stableFull = await checkForUpdate('stable', {
  fetch: async () => new Response(JSON.stringify(rangeReleases), { status: 200 }),
  invoke: async () => ({ currentVersion: '0.1.0-dev.9', version: '0.1.0', notes: 'Stable notes', date: null }),
});
eq(stableFull.changesLoaded, true, 'stable loads the list too');
eq(JSON.stringify(stableFull.changes), JSON.stringify([{ section: 'Added', items: ['A stable release. (#99)'] }]), 'stable shows stable notes only');

// Failure fallback: the update is still offered with the newest notes, and the panel says the full list is missing.
for (const [label, fetchImpl] of [
  ['network error', async () => { throw new Error('offline'); }],
  ['rate limit', async () => new Response('rate limited', { status: 403 })],
  ['malformed body', async () => new Response('{}', { status: 200 })],
] as const) {
  const fallback = await checkForUpdate('stable', {
    fetch: fetchImpl as typeof fetch,
    invoke: async () => ({ currentVersion: '0.1.0-dev.9', version: '0.1.0', notes: 'Newest only', date: null }),
  });
  eq(fallback.status, 'available', `${label}: the install is still offered`);
  eq(fallback.notes, 'Newest only', `${label}: falls back to the manifest notes`);
  eq(fallback.changes, undefined, `${label}: no full list`);
  eq(fallback.changesLoaded, false, `${label}: says the full list could not be loaded`);
}
const missingTarget = await checkForUpdate('stable', {
  fetch: async () => new Response(JSON.stringify(rangeReleases.slice(0, 2)), { status: 200 }),
  invoke: async () => ({ currentVersion: '0.1.0-dev.9', version: '0.1.0', notes: 'Newest only', date: null }),
});
eq(missingTarget.changesLoaded, false, 'a list without the installed target falls back');
eq(changeGroupsFor(null, 'dev', '0.1.0-dev.9', '0.1.0-dev.15'), null, 'no listing means no change list');

// Broadcast routes never show an update prompt.
ok(isBroadcastRoute('?broadcaster=SEED'), 'control room is a broadcast route');
ok(isBroadcastRoute('?bcast=ABCDE'), 'shared broadcast room is a broadcast route');
ok(isBroadcastRoute('?output=1'), 'output window is a broadcast route');
ok(!isBroadcastRoute(''), 'home is not a broadcast route');
ok(!isBroadcastRoute('?room=ABCDE'), 'watch room is not a broadcast route');

// A check the user asked for must say why nothing happened; automatic checks stay quiet.
const failed = await checkForUpdate('stable', {
  invoke: async () => { throw new Error('error sending request'); },
});
const said = offlineMessage(failed, true) ?? '';
ok(said.includes('github.com') && said.includes('error sending request'), 'manual check names the server and the error');
ok(offlineMessage(failed, false) === null, 'automatic check stays quiet');

// Broadcast screens get a corner notice; only the native output window is silent.
ok(isOutputRoute('?output=1'), 'output window never shows update UI');
ok(!isOutputRoute('?broadcaster=SEED'), 'control room is not the output window');
ok(!isOutputRoute('?bcast=ABCDE'), 'broadcast room is not the output window');
ok(!isOutputRoute(''), 'home is not the output window');

console.log(`desktop updater: ${checks} checks passed`);
