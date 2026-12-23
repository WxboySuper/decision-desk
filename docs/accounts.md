# Optional accounts and sync

Accounts let a player use GitHub or Google sign-in to sync saved nights, including autosaves, and portrait images. Guests and local saves continue to work when accounts are unavailable. The Worker stores the provider and provider user ID in the signed session, plus the display name, avatar URL, save and portrait data submitted by the user. It does not store passwords or OAuth tokens. The Durable Object name combines the provider and provider user ID, so rotating `SESSION_SECRET` invalidates existing cookies without moving or orphaning stored data. Signing in again reaches the same account store.

## Setup

Create a GitHub OAuth App. Set its callback URL to `https://decision-desk-simulator.alex-miller-6464.workers.dev/api/auth/callback/github`. For local development, use `http://localhost:5173/api/auth/callback/github` as the callback URL in a separate development OAuth app. Google is also supported through the same provider interface. Create a Google OAuth client with `https://decision-desk-simulator.alex-miller-6464.workers.dev/api/auth/callback/google` as its redirect URI. The local callback for a separate dev client is `http://localhost:5173/api/auth/callback/google`.

Add Worker secrets with `wrangler secret put GITHUB_CLIENT_ID`, `wrangler secret put GITHUB_CLIENT_SECRET`, and `wrangler secret put SESSION_SECRET`. For Google, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` the same way. At least one provider must be configured. Use a long random value for `SESSION_SECRET`. These are runtime Worker secrets and are not needed to build or deploy. Set `SYNC_ENABLED=false` as a Worker variable to disable all account routes. When provider secrets are missing, `/api/auth/me` reports `available:false`, login routes return 404, and sync routes return 503.

## Routes

| Method and path | Purpose |
| --- | --- |
| `GET /api/auth/login/github` | Start GitHub OAuth using state and PKCE. |
| `GET /api/auth/callback/github` | Validate state, exchange the code and set a 30-day session cookie. |
| `GET /api/auth/login/google` | Start Google OAuth using state and PKCE. |
| `GET /api/auth/callback/google` | Validate state, exchange the code and set a 30-day session cookie. |
| `POST /api/auth/logout` | Clear the session cookie. |
| `GET /api/auth/me` | Return sign-in status, provider, display name and avatar. |
| `GET /api/sync/saves` | List save metadata only. Supports `since` and `If-None-Match`. |
| `GET /api/sync/saves/:id` | Fetch one full save record. |
| `PUT /api/sync/saves/:id` | Create or replace a full save record. Newer `savedAt` values win. An unchanged or older record returns 204. |
| `DELETE /api/sync/saves/:id` | Delete a save. |
| `GET /api/sync/portraits/:key` | Fetch one portrait data URL. |
| `GET /api/sync/portraits` | List portrait keys, sizes and update times only. Supports `If-None-Match`. |
| `PUT /api/sync/portraits/:key` | Save one PNG, JPEG or WebP data URL. |
| `DELETE /api/sync/portraits/:key` | Delete one portrait. |
| `DELETE /api/sync/account` | Delete all synced data and sign out. |

Changing sync requests require the session cookie, `X-DD-Sync: 1`, and a same-origin `Origin` header. Portraits are stored as one SQLite row each. Each save, including autosaves, uses one row containing its JSON record. Save list requests read metadata only; snapshots are returned only when the caller opens a save.

## Limits and free-tier budget

Each account can store up to 20 saves including autosaves, 10 portraits, and 12 MB total. A save is capped at 1.5 MB and a portrait at 300 KB. The Durable Object accepts at most 30 writes per account per UTC day, then returns HTTP 429 until the next day. A save count over 20 returns 409; per-record and total-size violations return 413.

## Paid plan budget

Cloudflare's current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) lists 10 million Worker requests per month, 30 million CPU milliseconds, and 1 GB-month of Worker storage in the Workers Paid plan. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) lists 1 million DO requests, 400,000 GB-s, 25 billion SQLite rows read, 50 million rows written, and 5 GB-month of SQLite storage. Incoming WebSocket messages count at 20:1 for DO request billing. Excess usage is billed; these limits are allowances, not hard stops.

Use sync only after an explicit user action, at sign-in, or after a debounced night change no more than once every few minutes. Do not poll, open sync WebSockets, or sync each turn or autosave. Fetch save snapshots only when a player opens a save. Use the metadata `ETag` and save `ETag`/`savedAt` checks to skip unchanged transfers. Auth routes use signed cookies and make no DO calls. Sync uses no alarms or held-open connections. Each user DO enforces its own 30-write-per-day limit. That per-account limit needs no shared budget DO, but it cannot by itself guarantee the account-wide 1 million DO request allowance if many users or multiplayer traffic spike. Monitor Cloudflare usage and use `SYNC_ENABLED=false` to stop all account traffic quickly.

Worked estimate for 200 monthly signed-in users: assume 30 sync cycles per user per month, each with one metadata list and one save upsert. That is 60 DO requests per user per month, 12,000 total, or 1.2% of the 1 million monthly DO request allowance. The same 12,000 sync calls plus three Worker auth requests per user (login, callback and `/me`) produce about 12,600 Worker requests, 0.126% of 10 million. OAuth provider requests happen outside this Worker.

For row-read planning, one metadata list can examine up to 20 save rows. A save upsert can examine at most the user's 20 save rows and 10 portrait rows for quota checks, plus a few indexed record/counter lookups. At this workload, use 450,000 SQLite rows read per month as a deliberately rounded, conservative estimate (0.0018% of 25 billion). A changed save writes one save row and updates one daily-counter row; allowing one daily counter cleanup per user-day gives about 18,000 rows written per month (0.036% of 50 million). Unchanged saves skip that write path.

DO duration depends on actual time each object remains active. For a planning example only, at 10 ms active time per DO request, 12,000 requests use 120 seconds × 128 MB = about 15 GB-s, or 0.0038% of 400,000 GB-s. Measure live usage because multiplayer rooms share the same allowance and real request duration varies. At 2 MB of synced data per user, 200 users store about 400 MB (8% of 5 GB-month). If every account filled its 12 MB quota, 200 accounts would use 2.4 GB (48%), before accounting for room storage.

These estimates describe sync use only. They do not include multiplayer rooms or other Workers on the account. Cloudflare bills overage rather than hard-stopping at an included allowance, so the estimates and per-user write limit reduce risk but do not guarantee the total bill stays at $5. Keep the kill switch available and check account usage before enabling sync broadly.

The `SYNC_ENABLED=false` Worker variable is a kill switch. It makes all `/api/auth/*` and `/api/sync/*` routes return 503 before any Durable Object call.

## Desktop app sign-in

The Windows app uses the same accounts and the same provider callbacks, so the provider dashboards need no
desktop-specific settings. Sign-in follows RFC 8252: it runs in the system browser, never in the app window.

1. The app makes a random verifier and state, and opens `/api/auth/login/{provider}?app_challenge=&app_state=`.
2. The normal provider sign-in runs. The callback returns a page that opens `decisiondesk://auth?code=&state=`
   instead of setting a browser session. The code is signed and expires after two minutes.
3. The app checks the state and posts the code and verifier to `POST /api/auth/desktop/token`, which returns a
   30-day session token. Without the verifier the code is useless.
4. The app sends `Authorization: Bearer <token>`. CORS allows only the Tauri origins, and writes still need
   `X-DD-Sync: 1`. Signing out deletes the token from the app.
