# Studio Command design brief

Studio Command is the visual language for the Decision Desk Simulator: a live election-night control room with
**vivid, high-contrast broadcast energy**. It should feel like a modern network decision desk at 11 PM — fast,
confident graphics, readable numbers, a dark gallery with glowing status color. It is **never** a muted newspaper
look: no flat newsprint grey, no soft broadsheet serif tones, no desaturated "official document" palette.

This document is the design and token reference for the Studio Command work. It is tracked by issue #201 and
implemented screen by screen:

- **#187 (this foundation):** design brief, one shared token stylesheet, locally bundled type, and the global base
  (body canvas, base fonts, tabular numbers).
- **#188-#191:** restyle the broadcaster control room, playing desk, observer views, and menus/setup/lobbies/dialogs.
- **#192+:** fictional network identity, the three-view switcher, desk terminal and later gameplay features.

## Identity and visual direction

- **Canvas:** near-black midnight navy `#070B14` with cool glass layers above it. The desk is a dark control room,
  not a white page.
- **Energy:** strong party color blocks, crisp rules, live telemetry cyan, subtle luminous edges and generous
  headline scale. Use glow/pulse only for live state (telemetry, on-air, count updates) and keep it restrained.
- **Glass-morphism panels:** control-room chrome, docks, popovers and toolbars use translucent cool-blue glass
  (`--sc-glass`, `--sc-glass-strong`, `--sc-glass-border`) over the canvas, with backdrop blur
  (`--sc-glass-blur`). Dense reading surfaces (tables, race detail, reports) sit on solid dark cards
  (`--sc-surface`, `--sc-surface-raised`) so text contrast stays predictable.
- **Cards:** dark solid cards with subtle borders (`--sc-line`, `--sc-line-strong`) and rounded corners
  (`--sc-radius-card` for panels, `--sc-radius-control` for controls).
- **Broadcast picture vs. desk chrome:** on-air graphics (the broadcast stage, projections, full-screen graphics)
  keep their own bright reference artwork and broadcast fonts. Studio Command's dark canvas belongs to the desk,
  monitors, menus and analysis surfaces around the picture.
- **Original identity:** this is an original, fictional product. Do not copy a real network's name, logo, lower-third
  geometry, slogan, music or trade dress. The original Decision Desk mark
  (`public/broadcast/decision-desk-mark.svg`) replaced the removed election mark and flag textures; all current
  broadcast artwork is original Studio Command work.
