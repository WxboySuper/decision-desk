# Decision Desk interface standard

This is the target look and layout for every mode. It was set by the owner after the interface audit
(`ui-audit/REPORT.md` in the review folder). Work is split into seven PRs; this file says which screens adopt what, and
it is updated as each PR lands.

## Decisions

1. **Look.** The control room and setup card style: the `--sc-*` tokens in `src/ui/studio-command.css`. Dark navy
   canvas, 16px rounded panels, Barlow Condensed headings, pill tabs.
2. **Layout for every mode.** A top bar, pill tabs, a big map or graphic with a race list, call buttons in a bottom
   dock, and **one race panel** that opens on demand over the board.
3. **The race panel shows everything in every mode**: candidates, the desk model and pre-election model results,
   polls (including additional polls), county returns, trends, vote types, history, labels and notes, and calls. It
   has room for more sections later. A section hides only when it cannot apply to that race.
4. **Nothing on a screen today is removed.** On-air broadcast graphics do not change. No new game features.
5. **Light theme** comes last (PR 7). Components use `--sc-*` tokens only, so a light token set can be added without
   touching them.

## Order of work

| PR | Scope | Screens that adopt the shared pieces |
| --- | --- | --- |
| 1 | Shared pieces (`src/ui/kit/`), this document, and the race panel registry | Election desk race analysis drawer (the panel). Other screens unchanged. |
| 2 | Election desk | Top bar, pill tabs, call dock, race list |
| 3 | Primaries | Same pieces as the election desk |
| 4 | Control room and watch mode | Top bar, panels, race panel (watch mode uses the same panel) |
| 5 | Multiplayer | Lobbies, rooms, turn status, shared report |
| 6 | Setup, tutorial, summaries and saves | Setup cards, tutorial shell, night and turn reports, saves dialog |
| 7 | Light theme | A light `--sc-*` set and the screens that stayed dark |

## Shared pieces (`src/ui/kit/`)

Import from the file named. The one stylesheet is `src/ui/kit/kit.css`; it uses only `--sc-*` tokens.

| Piece | File | Props | Use for |
| --- | --- | --- | --- |
| App top bar | `components.tsx` `AppTopBar` | `label`, `start?`, `middle?`, `end?` (nodes) | Brand on the left, tabs or status in the middle, actions on the right |
| Panel | `components.tsx` `Panel` | `title?`, `actions?`, `children`, `className?` | Any card with a heading |
| Pill tabs | `components.tsx` `PillTabs` | `label`, `tabs: {id, label, count?}[]`, `value`, `onChange(id)` | Mode and view tabs. Each tab is a `role="tab"` button |
| Button | `components.tsx` `KitButton` | any button attribute, `variant?: 'default' \| 'primary' \| 'ghost' \| 'danger' \| 'call'` | All new buttons. `call` is the outlined call button |
| Call dock | `components.tsx` `CallDock` | `label`, `children` | The bottom strip with the call buttons |
| Race panel | `RacePanel.tsx` `RacePanel` | `ctx`, `resetKey` (race id), `sections`, `header?` | The one race panel. Render inside the drawer shell (`AnalysisDrawer`) |
| Section shell | `RacePanel.tsx` `CollapsibleSection` | `label`, `hint`, `children` | A collapsible block (`details.race-section`) |

Existing code is reused, not copied: `RaceDetail.tsx` (`CallPanel`, the section list), `LiveSidebar.tsx` (race list),
and `AnalysisDrawer.tsx` (the drawer shell with focus trap).

## The race panel and its section registry

`RACE_ANALYSIS_SECTIONS` in `src/ui/RaceDetail.tsx` is the list. Each entry is:

```ts
type RacePanelSection<Ctx> = {
  id: string;                          // unique; also the React key prefix
  title: string | ((ctx: Ctx) => string);
  hint?: string | ((ctx: Ctx) => string);
  applies: (ctx: Ctx) => boolean;      // false = not rendered at all
  collapsible?: boolean;               // default true: a <details> block. false renders the body directly
  render: (ctx: Ctx) => ReactNode;
};
```

`buildRaceCtx(game, c)` computes the values every section reads (the active call, the sorted returns, the leader,
the model, the state swing, the prior margin, the rivals). Add a value there if several sections need it.

### How to add a section

