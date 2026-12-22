# Decision Desk desktop pilot (Tauri 2)

A native Windows shell around the locally bundled web app. It loads `desktop/dist` (built from the
same source as the website) so solo play works with no network. Multiplayer and shared broadcast
rooms call the live Cloudflare Worker.

## Build and run

From the repository root:

```powershell
npm ci
npm ci --prefix desktop
npm --prefix desktop run build
```

The build runs `npm run build` with `DESKTOP_BUILD=true`, which writes the bundle to
`desktop/dist`, then compiles the Rust shell. The executable is:

```
desktop\src-tauri\target\release\decision-desk.exe
```

The build produces an unsigned Windows installer (Tauri NSIS bundle):

```
desktop\src-tauri\target\release\bundle\nsis\Decision Desk_0.1.0_x64-setup.exe
```

Local builds do not sign updater artifacts and do not publish anything. The executable and unsigned
installer are uploaded as CI artifacts by `.github/workflows/desktop.yml`. Signed installers and
updater metadata are published only from the public repository by `.github/workflows/release.yml`;
see [docs/releases.md](../docs/releases.md) for channels, one-time signing setup and the updater.

## What works offline and online

- Offline: solo play, saves, maps, county results, fonts, audio and scenario generation. All of
  those assets are inside the bundle.
- Online: multiplayer rooms, watch parties, rival networks and crew broadcast rooms connect to
  `https://decision-desk-simulator.alex-miller-6464.workers.dev`. Invite links opened from the
  desktop app point at that public site so web players can join. The Worker allows requests from
  the Tauri origin for `/api/rooms` only; those CORS headers ship when the Worker change is merged
  and CI deploys `main`.
- Not yet available in the desktop shell: GitHub/Google sign-in and account sync. The web app's
  same-origin OAuth callback and cookie flow needs a desktop auth bridge, which is phase 2 work.

## Fullscreen and remembered window

Press **F11** or use the **Fullscreen** checkbox in **Desktop updates** to toggle native fullscreen.
The main window reopens with its last size, position and monitor; if that monitor is no longer
attached it opens centered on the primary monitor. The separate broadcast output window keeps its
own placement and is not restored with the main window.

## Room invite links

The NSIS installer registers the `decisiondesk://` protocol. A room invite opens the installed app
(or focuses the running app through the single-instance plugin) and joins that room. Invite links
stay normal web links so friends without the app can still join in a browser; the web invite page
adds a small **Open in app** option that opens in a separate tab and never navigates the web page
away. The app accepts only `decisiondesk://invite` links with valid room codes and invite tokens:

```
decisiondesk://invite?room=ABCDE
decisiondesk://invite?bcast=ABCDE&crew=<64-char token>
decisiondesk://invite?bcast=ABCDE&view=<64-char token>
```

It then builds a same-origin app route. Invite secrets are not logged.

## Broadcast output window

In the broadcaster control room, choose **Output window** (desktop only). It opens a second native
window titled "Decision Desk - Broadcast Output" showing only the current on-air picture, scaled
to fill the 16:9 frame. Use an OBS Window Capture source on that window. The window has no
controls; closing the main window stops the feed. Opening the output window during an active
graphic or poll-closing card resumes that animation on the control room's clock.

## Updates

The desktop shell uses the Tauri 2 updater plugin and checks GitHub releases for a newer build. The
**Desktop updates** button opens a panel with the channel setting: Stable (default, full releases) or
Dev (pre-release builds from main). **Check for updates** looks for a newer version; nothing installs
automatically. **Download & install** downloads, verifies the updater signature, installs and
restarts the app. Update prompts and the panel stay hidden in broadcast routes and the output window,
and offline checks fail silently.

`desktop/src-tauri/tauri.conf.json` carries the updater public key as
`TAURI_UPDATER_PUBLIC_KEY_PLACEHOLDER`. Replace it with the generated public key before publishing
releases; setup, release channels and secrets are in [docs/releases.md](../docs/releases.md).

## Development

Run `cargo check` inside `desktop/src-tauri` to check the Rust shell. To test room creation
against a local Worker, set `DESKTOP_API_ORIGIN=http://127.0.0.1:8787` before the desktop build.
The regular web CI does not need Rust. `.github/workflows/desktop.yml` builds this shell on Windows
when files under `desktop/` change, or when run manually, and uploads the executable and unsigned
installer as artifacts. Releases use the same build with `desktop/src-tauri/tauri.release.conf.json`
generated in CI; see [docs/releases.md](../docs/releases.md).
