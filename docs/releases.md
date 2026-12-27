# Releases and desktop updates

The public repository is `WxboySuper/decision-desk`. CI keeps the Cloudflare Worker name
`decision-desk-simulator` from `wrangler.jsonc`, so deploying from the public repository updates the live site
and keeps its Durable Object rooms and account storage. Only one repository may deploy to that Worker: disable
Actions (or archive) the old private repository at switchover.

Releases happen only in the public repository: the `Plan` job checks
`github.repository == 'WxboySuper/decision-desk'` and `github.event.repository.private == false`.
If the public repository uses a different owner or name, update that check in
`.github/workflows/ci.yml` and the repository constants in `src/ui/desktop-updater.ts` and
`desktop/src-tauri/tauri.conf.json` before the first release.

## Release channels

| Channel | Trigger | Version | GitHub release |
| --- | --- | --- | --- |
| Dev | A timer every 6 hours (`53 3,9,15,21` UTC) when `main` has moved since the last Dev release, or a manual run (released together with the website) | `<base>-dev.<ci run number>` | Pre-release, tag `dev-<version>` |
| Stable | Manual `workflow_dispatch` with a `version` input, or pushing a tag that starts with `v` | Full semver without a leading `v` | Full release, tag `v<version>` |

Both channels are built by the package stage of `.github/workflows/ci.yml` on `windows-latest` and published by the release stage. The build uses the web bundle with the
same `BUILD_NUMBER` and `BUILD_SHA` that CI used for the deployed web build, so the website and the
desktop app show the same build number. For a stable release the job reuses the build number of the
commit's Dev release; it fails when that commit has no Dev release. Versions are passed to
Tauri with `--config` at build time. No version file is bumped or committed.

Each release contains:

- `Decision-Desk_<version>_x64-setup.exe`: the NSIS installer.
- `Decision-Desk_<version>_x64-setup.exe.sig`: the updater signature.
- `latest.json`: the Tauri updater manifest (`version`, `notes`, `pub_date`, `platforms.windows-x86_64`).

The manifest points at the installer asset in the same GitHub release. Dev pre-releases are marked
`prerelease`; stable releases are marked latest.

Merging to `main` runs the checks only. To release without waiting for the timer (an urgent fix):
`gh workflow run ci.yml --ref main`. GitHub can start a scheduled run late.

## One-time setup before the first public release

Do not commit keys or generated release files.

1. Generate the updater signing key pair once (never system-wide, inside `desktop/` with the CLI from
   `npm ci --prefix desktop`):

   ```powershell
   npm --prefix desktop run tauri -- signer generate -w "$HOME\.tauri\decision-desk-updater.key"
   ```

   Give the key a password when prompted. Keep a backup of the private key: losing it means existing
   installs cannot verify future updates. Do not commit either key.

2. Put the public key into `desktop/src-tauri/tauri.conf.json` under `plugins.updater.pubkey`,
   This is already done for this repository; a fork must replace the key with its own, or its
   updater cannot verify or install a release.

3. Add these GitHub Actions repository secrets to the public repository:

   | Secret | Value |
   | --- | --- |
   | `TAURI_SIGNING_PRIVATE_KEY` | The private key contents from `decision-desk-updater.key` (or its path on the runner, but contents is simpler) |
   | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password chosen for that key |
   | `CLOUDFLARE_API_TOKEN` | Cloudflare API token from the **Edit Cloudflare Workers** template |
   | `CLOUDFLARE_ACCOUNT_ID` | Repository variable, not a secret: the Cloudflare account id |

   The signing secrets are only referenced by the public release jobs. Pull requests from forks never
   receive repository secrets, and the workflows use `pull_request`, never `pull_request_target`.

4. In the public repository, require the `CI summary` check from `.github/workflows/ci.yml` on the
   release branch. The CI workflow uses only GitHub-hosted runners (`ubuntu-latest`), runs the fast
   test suite in eight parallel shards and the engine calibration suite in five parallel shards when
   the simulation changes, caches npm and Rust builds, and deploys to Cloudflare only on `main` after
   the summary check passes.

## Desktop updater behavior

The desktop app uses `tauri-plugin-updater` and checks GitHub releases on startup and when the user
asks. The update panel is available from the desktop-only update button. It has an **Update channel**
setting:

- **Stable** (default): reads `https://github.com/WxboySuper/decision-desk/releases/latest/download/latest.json`,
  which is the latest full release.
- **Dev**: reads the GitHub releases API, picks the highest-semver non-draft pre-release that has a
  `latest.json` asset, and checks that release's manifest.

When a newer version is found the app shows a banner with **Download & install** and **Later**. It
never downloads or installs automatically. During a broadcast or on the on-air output window the
prompt is suppressed so an update cannot interrupt a show. Download and install is user-initiated;
Tauri verifies the signature from the configured public key, installs the NSIS update and restarts
the app. Offline checks fail silently: the app keeps working and shows no error.

The Stable and Dev selection is stored locally as `decision-desk:desktop-update-channel`; an unset or
invalid value falls back to Stable. Version comparison follows semver, including prerelease ordering.

## Change notes

Release notes are the `CHANGELOG.md` entries that the previous release on the same channel did not have. A rewritten entry counts as new. The same text is shown in the app's update prompt.

## Website download

The `windows-installer` release holds one file, `Decision-Desk-Setup.exe`, which the website links to. CI replaces it on each dev release until a stable release exists, then only on stable releases.

## Back-to-back merges

Each run on `main` starts its checks and installer build straight away. Only the release job waits, one release at a
time. If a newer build is already live when a run gets there, it releases nothing and the newer one covers it.
Rerunning an old run therefore does not roll back; revert the change and merge instead.

## All or nothing

The website and the desktop app are released by one job, after every check has passed and the installer is built
and signed. If any step fails, the job rolls the website back and removes the desktop release it created. The one
limit: Cloudflare cannot roll back across a new Durable Object migration, so a change that adds one needs care.