1. If the section needs a new value, add it to `buildRaceCtx` in `src/ui/RaceDetail.tsx`.
2. Write the body as a component that takes `{ ctx }` (see `TrendsSection`), or inline it in `render` if it is short.
3. Add an entry to `RACE_ANALYSIS_SECTIONS` at the position where it should appear. Write `applies` so it is false only
   when the section cannot apply (for example, `applies: ({ c }) => !!c.primary` for primary-only content).
4. Add a case to `tests/race-panel-sections.test.tsx` for the kinds where it shows and where it hides.
5. Add a changelog line under Unreleased if players will notice it.

Do not add a second panel for a mode. A mode that needs different content adds a section and an `applies` rule.

## Which sections show where (current)

| Section | Shows when | Collapsible |
| --- | --- | --- |
| Labels & notes | always | no |
| Candidates | always | no |
| Vote counted, votes reported and lead | always | no |
| Call this race | always (the call box hides itself in observer and spectator views) | no |
| Delegates & what's out | primary races | yes |
| Reporting areas or County returns | always | yes |
| Trends & desk analysis (or Vote trends for veteran play) | always (the model block needs a closed race) | yes |
| Vote types & latest drops | always | yes |
| Polls & background | always | yes |
| Other networks | not in observer view | yes |

## Adoption status

- PR 4: the control room (`BroadcasterDesk`, styles in `src/ui/control-room-standard.css`) and the observer watch desk
  (`ObserverShell` and `ObserverDesk`, styles in `src/ui/observer-standard.css`) follow the standard look in both
  themes. The control room gets the theme toggle in its top bar (it was hidden in the settings menu), blue transport
  buttons and pill view tabs. The observer's top bar and Explore view (tabs, live panel, race list, race detail) take
  the light set; the on-air picture, ticker, chyron, rundown and the live-board graphic keep the dark set in both themes.
  The election desk's House districts view bar (`house-graphic-views`, desk only) is pill tabs, and the primary
  Delegates board uses the full width. Shared rule: on-air elements never inherit a light token set. Checked: no text
  cut off at 1440x900, 1280x720 and 900x640 in the screens touched; contrast 4.5:1 (3:1 large) on every text run in
  both themes at 1440x900 and 1280x720.
- PR 3: the primary desk uses the same pieces. The shared top bar and pill tabs, the party switch and season status
  in the tab row, the toolbar (National map, Race list, Follow) as a kit tab bar, the board and race list in rounded
  panels, the call dock with its guidance and call buttons, the race panel, the delegate, calendar, news and Calls & score
  views, and the turn recap dialog use the same --sc-* look. The shared stylesheet is now `src/ui/desk-standard.css`
  (renamed from `election-desk.css`, same rules, `.desk-standard` scope), used by both desks. Primary-only
  rules live in `src/ui/primary-desk.css`, scoped to `.primary-desk`, and a test checks that scope. Both
  themes ship. Checked: the election desk is pixel-identical before and after at 1440x900, 1280x720 and 900x640 in both
  themes. On-air projections match the previous look. The primary race list shows as many races at 900x640 as before
  (3); race titles keep the truncation they had before.
- PR 2: the election desk uses the pieces above. The top bar, pill tabs (with Arrow, Home and End keys), the board's
  graphic and race list in rounded panels, the call dock, the race panel, the race desk views (Priorities, All races,
  the maps, House districts) and Calls & score use the `--sc-*` look in `src/ui/desk-standard.css`. The desk
  restyle is scoped to `.election-desk` and `.election-race-panel`. Both themes ship in this PR: the dark set is the
  root default, and the light set is applied to the desk's chrome containers under `html[data-theme="light"]`. The
  on-air stage keeps the dark set in both themes. Checked: the board's control list is identical before and after
  (96 visible controls at 1440x900), and the race desk and Calls & score screenshots were checked in both themes.
- Rule from PR 2 on: each PR that restyles a screen ships both themes (a dark set and a light set, same layout and
  shapes, readable contrast), and its screenshots cover both.
- PR 1: the pieces above exist. The race panel is used by the election desk drawer. Primary, observer and the tutorial
  also render `RaceDetail`, so they run through the same registry. Checked: rendered markup is byte-identical to the
  previous `RaceDetail` for House, Senate and President races. Not yet checked: the primary and tutorial views.
