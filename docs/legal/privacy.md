# Privacy Policy

**Decision Desk** (“Decision Desk,” “the Service,” “we,” or “I”) is a free election-night game operated by **Alex Miller**, an individual, as a personal project. The Service is offered at [https://decisiondesk.weatherboysuper.com](https://decisiondesk.weatherboysuper.com).

**Effective date:** December 21, 2026

This policy describes what information the Service handles and why. It is based on how the software works today. It is not legal advice.

## 1. A short summary

Decision Desk is a free election-night game with fictional candidates. Playing as a guest stores everything in your own browser, unless you join a multiplayer room. The Windows desktop app stores its local data on your computer and checks GitHub for updates.

If you choose to sign in with GitHub or, when that option is shown, Google, we store your account id, display name, avatar link, and the saves and portraits you sync, only so you can use them on your other devices. We do not ask for a password, and we do not store OAuth access tokens or your email address.

We do not use analytics or ads, we do not sell your data, we do not take payments, and you can delete your cloud data in one click.

## 2. Who operates the Service

Alex Miller operates Decision Desk as an individual. Questions about this policy, your data, or content on the Service: **alex@weatherboysuper.com**.

## 3. Information we handle

### Information that stays in your browser

In solo play, the game runs in your browser and game data is not sent to our servers. If you play without signing in, this stays on your device:

- Saved games, including autosaves. A save can include the scenario setup (seed, mode, network name, optional candidate names you typed, and similar settings) and a snapshot of the simulated night (returns, your calls, rival calls, scores, and related game state). You can export a save as a JSON file or import one.
- Candidate portrait images you upload. Portrait background removal runs in your browser; the image is not sent anywhere for that processing.
- Preferences such as theme, layout, update channel, and similar controls.
- Marks and notes you write on races, stored for that scenario seed. These notes are not part of a saved-game file and are not synced to an account.
- If you use multiplayer, a display name and a room-specific player id, so you can rejoin a room.

This data is stored in this browser (IndexedDB and localStorage). It never leaves the device unless you export a save file, sign in and sync, or join a multiplayer room. You can clear it by clearing this site’s data in your browser. Signing out or deleting cloud data does **not** erase these local copies.

### The desktop app

The Windows desktop app runs the game locally and keeps its saves, portraits, notes and preferences in the app's local storage on your computer. It does not send this local data anywhere unless you join a multiplayer or broadcast room. Current desktop builds do not include GitHub or Google sign-in or cloud sync; those features are available on the website. When you are online, the desktop app connects to the same Cloudflare Worker for multiplayer and broadcast rooms, and it checks for updates as described below.

### If you sign in

Sign-in is optional. It uses a third-party account you already have:

- **GitHub**, with the `read:user` scope (your public GitHub profile).
- **Google**, when that button is offered, with the `openid` and `profile` scopes (your Google account id, name, and profile photo). The app does not request the email scope.


From the provider we receive only a stable account id, a display name, and a profile photo URL. We do **not** read or store your email address, password, repositories, contacts, or any other provider data. We do **not** keep the provider’s access token after sign-in finishes. There is no password on our side. Sign-in uses OAuth with state and PKCE.

We put the account id, display name, profile photo URL, and provider name in a signed session cookie. Your storage account is keyed by the provider and that provider user id (for example, `github:123`). Signing in again reaches the same synced data.

### Cloud saves and portraits (signed-in players only)

If you sign in, you can sync saved games and portrait images to our servers so they are available on another device. That stored data can include:

- The save records described above, including any names or other text you entered in setup.
- Portrait images you chose to sync (stored as a small PNG, JPEG, or WebP).

Each account can hold up to 20 saves (including autosaves), 10 portraits, and about 12 MB in total, with a small per-day write limit. You start a sync yourself (for example, from the save dialog). The app may also upload a changed autosave no more than once every 15 minutes while you are signed in. It does not continuously stream your play.

The operator can disable all accounts at once (a kill switch). We do not share this synced data with third parties for their own use, sell it, or use it for advertising or profiling. We do not collect email, so there is no mailing list.

### Multiplayer rooms

Multiplayer does not require an account, and there is no chat. When you create or join a room, our servers temporarily store the room code, game options (including the seed and any names you set for the night), each player’s chosen display name and a generated player id, connection status, submitted calls, and related turn state, so the game can continue and players can rejoin.

Other people in that room can see your display name and your play in that room. Portrait images are stored on each device (and in your cloud account, if you sync them). They are not sent to other players. Rooms are automatically and permanently deleted after about 24 hours of inactivity. Room data is not used for anything else.

### Technical data from hosting and updates

The website and the multiplayer and broadcast parts of the desktop app run on **Cloudflare** (Workers, static assets, and Durable Objects). Like most websites, Cloudflare may process ordinary request metadata to deliver the site, such as IP address, user agent, URL, and date and time. We do not build profiles from that metadata. Cloudflare’s own privacy policy applies to that processing.

The desktop app checks for updates by contacting **GitHub** (`api.github.com` and `github.com`) to read release information and, only when you choose **Download & install**, to download the installer. GitHub may process ordinary request metadata such as IP address, user agent, URL, and date and time under GitHub’s privacy policy. We receive no analytics or telemetry from those checks. The app stores your chosen update channel locally.

The live site does not include analytics, advertising, tracking pixels, fingerprinting, or other third-party runtime scripts. Fonts, map data, and the portrait model are served from the site itself. A developer-only lab mode exists in the source and is not enabled on the live site.


### Cookies

The only cookies we set are strictly functional sign-in cookies:

- `dd_oauth` — a short-lived (10-minute) cookie used only during sign-in to protect the login (state and PKCE). It is HttpOnly, Secure, and SameSite=Lax.
- `dd_session` — a signed session cookie, valid for 30 days, also HttpOnly, Secure, and SameSite=Lax. It holds your provider, provider user id, display name, profile photo URL, and an expiry time.

There is no advertising cookie and no third-party marketing pixel. Because these cookies are only used to sign you in, the site does not show a cookie consent banner.

## 4. How we use information

We use the information above to:

- run the game, including guest play in your browser;
- sign you in and keep you signed in;
- sync and restore your saves and portraits when you ask us to;
- operate multiplayer rooms;
- keep storage within the published account limits and reduce abuse (for example, a per-account daily write limit);
- host, secure, and troubleshoot the Service.

We do not use your information to serve ads or to build marketing profiles, and we do not sell it.

## 5. When we share information

We share information only as needed to run the Service:

- **GitHub or Google**, when you choose that provider to sign in. Their terms and privacy policies apply to their part of that process.
- **Cloudflare**, as our host and infrastructure provider.
- **GitHub**, when the desktop app checks for updates or downloads an installer you asked for.
- **Other players in a multiplayer room you join**, who can see your display name and the play that room is designed to share. They do not receive your portrait images from the Service.
- If we are legally required to disclose information, or if it is necessary to protect the Service or someone’s safety.

The project’s source code is hosted on GitHub for development and deployment. That use does not receive your game data, saves, or portraits.

## 6. How long we keep information

- Session cookies last up to 30 days, or until you sign out or delete your cloud data.
- Synced saves and portraits stay until you delete the item, delete your cloud data, or the Service is shut down.
- Multiplayer rooms are removed after about 24 hours without activity.
- Browser storage stays until you clear it.
- Hosting logs follow Cloudflare’s retention practices, which we do not fully control.

## 7. Your choices

- You can play as a guest and never sign in.
- You can sign out at any time. That clears the session cookie. It does not delete cloud saves.
- You can also revoke the app in your GitHub or Google account settings.
- You can see your saves in the app and download any save as a JSON file. That is the only export. There is no “download everything” button for cloud data; you can sync cloud saves down to a device and download those files one at a time.
- You can delete an individual save on this device, or, when it is also in the cloud, delete it from both places. You can also delete individual synced portraits.
- You can use **Delete cloud data** in the save dialog. That immediately and permanently deletes the synced saves and portraits stored for your account and signs you out. It does **not** delete local saves, local portraits, local notes, or multiplayer rooms you have joined.
- You can clear this site’s cookies and site data in your browser to remove local copies.
- To ask a question, request help with deletion, report content, or ask what we have stored for your account, email **alex@weatherboysuper.com**.

## 8. Children

The Service is not directed to children under 13, and you must be at least 13 years old to use it. If you sign in, you must also meet GitHub’s or Google’s own age rules. We do not knowingly collect personal information from children under 13. If you believe a child has created an account, email us and we will delete the associated cloud data.

## 9. Changes

If this policy changes in a material way, we will update the effective date at the top of this page. Continued use of the Service after an update means you accept the revised policy.

## 10. Contact

Alex Miller  
Email: alex@weatherboysuper.com  
Site: https://decisiondesk.weatherboysuper.com
