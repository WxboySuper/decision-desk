import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');

// There is exactly one workflow.
assert.deepEqual(readdirSync(new URL('../.github/workflows/', import.meta.url)), ['ci.yml']);

// It stays on GitHub-hosted runners; nothing depends on a self-hosted runner.
assert.doesNotMatch(ci, /self-hosted/, 'no self-hosted runners');
assert.doesNotMatch(ci, /pull_request_target/, 'never uses pull_request_target');
assert.match(ci, /runs-on:\s*(ubuntu|windows)-latest/, 'uses GitHub-hosted runners');

// Stages: plan, checks, gate, package, release.
const job = (name) => ci.split(new RegExp(`^  ${name}:$`, 'm'))[1].split(/^  [a-z]+:$/m)[0];
const condition = (name) => job(name).split(/^    (?:runs-on|strategy):/m)[0];

assert.match(ci, /pull_request:/, 'CI runs for pull requests');
assert.match(ci, /tags: \["v\*"\]/, 'CI runs for release tags');
assert.match(ci, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*version:/, 'manual runs take an optional release version');
assert.match(job('test'), /shard:\s*\[1, 2, 3, 4, 5, 6, 7, 8\]/, 'CI has eight test shards');
assert.match(job('test'), /--shard \$\{\{ matrix\.shard \}\}\/8/, 'shards use the shard runner option');
assert.match(condition('engine'), /needs\.plan\.outputs\.engine == 'true'/, 'engine shards are skipped as a whole');
assert.match(job('engine'), /npm run test:engine -- --shard \$\{\{ matrix\.shard \}\}\/5/, 'engine calibration runs in parallel shards');

// Stable runs reuse the deployed commit's build number, and only the public repository releases.
assert.match(job('plan'), /github\.repository == 'WxboySuper\/decision-desk' && github\.event\.repository\.private == false/, 'releases are limited to the public repository');
assert.match(job('plan'), /target_commitish == [\s\S]*split\(/, 'stable release reuses the build number of that commit\'s Dev release');

// Builds are made once and reused.
assert.match(job('build'), /name: dist/, 'web build is kept for the deploy');
assert.match(job('build'), /name: desktop-dist/, 'desktop bundle is kept for the desktop stages');
for (const name of ['desktop', 'package']) {
  assert.match(job(name), /download-artifact@v4[\s\S]*name: desktop-dist/, `${name} reuses the desktop bundle`);
  assert.doesNotMatch(job(name), /run build:web|run: npm run build/, `${name} does not rebuild the web app`);
}

assert.match(job('summary'), /needs: \[plan, build, test, multiplayer, engine, changelog, desktop\]\s*\n\s*if: always\(\)/, 'gate runs after every check');
assert.match(job('summary'), /plan\|build\|test\|multiplayer\)/, 'the multiplayer check cannot be skipped');
assert.match(job('multiplayer'), /wrangler dev[\s\S]*npm run mp:smoke[\s\S]*npm run mp:primary-smoke/, 'multiplayer is checked against a local server before anything ships');

// The installer is built and signed before anything is published.
const pack = job('package');
assert.match(pack, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/, 'package signs updater artifacts');
assert.match(pack, /Tauri did not produce the \.sig file/, 'package fails when updater signing is missing');
assert.match(pack, /name: release-assets/, 'installer is held for the release');
assert.doesNotMatch(pack, /gh release (create|upload|delete)|wrangler/, 'package publishes nothing');

// Website and desktop ship from one job, or neither does.
const releaseIf = condition('release');
assert.match(releaseIf, /!cancelled\(\) && needs\.summary\.result == 'success'/, 'release requires passing checks');
assert.match(releaseIf, /github\.event_name != 'pull_request'/, 'pull requests never release');
assert.match(releaseIf, /needs\.package\.result == 'success'/, 'nothing ships unless the installer was built');
assert.match(releaseIf, /needs\.plan\.outputs\.channel != 'none'/, 'a merge to main releases nothing');

