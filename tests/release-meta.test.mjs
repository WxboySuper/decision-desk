import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildManifest,
  devVersion,
  installerName,
  isValidSemver,
  releaseNotes,
  stableVersion,
  tagForDev,
  tagForStable,
  tauriConfigOverride,
} from '../scripts/release-meta.mjs';

// Versions are valid semver and derived from CI run numbers; nothing is committed.
assert.equal(devVersion('0.1.0', 1), '0.1.0-dev.1');
assert.equal(devVersion('0.1.0', 12345), '0.1.0-dev.12345');
assert.ok(isValidSemver(devVersion('0.1.0', 42)), 'dev versions are valid semver');
assert.ok(!isValidSemver('0.1.0-dev.01'), 'numeric prerelease identifiers cannot have leading zeros');
for (const bad of [0, -1, 1.5, 'abc', NaN]) {
  assert.throws(() => devVersion('0.1.0', bad), /run number/i, `rejects run number ${String(bad)}`);
}
assert.throws(() => devVersion('v0.1.0', 2), /base version/i, 'base version must be plain semver');

// Stable versions accept a leading v but reject prereleases and invalid semver.
assert.equal(stableVersion('1.2.3'), '1.2.3');
assert.equal(stableVersion('v1.2.3'), '1.2.3');
assert.equal(stableVersion('  v2.0.0 '), '2.0.0');
for (const bad of ['1.2', '01.2.3', '1.2.3-rc.1', 'version', '', 'v']) {
  assert.throws(() => stableVersion(bad), /stable version|semver/i, `rejects stable version "${bad}"`);
}
assert.ok(isValidSemver('1.2.3'), 'plain semver is valid');
assert.ok(!isValidSemver('1.2'), 'short versions are invalid');

// Tags distinguish pre-releases from full releases.
assert.equal(tagForDev('0.1.0-dev.7'), 'dev-0.1.0-dev.7');
assert.equal(tagForStable('1.2.3'), 'v1.2.3');

// Updater manifest points at the GitHub release asset with a safe filename.
assert.equal(installerName('0.1.0-dev.7'), 'Decision-Desk_0.1.0-dev.7_x64-setup.exe');
const manifest = buildManifest({
  version: '0.1.0-dev.7',
  tag: 'dev-0.1.0-dev.7',
  repo: 'WxboySuper/decision-desk',
  installer: installerName('0.1.0-dev.7'),
  signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZQ==\n',
  notes: 'Dev build from CI run 7.',
  pubDate: '2026-12-21T12:00:00.000Z',
});
assert.equal(manifest.version, '0.1.0-dev.7');
assert.equal(manifest.notes, 'Dev build from CI run 7.');
assert.equal(manifest.pub_date, '2026-12-21T12:00:00.000Z');
assert.deepEqual(manifest.platforms['windows-x86_64'], {
  signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZQ==',
  url: 'https://github.com/WxboySuper/decision-desk/releases/download/dev-0.1.0-dev.7/Decision-Desk_0.1.0-dev.7_x64-setup.exe',
});
assert.throws(() => buildManifest({ ...manifest, version: 'nope' }), /semver/i);
assert.throws(() => buildManifest({
  version: '1.0.0', tag: 'v1.0.0', repo: 'a/b', installer: 'x.exe', signature: '  ', pubDate: '2026-12-21T12:00:00.000Z',
}), /signature/i);

// Tauri build override carries only CI-owned values; the base config stays uncommitted by CI.
assert.deepEqual(tauriConfigOverride('0.1.0-dev.7'), {
  version: '0.1.0-dev.7',
  bundle: { createUpdaterArtifacts: true },
});
assert.deepEqual(tauriConfigOverride('0.1.0-dev.7', { updater: false }), {
  version: '0.1.0-dev.7',
  bundle: { createUpdaterArtifacts: false },
});
assert.throws(() => tauriConfigOverride('bad'), /semver/i);

// The checked-in Tauri config carries the updater public key.
const conf = JSON.parse(readFileSync(new URL('../desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
assert.equal(conf.version, '0.1.0', 'base config keeps the static base version (no per-build bump)');
assert.match(Buffer.from(conf.plugins.updater.pubkey, 'base64').toString('utf8'), /^untrusted comment: minisign public key: /);
assert.ok(Array.isArray(conf.plugins?.updater?.endpoints) && conf.plugins.updater.endpoints.length === 1);

// Release notes list what the last release did not have, grouped by section.
const before = '# Changelog\n\n## Unreleased\n\n### Fixed\n- Old fix. (#1)\n';
const after = '# Changelog\n\n## Unreleased\n\n### Added\n- New thing\n  wrapped. (#3)\n\n### Fixed\n- New fix. (#2)\n- Old fix. (#1)\n\n## 2026-01-01\n\n- Ancient. (#0)\n';
assert.equal(releaseNotes(after, after.replace(/- New[^\n]*\n(  [^\n]*\n)?/g, '')), '### Added\n- New thing wrapped. (#3)\n\n### Fixed\n- New fix. (#2)');
assert.equal(releaseNotes(before.replace(/\n/g, '\r\n'), before), 'No player-facing changes since the last release.');
assert.equal(releaseNotes(after), '### Added\n- New thing wrapped. (#3)\n\n### Fixed\n- New fix. (#2)\n- Old fix. (#1)', 'first release lists Unreleased only');
assert.equal(releaseNotes(before), '### Fixed\n- Old fix. (#1)', 'Unreleased may be the last section');

console.log('release metadata: passed');

{
  const { isSuperseded } = await import('../scripts/release-meta.mjs');
  assert.equal(isSuperseded('10', '{"number":"11"}'), true);
  assert.equal(isSuperseded('10', '{"number":10}'), false);
  assert.equal(isSuperseded('10', '{"number":9}'), false);
  assert.equal(isSuperseded('10', ''), false, 'an unreachable site does not block a release');
}
