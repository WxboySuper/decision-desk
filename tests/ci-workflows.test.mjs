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

// Stages: plan, checks, gate, deploy, release.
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
assert.match(job('plan'), /runs\?head_sha=.*status=success/, 'stable release reuses the commit CI build number');

// Builds are made once and reused.
assert.match(job('build'), /name: dist/, 'web build is kept for the deploy');
assert.match(job('build'), /name: desktop-dist/, 'desktop bundle is kept for the desktop stages');
for (const name of ['desktop', 'release']) {
  assert.match(job(name), /download-artifact@v4[\s\S]*name: desktop-dist/, `${name} reuses the desktop bundle`);
  assert.doesNotMatch(job(name), /run build:web|run: npm run build/, `${name} does not rebuild the web app`);
}

assert.match(job('summary'), /needs: \[plan, build, test, engine, changelog, desktop\]\s*\n\s*if: always\(\)/, 'gate runs after every check');

const deployIf = condition('deploy');
assert.match(deployIf, /github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'/, 'deploy only runs on main, never on pull requests');
assert.match(deployIf, /!inputs\.version/, 'a stable release run does not redeploy the site');
// A skipped job anywhere upstream skips dependants unless they use a status function.
assert.match(deployIf, /!cancelled\(\)/, 'deploy is not skipped just because a filtered job was skipped');
assert.match(deployIf, /needs\.summary\.result == 'success'/, 'deploy requires the gate to pass');
assert.match(deployIf, /needs\.build\.result == 'success'/, 'deploy requires the build to pass');
assert.match(job('deploy'), /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/, 'deploy keeps Cloudflare credentials');
assert.match(job('deploy'), /Verify the deployment is live/, 'deploy still verifies /version.json');
assert.match(job('deploy'), /Smoke-test multiplayer on the live site/, 'deploy still smoke-tests multiplayer');

const releaseIf = condition('release');
assert.match(releaseIf, /!cancelled\(\) && needs\.summary\.result == 'success'/, 'release requires passing checks');
assert.match(releaseIf, /channel == 'stable'/, 'stable releases');
assert.match(releaseIf, /channel == 'dev' && needs\.deploy\.result == 'success'/, 'dev release follows a successful deploy');
const release = job('release');
assert.match(release, /--prerelease/, 'dev release is a pre-release');
assert.match(release, /--latest/, 'stable release is marked latest');
assert.match(release, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/, 'release signs updater artifacts');
assert.match(release, /Tauri did not produce the \.sig file/, 'release fails when updater signing is missing');
assert.match(release, /latest\.json/, 'release publishes updater metadata');

// The base Tauri config carries the updater public key (never the private one).
const tauri = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
assert.match(Buffer.from(tauri.plugins.updater.pubkey, 'base64').toString('utf8'), /^untrusted comment: minisign public key: /, 'updater has a real public key');
assert.ok(tauri.plugins.updater.endpoints[0].startsWith('https://github.com/'));

assert.match(ci, /VITE_UPDATE_CHANNEL: \$\{\{ needs\.plan\.outputs\.channel \}\}/, 'the desktop bundle knows which channel it is built for');
assert.match(release, /gh release upload windows-installer Decision-Desk-Setup\.exe --clobber/, 'website download file is refreshed');
assert.match(readFileSync(new URL('../src/ui/desktop.ts', import.meta.url), 'utf8'), /releases\/download\/windows-installer\/Decision-Desk-Setup\.exe/, 'site links the installer directly');

console.log('CI and release workflows: passed');