// Dev releases are cut by a timer, not by each merge.
assert.match(ci, /schedule:\s*\n(\s*#.*\r?\n)?\s*- cron: "53 3,9,15,21 \* \* \*"/, 'releases run every six hours');
assert.doesNotMatch(job('plan'), /"\$EVENT" = "push" \] \|\|/, 'a push to main is not a Dev release');
assert.match(job('plan'), /"\$EVENT" = "schedule"[\s\S]*"\$last" = "\$HEAD_SHA"[\s\S]*channel=none/, 'the timer skips a commit that is already released');
const release = job('release');
assert.match(release, /wrangler deploy[\s\S]*Verify the deployment is live[\s\S]*npm run mp:smoke[\s\S]*gh release create/, 'desktop publishes only after the website checks out');
assert.match(release, /if: github\.ref == 'refs\/heads\/main' && !inputs\.version && steps\.guard\.outputs\.superseded != 'true'\s+run: npx wrangler deploy/, 'a stable release does not redeploy the site');
assert.match(release, /failure\(\) && steps\.web\.outcome == 'success'[\s\S]*wrangler rollback/, 'a failed release rolls the website back');
assert.match(release, /failure\(\) && steps\.publish\.outputs\.created == 'true'/, 'a failed release removes only what it published');
assert.match(release, /--prerelease/, 'dev release is a pre-release');
assert.match(release, /--latest/, 'stable release is marked latest');
assert.match(release, /latest\.json|release-assets/, 'release publishes updater metadata');
assert.equal((ci.match(/wrangler deploy/g) ?? []).length, 1, 'there is one place that deploys');
assert.match(job('plan'), /workflow_dispatch" \] && \[ -z "\$REQUESTED_VERSION"/, 'a manual run releases both as well');

// Runs on main start at once; only the release queues, and an older run cannot release over a newer one.
assert.match(ci, /group: ci-\$\{\{ github\.ref == 'refs\/heads\/main' && github\.run_id \|\| github\.ref \}\}/, 'main runs do not wait for each other');
assert.match(release, /group: deploy-production\s+cancel-in-progress: false\s+queue: max/, 'releases run one at a time and all keep their place');
assert.match(release, /release-meta\.mjs superseded[\s\S]*wrangler deploy/, 'the newer-build check comes before the deploy');
for (const name of ['Deploy', 'Publish release', 'Write change notes and the updater manifest']) {
  assert.match(release.split(new RegExp(`- name: ${name}\\r?\\n`))[1].split('- name:')[0], /steps\.guard\.outputs\.superseded != 'true'/, `${name} is skipped for a superseded run`);
}
assert.doesNotMatch(pack, /release-meta\.mjs (notes|manifest)/, 'notes are written where releases are serialized');

// upload-artifact drops the folder name when it uploads a single directory, so the release must name it again.
assert.match(release, /name: release-assets\s+path: release-assets\r?\n/, 'the installer lands where the release looks for it');

// The base Tauri config carries the updater public key (never the private one).
const tauri = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
assert.match(Buffer.from(tauri.plugins.updater.pubkey, 'base64').toString('utf8'), /^untrusted comment: minisign public key: /, 'updater has a real public key');
assert.ok(tauri.plugins.updater.endpoints[0].startsWith('https://github.com/'));

assert.match(ci, /VITE_UPDATE_CHANNEL: \$\{\{ needs\.plan\.outputs\.channel \}\}/, 'the desktop bundle knows which channel it is built for');
assert.match(job('release'), /gh release upload windows-installer Decision-Desk-Setup\.exe --clobber/, 'website download file is refreshed');
assert.match(readFileSync(new URL('../src/ui/desktop.ts', import.meta.url), 'utf8'), /releases\/download\/windows-installer\/Decision-Desk-Setup\.exe/, 'site links the installer directly');

console.log('CI and release workflows: passed');