- **Network identity decision (#33):** keep Decision Desk and its existing mark as the product identity. There is no
  separate fixed fictional network brand. On-air station names remain player-chosen or seed-generated, and those
  names continue to appear in station-specific broadcast graphics. The Decision Desk mark identifies the product
  and desk, not a network that overrides the station name.
- **Color is never the only signal:** party and alert colors always pair with text, initials, labels, patterns or
  position so color-blind players get the same information.

## Token stylesheet

All shared tokens live in [`src/ui/studio-command.css`](../src/ui/studio-command.css) under `:root` with the `--sc-`
prefix. Do not redefine them per screen, and do not use raw hex values for new Studio Command surfaces. The contract
is checked by `tests/studio-command-tokens.test.ts`, which parses this stylesheet, verifies this table, and computes
the WCAG contrast ratios below.

### Surfaces and lines

| Token | Value | Use |
| --- | --- | --- |
| `--sc-canvas` | `#070B14` | App canvas and body background |
| `--sc-surface` | `#0F172A` | Dark card surface for tables, detail panels and dialogs |
| `--sc-surface-raised` | `#162033` | Elevated card, popover, table header, selected row base |
| `--sc-glass` | `rgba(148, 178, 230, 0.08)` | Translucent glass panel fill over the canvas |
| `--sc-glass-strong` | `rgba(148, 178, 230, 0.14)` | Hovered or selected glass panel fill |
| `--sc-glass-border` | `rgba(148, 178, 230, 0.22)` | Glass panel edge highlight |
| `--sc-line` | `#22304A` | Dividers and card borders |
| `--sc-line-strong` | `#33456A` | Selected, focused or emphasized borders |

### Text

| Token | Value | Use |
| --- | --- | --- |
| `--sc-text` | `#F4F7FC` | Primary text on canvas, glass and cards |
| `--sc-text-secondary` | `#AAB8CD` | Secondary text, labels and table metadata |
| `--sc-text-muted` | `#8FA1BA` | Tertiary text, helper copy and captions (still 4.5:1) |

### Brand, party and semantic fills

These are the vivid base colors. Use them for fills, bars, borders, glows, graphics and large display accents. On
dark surfaces, small text uses the lighter `-text` variants below instead.

| Token | Value | Use |
| --- | --- | --- |
| `--sc-blue` | `#2563EB` | Democratic fill, party bar, outline and large graphic accent |
| `--sc-red` | `#DC2626` | Republican fill, party bar, outline and large graphic accent |
| `--sc-violet` | `#8B5CF6` | Third-party fill (violet) |
| `--sc-gold` | `#F59E0B` | Third-party fill (gold) or highlight accent |
| `--sc-cyan` | `#06B6D4` | Live telemetry: pulses, live clocks, incoming-feed marks, charts |
| `--sc-good` | `#34D399` | Ready, confirmed, positive state |
| `--sc-warn` | `#FBBF24` | Warning, watch, pending state |
| `--sc-bad` | `#F87171` | Error, miscall, danger state |

### Text-safe variants

Base `#2563EB`, `#DC2626` and `#8B5CF6` are too dark for small text on the canvas or cards (see the ratios below). Use
these lighter variants for party or telemetry text, icons and thin strokes on dark surfaces:

| Token | Value | Use |
| --- | --- | --- |
| `--sc-blue-text` | `#60A5FA` | Democratic text, icons, links on dark surfaces |
| `--sc-red-text` | `#F87171` | Republican text, icons, alerts on dark surfaces |
| `--sc-violet-text` | `#A78BFA` | Violet third-party text and icons on dark surfaces |
| `--sc-gold-text` | `#FBBF24` | Gold third-party text and highlight text on dark surfaces |
| `--sc-cyan-text` | `#22D3EE` | Live telemetry text, numbers and icons on dark surfaces |

### Ink on bright fills

When a bright fill carries text or an icon, pair it with these ink tokens:

| Token | Value | Use |
| --- | --- | --- |
| `--sc-ink-on-blue` | `#FFFFFF` | Text/icons on `--sc-blue` fills |
| `--sc-ink-on-red` | `#FFFFFF` | Text/icons on `--sc-red` fills |
| `--sc-ink-on-violet` | `#070B14` | Text/icons on `--sc-violet` fills |
| `--sc-ink-on-gold` | `#070B14` | Text/icons on `--sc-gold` fills |
| `--sc-ink-on-cyan` | `#070B14` | Text/icons on `--sc-cyan` fills |

### Type

| Token | Value | Use |
| --- | --- | --- |
| `--sc-font-display` | `'Barlow Condensed', 'Arial Narrow', Arial, sans-serif` | Headlines: bold (700), uppercase, tight broadcast scale |
| `--sc-font-ui` | `'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` | UI text, labels, tables and body copy |
| `--sc-font-mono` | `'IBM Plex Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace` | Numbers, clocks, counts, codes and tabular data |

### Glass and shape

| Token | Value | Use |
| --- | --- | --- |
| `--sc-glass-blur` | `18px` | Backdrop blur radius for glass panels |
| `--sc-radius-card` | `16px` | Card and panel corner radius |
| `--sc-radius-control` | `10px` | Buttons, inputs, chips and controls |

## Contrast rules

1. **Normal text** (under 24px regular, or under 18.66px bold) must reach **4.5:1** against its effective background.
2. **Large text** (24px regular / 18.66px bold or larger) and **UI component boundaries, icons and focus rings** must
   reach at least **3:1**. Studio Command aims for 4.5:1 for text-size glyphs even when they are large, unless a
   bright decorative fill is strictly graphic.
3. **On canvas, card and raised surfaces**, every text token and every `-text` variant meets 4.5:1. Do not use the
   raw party fills `--sc-blue`, `--sc-red` or `--sc-violet` for small text on dark surfaces: their ratios are
   3.15-4.65:1 depending on surface and they fail on cards or raised panels.
4. **On bright fills**, use the paired ink token. Never place white text on gold or cyan (2.15:1 and 2.43:1), and do
   not use white small text on violet (4.23:1).
5. **Glass panels** are checked against their effective composite surface. At `--sc-glass` over `--sc-canvas`
   (composite `#121825`) and at `--sc-glass-strong` over the canvas (composite `#1B2231`), all text tokens and
   `-text` variants still meet 4.5:1. Keep glass over the canvas, not over bright broadcast artwork, for any text;
   dense body copy and tables belong on solid cards.
6. **Focus and state:** focus rings use `--sc-cyan-text` on dark surfaces; live state uses `--sc-cyan-text` (not raw
   `--sc-cyan` for small labels). Hover/selection may lift a card from `--sc-surface` to `--sc-surface-raised` or
   from `--sc-glass` to `--sc-glass-strong`.
7. **Motion:** telemetry pulses and live glows must respect `prefers-reduced-motion: reduce` (stop or reduce them).

### Verified contrast ratios

Computed by `tests/studio-command-tokens.test.ts` from the token values (WCAG 2.1 relative luminance):

| Pair | Canvas `#070B14` | Card `#0F172A` | Raised `#162033` |
| --- | --- | --- | --- |
| `--sc-text` `#F4F7FC` | 18.33:1 | 16.63:1 | 15.18:1 |
| `--sc-text-secondary` `#AAB8CD` | 9.79:1 | 8.88:1 | 8.11:1 |
| `--sc-text-muted` `#8FA1BA` | 7.47:1 | 6.78:1 | 6.19:1 |
| `--sc-blue-text` `#60A5FA` | 7.74:1 | 7.02:1 | 6.41:1 |
| `--sc-red-text` `#F87171` | 7.12:1 | 6.45:1 | 5.89:1 |
| `--sc-violet-text` `#A78BFA` | 7.23:1 | 6.56:1 | 5.99:1 |
| `--sc-gold-text` `#FBBF24` | 11.79:1 | 10.69:1 | 9.76:1 |
| `--sc-cyan-text` `#22D3EE` | 10.89:1 | 9.88:1 | 9.02:1 |
| `--sc-good` `#34D399` | 10.24:1 | 9.29:1 | 8.48:1 |
| `--sc-warn` `#FBBF24` | 11.79:1 | 10.69:1 | 9.76:1 |
| `--sc-bad` `#F87171` | 7.12:1 | 6.45:1 | 5.89:1 |
| Raw `--sc-blue` `#2563EB` (fills only) | 3.81:1 | 3.45:1 | 3.15:1 |
| Raw `--sc-red` `#DC2626` (fills only) | 4.08:1 | 3.70:1 | 3.37:1 |
| Raw `--sc-violet` `#8B5CF6` (fills only) | 4.65:1 | 4.22:1 | 3.85:1 |
| Raw `--sc-gold` `#F59E0B` (fills only) | 9.16:1 | 8.31:1 | 7.59:1 |
| Raw `--sc-cyan` `#06B6D4` (fills only) | 8.11:1 | 7.35:1 | 6.71:1 |

Ink on bright fills:

| Pair | Ratio |
| --- | --- |
| `--sc-ink-on-blue` on `--sc-blue` | 5.17:1 |
| `--sc-ink-on-red` on `--sc-red` | 4.83:1 |
| `--sc-ink-on-violet` on `--sc-violet` | 4.65:1 |
| `--sc-ink-on-gold` on `--sc-gold` | 9.16:1 |
| `--sc-ink-on-cyan` on `--sc-cyan` | 8.11:1 |

Glass composite surfaces: `--sc-glass` over canvas is `#121825`, where primary text is 16.53:1, secondary is 8.83:1,
muted is 6.74:1, blue text is 6.98:1, red text is 6.42:1 and violet text is 6.52:1. `--sc-glass-strong` over canvas
is `#1B2231`, where primary text is 14.82:1, secondary is 7.92:1, muted is 6.04:1, blue text is 6.26:1, red text is
5.75:1 and violet text is 5.85:1.

## Typography and offline font bundling

Studio Command uses three local font families. **No CDN or remote font request is used**; fonts are bundled so the
Tauri desktop shell and a flaky-network browser work offline.

What was already bundled before #187 (under `public/broadcast/`, all SIL Open Font License 1.1):

- **Anton Regular** (`public/broadcast/anton.ttf`, license `public/broadcast/anton-license.txt`) — existing broadcast
  and desk headlines (`ElectionReference`, `ElectionDesk`). Kept for the existing on-air graphics.
- **Barlow Condensed Bold** (`public/broadcast/broadcast-bold.ttf`, license
  `public/broadcast/broadcast-font-license.txt`) — already used by state-call results as `StateResultCondensed`.
  **Reused by Studio Command** as `Barlow Condensed` weight 700; no duplicate font file is downloaded.
- **Roboto Condensed Regular** (`public/broadcast/presidential-condensed.ttf`, license
  `public/broadcast/presidential-font-license.txt`) — existing presidential projection graphics
  (`PresidentialCondensed`). Not part of Studio Command.

Added for #187 as local npm font packages (Vite fingerprints and emits the files into the app bundle):

- **Inter** — `@fontsource/inter` 5.3.2, latin subsets at weights 400, 500, 600 and 700; license copied to
  `public/fonts/inter-license.txt` (SIL OFL 1.1). Used for all UI text and tables at `--sc-font-ui`.
- **IBM Plex Mono** — `@fontsource/ibm-plex-mono` 5.3.2, latin subsets at weights 400, 500, 600 and 700; license
  copied to `public/fonts/ibm-plex-mono-license.txt` (SIL OFL 1.1). Used for numbers, clocks and codes at
  `--sc-font-mono`.

Headlines use `--sc-font-display` (Barlow Condensed) in bold 700, uppercase, with tight leading; UI and table text
use `--sc-font-ui` (Inter); numbers use `--sc-font-mono` (IBM Plex Mono) with `font-variant-numeric: tabular-nums`
so digits never jitter as counts tick.

## Global base wired in #187

`src/ui/studio-command.css` is imported last in `src/main.tsx` and does only the foundation:

- Declares the `--sc-*` tokens above and the local `Barlow Condensed` `@font-face`.
- Applies the body canvas (`--sc-canvas`), primary text (`--sc-text`), Inter UI font and tabular numbers to the
  global `body` in both site themes.
- Sets the base heading font to Barlow Condensed bold uppercase and maps `code`, `kbd`, `samp`, `pre`, `time` and
  `.sc-number` to IBM Plex Mono with tabular figures.
- Keeps standalone loading fallbacks (`.geoload`) readable on the dark canvas.
- **Legacy colour guard:** the screens not yet restyled are still the light paper layout, so in the light theme
  `.studio-app` keeps the old dark ink `#171b20`. Without that guard, the new light body text token would land on its
  light paper panels. #191 dropped `.setup` from the guard once the start screen, setup and lobbies moved to Studio
  Command; the remaining screens drop it as each is restyled.

## Follow-ups for screen issues (#188-#191)

These are intentionally **not** changed in #187 and are tracked here so the screen issues pick them up:

- **Playing desk (`.studio-app` / `.desk-top`, `.view`, `.card`, `.tbl`, `.detail`, modals):** still the light
  paper desk. Keeps old ink via the light-theme guard so no existing text drops below 4.5:1; replace its light
  surfaces and per-component colors with the Studio Command tokens in #189.
- **Start screen, setup, menus, lobbies and dialogs (`.setup`, `.ds-*`, `.menu`, `.modalcard`):** still the light
  paper layout with their own light backgrounds and dark ink; restyle in #191.
- **Primary and cycle desks (`.primary-app`, and `.cycle-stage` outside the viewer):** still the old light desk
  palette; restyle with the desk screens in #189.
- **Broadcaster control room (`.bcr-app`):** already dark with its own `--bcr-*`/`--shell-*` palette and Arial
  typography; keep readable as-is now, then migrate its panels to Studio Command tokens and bundled fonts in #188.
- **On-air broadcast graphics (`.bc-stage`, projections, boards):** keep the existing bright reference artwork and
  fonts until the on-air graphics pass in #188; use the Studio Command tokens there only where the graphic design
  calls for them, checking contrast against each graphic's own background.
- **Existing `html[data-theme=dark]` shell:** the old site dark theme still toggles the legacy screens; the Studio
  Command dark canvas is the base in both themes now. Screen issues should retire the duplicate palette on restyled
  screens and keep the toggle working for any legacy surfaces that remain.

## Definition of done for screen issues

- Uses only `--sc-*` tokens from `src/ui/studio-command.css` for new surfaces, text, borders and spacing/radius where
  applicable; no hard-coded hex colors for Studio Command chrome, party colors or text.
- Every new text/background pair is checked with the contrast rules above; add pairs to
  `tests/studio-command-tokens.test.ts` or a screen test when introducing a new surface.
- Uses Barlow Condensed bold uppercase for headlines, Inter for UI/tables, IBM Plex Mono tabular numbers for counts
  and clocks.
- Keeps the desktop app offline: no remote fonts, no remote images or CDN dependencies.
- Original fictional identity only; no real network trade dress.

## Broadcaster restyle (#188)

The broadcaster control room and its on-air picture now use Studio Command while the playing desk and observer stay
unchanged. Every override is scoped to the broadcaster:

- `src/ui/bcr-studio-chrome.css` (`.bcr-app`): obsidian glass chrome, panels, monitors, inbox, poll closings, prep,
  graphics library, race sidebar, popovers/settings, finale notices and the recap dialog. The station color still
  drives the on-air tally, ticker tag, inbox desk chips and station-colored controls with computed readable ink.
- `src/ui/bcr-studio-maps.css` (`.bcr-frame`, `.bcr-cycle-frame`): shared broadcast field and header gradients, the
  original geometric broadcaster mark, national and state/race map boards, list boards, chamber balance, governor
  and presidential totals, primary results/delegates and map/county surfaces. The "Road to 270" banner is an
  original rising-route mark with lit stops (no star/flag ribbon) and the star-pattern backdrops are replaced by a
  token-built signal grid.
- `src/ui/bcr-studio-chyrons.css` (`.bcr-frame`): lower thirds and race rundown, ticker, banners, lead-in, batch and
  closing cards, transition stingers and event cards.
- `src/ui/bcr-studio-projections.css` (`.bcr-frame`): call graphics, state and House call banners, presidential
  state comparison, presidential/primary projections, too-close and poll-closing bulletins.
- `src/ui/bcr-studio-delegates.css` (`.bcr-frame`, `.bcr-cycle-frame`, `.bcr-app`): convention broadcast and cycle
  recap in the broadcaster room, plus the night-over finale.

Party colors on shared seating charts, maps and rosters are remapped to the vivid Studio Command fills only inside
the broadcaster scopes (via `data-party` / party classes). The font families and tabular numbers come from the shared
base. `tests/studio-command-tokens.test.ts` also checks that these sheets load after the token stylesheet, stay
scoped, use no raw hex colour declarations or legacy network pattern images, and it verifies the semantic-fill ink
pairs used by compact status chips.

## Original broadcast boards (#205)

Every on-air board is an original Studio Command layout shared by the broadcaster monitor/output, observer
broadcasts and the playing desk's broadcast view. The board styles live in `src/ui/studio-boards-base.css`,
`src/ui/studio-boards-primary.css`, `src/ui/studio-boards-calls.css` and `src/ui/studio-boards-projections.css`,
loaded after the broadcaster-scoped sheets.

- **Decision Desk mark:** `public/broadcast/decision-desk-mark.svg` — a rounded tile with a white stem, a blue-to-cyan
  bowl and a gold signal dot. It replaces the removed star/ribbon artwork everywhere, including setup, tutorial,
  primary and observer branding.
- **Signal field:** all boards sit on the token-built grid field (`--sb-field`) instead of star/flag textures.
- **Map board:** command header with the mark, Road to 270 route strip and target card; national board uses a side
  electoral-vote rail, selected-race board uses a map-left / result-card rail-right layout.
- **Projection boards:** state and House calls use a portrait-left, name-and-award-right winner card with a signal
  sweep intro and check stamp; presidential state results use two candidate cards above an expected-vote ledger;
  presidential and nomination projections use a left-aligned winner card, right portrait panel and original signal
  intro (no flag stripes, White House still or star field).
- **Bulletins:** too-close-to-call uses a gold status band above two candidate cards (no centre column); poll closing
  uses a glass countdown card and a state-card grid.
- **Chamber, governor, totals and delegates:** flat Studio Command seat tiles, token party fills, party totals cards
  and a delegate ledger layout; primary broadcasts use map-left / candidate-card rail-right.
- **Chyrons and boards:** lower thirds, ticker, banners, lead-ins, event cards and all broadcast boards use the same
  dark glass surfaces and token text contrast rules.

## Observer viewer (#32)

`src/ui/observer.css` uses only tokens. The viewer's bar, Explore, race panel, credits and primary calendar are dark in
both themes, like the producer; party fills and the station color stay. Chrome rules are scoped to
`.observer-app:not(.bcr-frame):not(.bcr-cycle-frame)` so the broadcaster's frames are not touched. The keyboard
shortcuts dialog is shared with other screens and still follows the site theme.

## Menus, setup, lobbies and dialogs (#191)

The start screen, setup, with-friends entry and lobbies, crew room entry screens, settings, tutorial screens and overlays,
and dialogs use Studio Command tokens, bundled fonts and the shared Decision Desk mark. The playing desk (#189) and
observer (#190) screens keep their own styling; every sheet is loaded last in `src/main.tsx` and scoped to its screens:

- `src/ui/sc-menus-common.css`: shared `.desk-mark` image styling, buttons, inputs, focus rings, headings and status
  colours for the restyled surfaces (`.setup`, `.modal`, `.tutorial`, `.sc-room-screen`, `.menu`, `.lm-panel`,
  `.du-root`).
- `src/ui/sc-setup.css`: `.setup` canvas, gradient spectrum banner, glass setup shell, tabs, cards, segmented controls,
  chips, shake-ups, fields, primary start action and footer.
- `src/ui/sc-lobby.css`: `.setuphead` brand header, room code, player list, preset cards, multiplayer boxes and
  selectors for the with-friends entry, lobbies and multiplayer room setup.
- `src/ui/sc-rooms.css`: `.sc-room-screen` canvas and crew room entry cards, invite links, job picker, room messages and
  stage loading overlay.
- `src/ui/sc-settings.css`: `.menu` popovers (desk controls, game and account menus), local music panel and toast, and
  the desktop update-channel panel, banner, channel picker and toggle.
- `src/ui/sc-tutorial.css`: tutorial canvas, header, progress, coach, workspace, map, evidence, call panel, results and
  score cards, plus text-safe party colours inside `.tutorial`.
- `src/ui/sc-dialogs.css`: `.modal` backdrop and dialog card, reports, how-to-play tabs and pages, shared turn report,
  contingent election tiles, primary help dialog and the practice coach overlay.

`src/ui/DeskMark.tsx` renders `public/broadcast/decision-desk-mark.svg` (the #205 mark) and is used for setup, tutorial,
lobby and crew room branding; the tutorial welcome watermark uses the same SVG. No star glyph or conic-gradient mark
remains in the restyled sheets.

Dark is the Studio Command default in both site themes; the theme toggle still switches `data-theme` and keeps legacy
surfaces working. Names of any length stay on one line with an ellipsis or wrap only at spaces, never mid-word: player
names in lobbies, account names, tutorial candidate and leader names, dialog finalist names, report lines and saved
game names have scoped nowrap/ellipsis rules with full names available as titles where they can clip.

`tests/studio-command-tokens.test.ts` also checks that the seven sheets load after the token stylesheet, stay rooted in
`:root[data-theme] body` and in scope, declare no raw hex colours or remote assets, use the Decision Desk mark, keep
name rules free of `overflow-wrap: anywhere` and `word-break`, and verifies every new `color-mix` surface and
bright-fill ink pair at 4.5:1 or better.
