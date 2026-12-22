import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');
const release = read('.github/workflows/release.yml');
const desktop = read('.github/workflows/desktop.yml');

// All workflows stay on GitHub-hosted runners; nothing depends on a self-hosted runner.
for (const [name, text] of [['ci.yml', ci], ['release.yml', release], ['desktop.yml', desktop]]) {
  assert.doesNotMatch(text, /self-hosted/, `${name} does not use self-hosted runners`);
  assert.doesNotMatch(text, /pull_request_target/, `${name} never uses pull_request_target`);
  assert.match(text, /runs-on:\s*(ubuntu|windows)-latest/, `${name} uses GitHub-hosted runners`);
}

// CI runs on pull_request and push, shards the test suite, and has a required summary job.
assert.match(ci, /pull_request:/, 'CI runs for pull requests');
assert.match(ci, /matrix:\s*\n\s*shard:\s*\[1, 2, 3, 4, 5, 6, 7, 8\]/, 'CI has eight test shards');
assert.match(ci, /--shard \$\{\{ matrix\.shard \}\}\/8/, 'shards use the shard runner option');
assert.match(ci, /matrix:\s*\n\s*shard:\s*\[1, 2, 3, 4, 5\][\s\S]*?npm run test:engine -- --shard \$\{\{ matrix\.shard \}\}\/5/, 'engine calibration also runs in parallel shards');
assert.match(ci, /summary:\s*\n\s*name: CI summary\s*\n\s*needs:\s*\[build, test, engine, changelog\]\s*\n\s*if: always\(\)/, 'summary job runs after all required jobs');
assert.match(ci, /deploy:\s*\n\s*name: Deploy to Cloudflare\s*\n\s*needs:\s*\[summary, build\]/, 'deploy waits for the summary job');
const deploy = ci.split(/^  deploy:$/m)[1];
const deployIf = deploy.split(/^    runs-on:/m)[0];
assert.match(deployIf, /github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'/, 'deploy only runs on main, never on pull requests');
// A skipped job anywhere upstream (changelog on main pushes) skips dependants unless they use a status function.
assert.match(deployIf, /!cancelled\(\)/, 'deploy is not skipped just because a filter job was skipped');
assert.match(deployIf, /needs\.summary\.result == 'success'/, 'deploy still requires the CI summary to pass');
assert.match(deployIf, /needs\.build\.result == 'success'/, 'deploy still requires the build to pass');
assert.match(ci, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/, 'deploy keeps Cloudflare credentials');
assert.match(ci, /Verify the deployment is live/, 'deploy still verifies /version.json');
assert.match(ci, /Smoke-test multiplayer on the live site/, 'deploy still smoke-tests multiplayer');

// Release workflow: both publishing jobs are guarded to the public repo and never run on the private archive.
assert.equal((release.match(/^    if: >-$/gm) ?? []).length, 2, 'both release jobs have guards');
assert.equal((release.match(/github\.repository == 'WxboySuper\/decision-desk'/g) ?? []).length, 2, 'both guards name the public repository');
assert.equal((release.match(/github\.event\.repository\.private == false/g) ?? []).length, 2, 'both guards reject the private repository');
const guards = release.split(/^    if: >-$/m).slice(1).map((part) => part.split(/^    runs-on:/m)[0]);
for (const guard of guards) {
  assert.match(guard, /github\.repository == 'WxboySuper\/decision-desk'/, 'guard names the public repository');
  assert.match(guard, /github\.event\.repository\.private == false/, 'guard rejects the private repository');
}
assert.match(release, /workflow_run:[\s\S]*?workflows: \["CI and deploy"\]/, 'dev release follows CI');
assert.match(release, /github\.event\.workflow_run\.conclusion == 'success'/, 'dev release requires passing CI');
assert.match(release, /github\.event\.workflow_run\.event == 'push'/, 'dev release only follows main pushes');
assert.match(release, /github\.event\.workflow_run\.head_branch == 'main'/, 'dev release only follows main');
assert.match(release, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*version:/, 'stable release has a manual version input');
assert.match(release, /tags: \["v\*"\]/, 'stable release can be triggered by a v* tag');
assert.match(release, /--prerelease/, 'dev release is a pre-release');
assert.match(release, /--latest/, 'stable release is marked latest');
assert.match(release, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/, 'release signs updater artifacts');
assert.match(release, /Tauri did not produce the \.sig file/, 'release fails when updater signing is missing');
assert.match(release, /latest\.json/, 'release publishes updater metadata');
assert.match(release, /runs\?head_sha=.*status=success/, 'stable release reuses the commit CI build number');
assert.match(release, /Swatinem\/rust-cache@v2/, 'release caches Rust builds');
assert.match(release, /cache: npm/, 'release caches npm');

// The base Tauri config carries the updater public key (never the private one).
const tauri = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
assert.match(Buffer.from(tauri.plugins.updater.pubkey, 'base64').toString('utf8'), /^untrusted comment: minisign public key: /, 'updater has a real public key');
assert.ok(tauri.plugins.updater.endpoints[0].startsWith('https://github.com/'));

console.log('CI and release workflows: passed');
