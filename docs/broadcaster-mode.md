# Broadcaster mode (prototype)

A relaxed single-player mode: you are the producer running a station's election-night control room. The station's
AI decision desk makes every call; **nothing reaches the program feed until you air it**, and **nothing fires by
itself** except the two graphics you can set to run (the lower-third loop and the crawl). There is no score.

Open with `/?broadcaster=SEED` (`view=director|rail|graphics|autofeed|prep`, `station`, `color`, `chambers=psgh`,
`reckless=1`). Setup will offer it once the setup redesign lands.

## Code map
| File | What |
|---|---|
| `src/ui/BroadcasterDesk.tsx` | The control room: state, airing, views. |
| `src/ui/BroadcasterGraphicsLibrary.tsx` | The searchable Graphics library in Director and Auto feed. |
| `src/ui/BroadcasterParts.tsx` | Monitors (`Fit`, `ShotContext`), ticker, transitions, ultrawide hook, recap. |
| `src/ui/broadcaster-types.ts` | Feed, shots, transitions, auto feed types. |
| `src/ui/broadcast-graphics-types.ts` | Night events, boards and their data. Shared with the observer. |
| `src/ui/broadcaster-onair.ts` | The on-air view of the game: `calls` holds only aired calls. |
| `src/ui/broadcaster-feed.ts` | Desk events → feed items; airing state; holds; recap. |
| `src/ui/broadcaster-autofeed.ts` | The auto-feed loop and its smart slots. |
| `src/ui/broadcast-graphics.ts` | Event detection and board data selectors. |
| `src/ui/BroadcastBoards.tsx`, `broadcast-boards.css` | Full-frame boards (1600×900). |
| `src/ui/EventCards.tsx`, `event-cards.css` | Event card overlays. |
| `src/ui/broadcaster.css` | The control room's own look (always dark). |

## Views (one producer, a job per view)
The **essentials bar** has quick cuts, unread notifications and a **★ Pinned** row for frequently used graphics.
- **Prep** (pre-show, before the first polls close): flag races to watch, manage pinned graphics and build the auto feed.
  "Go on air" starts the night. You can come back to Prep any time.
- **Director**: cue a graphic from the Graphics library, then TAKE or CUT from Preview. You can also take the auto feed.
- **Rail**: one big live picture; clicking a race in the election-night sidebar cuts straight to it.
- **Graphics**: the notification inbox in full, and everything laid over the picture: call graphics, event cards,
  banners, the lower third, the crawl.
- **Auto feed**: add any full-screen graphic to the loop from the Graphics library, including chamber maps, boards,
  race results and smart slots. Each playlist item has a length and transition. The director puts the loop on air
  for quiet stretches. Any manual cut takes program back.

## Notifications
One inbox, newest first, read/unread, with channels to watch one stream at a time: **Desk** (calls,
retractions), **Events** (flip, chamber control, lead change, upset watch, split ticket, milestones), **Votes** (big
vote drops in key races), **Rivals** (rival calls, too-close notices), **Polls** (closings). Feeds only *inform*:
nothing airs until the producer chooses a graphic. Opening one marks it
read. Each shows the graphic options that fit it, for example a flip offers: pickup card, banner, crawl line, cut to
the race, lower third for the race, pin the race. Calls still need airing before the map shows them.

## Graphics catalogue
- **Shots**: chamber boards, any race, and the **boards**: As we stand, Pickups, Closest races now, Still counting,
  Coming up (next poll closing), Top of the hour, Races to watch (the prep watchlist), State roundup (every race in
  one state). Boards are shots: preview/TAKE/cut/auto feed them.
- **Overlays** (queued, enter with a transition): call projection, 270, batch card, poll-closing countdown,
  correction, and the **event cards**: pickup, chamber control, lead change, upset watch, split ticket, vote drop,
  milestone.
- **Banners**, **lower third** (pinned or loop), **crawl** (written or self-running).

**No automation is added in broadcaster mode.** More feeds bring information in; more graphics give the producer
choices. The producer fires everything.

## Observer broadcast
The automatic director uses the same graphics: event cards when events happen (in the observer, as a real
director would), boards rotating in quiet stretches between calls.

## Cue, then TAKE (nothing goes straight to air)
Every graphic is **cued** first; only **TAKE** puts it on air. This holds in every view, including Graphics.
- The **cue** holds at most one of each: a shot (chamber, race, board), a lower third, a banner, plus a list of
  overlays (call projection, batch card, correction, countdown, event card) and an optional crawl update.
- The **Preview monitor** shows the cue as it would air: the cued shot (or the program shot if none is cued) with the
  cued lower third and banner drawn live. Cued overlays are listed on a strip under the preview ("CUED: PROJECTION
  GA-SEN · PICKUP CARD") rather than animated, so nothing plays twice.
- **TAKE ALL** (Enter): the shot with the chosen transition, then the lower third, banner and crawl, then the
  overlays in order. **TAKE GFX** (Shift+Enter): everything except the shot. **CLEAR** empties the cue. Each cued
  item has its own × to remove it.
- Calls, countdowns and corrections cue the same way (the clock hold keeps the night still while you decide).
- The auto feed and the lower-third loop/self-running crawl are the only things that change program on their own,
  and only once you have put them on air.

## Director layout
- Program (big) and Preview with the cue strip, TAKE ALL / TAKE GFX / CLEAR and the transition picker; the auto
  feed monitor under the preview.
- The **Graphics library** has one search field and filters for Pinned, Full screen, Lower thirds, Banners,
  Poll closings and Races. The race list keeps its desk marks and saved filters. Selecting a graphic cues it.
  Event cards and desk calls are still in the inbox.
- On ultrawide screens the library sits under the inbox on the left. Program is in the centre, with Preview
  and Auto feed on the right.

## Graphics layout
Graphics also has the Preview monitor and TAKE bar (same cue). The inbox (notifications, channels, read/unread)
and compact tool panels sized to their content (no stretched empty panels; on ultrawide they stack and scroll).

## Pinned graphics

Use the star beside a graphic to pin or unpin it. Pinned graphics appear first in **All** and together under
**★ Pinned**. The essentials bar shows the first four graphics you can cue. In Prep, you can rename, reorder or
remove pins. Watching a race in Prep also keeps it on the watchlist board.

The Auto feed library shows the graphics that can run in the loop, including **Closest race**, **Latest call** and
**Just closed**, and **Random races**. Click a graphic to add it to the playlist, or use its star to keep it handy in Auto feed.

**Random races** cuts to a random closed race every few seconds for the period set on the item. A race is not shown again until the others have had a turn, and the same race never plays twice in a row. Set the period length and seconds per race in the loop list. It uses the item's transition, and the picks are seeded so crew browsers in one room show the same races.

**Random states**: a state roundup with no state picked is random, and it is the default in the library and Prep pickers. A manual cut or cue picks one eligible state before it goes out. On a primary night the states are those with a race that night; on election night, those with a closed poll. The loop item uses the same period and seconds-per-state controls as random races.

## Poll closings, any time
The Graphics library's **Poll closings** filter and the Graphics view list **every poll closing of the night**, past and
upcoming, each cueable:
- **Live countdown**: the closing the clock is holding for (the existing feed item). TAKE plays the countdown and the
  night reaches the closing as it hits :00 (today's behaviour, `ObserverClosing`).
- **Preview** (an upcoming closing, not yet held): plays the same poll-closing graphic as a "polls close at 8:00"
  preview **without moving the clock**.
- **Replay** (a closing that has passed): plays it again without moving the clock.
Implementation: `ObserverClosing` gets an optional `advanceClock` prop (default `true`, so the observer is unchanged);
previews and replays pass `false`. States come from `closingsAt(game, closeT)` for each distinct `closeT`.

## Graphics never take control away
While any graphic is on air (countdown, projection, 270, event card, batch card, board) the producer keeps full
control:
- Play/pause, speed, cueing and every view stay usable. Nothing is disabled because a graphic is up.
- An **ON AIR GFX** bar on the program monitor names what's up with **Hold** (freeze its timer; it stays until you
  act), **Next** (skip to the next queued overlay) and **Take off** (clear it with the cut transition).
- **TAKE** while an overlay is up takes it off first, then airs the cue; overlays already queued stay queued and
  are listed in the bar.
- Overlays still clear on their own timer unless held. The live countdown is the one exception that needs the clock:
  if you take it off early, the clock simply stays where it is (the closing happens when the night reaches it).
- Graphics no longer pause the night by themselves; only the hold rules (poll closings by default) do.

## Inbox volume
House races make up most events (a night can have 100+ House pickups). The inbox has per-office settings:
President, Senate, Governor: all; House: **watched races only** by default (flagged in Prep), with "all" and "off"
options. Upset watch and vote drops for House follow the same setting. Unread counts honour the settings, and the
Pickups board still lists every flip.

## Call graphic styles (more options, never fewer)
A desk call can be cued as any of:
- **Projection · cutscene**: the election-night desk's projection sequence played straight onto program (no alert
  card), full frame.
- **Projection · alert first**: the station alert card ("<STATION> PROJECTION · GA SENATE") then the projection.
- **Banner**, **crawl line**, **one card** (several House calls), **lower third** for the race, **cut to the race**.
Each is a separate option in the inbox and essentials; the default for President/Senate/governor is cutscene,
for House the banner. The entry transition is chosen per cue (default Cut for cutscenes, Stinger for alert first).
The program monitor has a **⛶ full-screen** button (Esc returns) so cutscenes can be watched big; the control bar
stays reachable by keyboard (Enter TAKE, Space play/pause, Backspace take off).

## Simplification rules (2026-11-27; these override earlier layout notes)
Keep the views (Prep, Director, Rail, Graphics, Auto feed); simplify what is inside each. Organise with dropdowns,
pop-ups and tabs, but **every tab must have a purpose** and no screen shows everything at once.
- **Words, everywhere:** *On air* (program), *Up next* (preview), *Ready* (the verb for cueing), *TAKE*,
  *What's happening* (the inbox), *Graphics* (the library), *★ Pinned*. Never: cue, shelf, source bin, essentials,
  boards (as a tab), rundown.
- **Top bar:** station, clock, Play/Pause, ⏩ Skip ahead (dropdown, including the speed to continue at), the view tabs,
  and one **⋯ menu** holding speed, hold rules, default transitions, ultrawide, theme, sound (music **off by
  default**; cue sounds on), recap and leave. No other loose selects in the bar.
- **Strip under the bar (every view):** ★ Pinned items (one click readies them) on the left; on the right a
  **What's happening · N new** button that opens the inbox as a pop-up drawer in views that don't show it.
- **Up next** (Director and Graphics): the monitor, the ready strip (each item ×), **Clear** and **TAKE ⏎**, and a
  small **⋯** with "Take graphics only" and "transition for this take" (the default comes from ⋯ settings). One way to
  air things.
- **What's happening:** each item shows **one main button** (the most likely action) and a **⋯** with every other
  option. Channel chips (All, Calls, Events, Votes, Rivals, Polls) are the only tabs there.
- **Graphics library:** its chips are its only tabs (★ Pinned, Full screen, Races, Lower thirds, Banners, Poll
  closings). It opens on the chip that fits the view.
- **The ON AIR GFX bar** only appears while a graphic is up.
Per view:
- **Prep:** Watched races · ★ Pinned graphics · Auto feed loop; Go on air.
- **Director:** On air (big), Up next + TAKE, Graphics library (opens on Full screen; includes "Auto feed" as a source).
  No inbox panel (drawer instead). No separate auto-feed monitor.
- **Rail:** On air (big) and the race list; clicking cuts live with the transition chosen in the list's header.
- **Graphics:** Up next + TAKE, What's happening (full panel), Graphics library (opens on Lower thirds), a small On air.
- **Auto feed:** the loop list, the auto feed monitor, the library in add-to-loop mode.

## Multiplayer crew (planned)
The room owner is the director. Other players can take jobs; each job airs **its own lane** directly. Anyone can
also watch: a **viewer link** shows the program feed full screen.
- **Director:** the picture (shots, boards, cuts), TAKE of anything, and every lane nobody has taken.
- **Graphics operator:** overlays: lower thirds, banners, crawl, event cards, call graphics (their own TAKE).
- **Producer:** the auto feed, ★ pinned graphics and watched races; flags stories into the director's Up next.
- **Anchor / voice:** an anchor screen: what's on air now, key numbers, a script line for each graphic, a live
  tally light; voice goes over the crew's own voice chat.
- **Decision desk (human):** makes the station's calls with the game's real desk instead of the AI desk; the
  broadcast airs their calls.

## The desk flags races to watch
The AI desk's own labels (desk-marks.ts) drive a **desk watchlist**: a race the desk newly marks *close race*,
*long haul*, *projected flip* or *looks off* (and hasn't called) is desk-flagged.
- A `deskFlag` night event lands in What's happening (Desk channel): "DESK FLAGS · GEORGIA SENATE — Close race",
  with the desk's reason as detail. Main action: ready the race; ⋯ adds lower third, pin, cut.
- **Races to watch** (board and the race lists' Watching filter) = the producer's flags (★/starred) + desk flags,
  each tagged *You* / *Desk*; the board shows the desk's current read ("Close race · 92% in") instead of the
  pre-election rating once votes are in. Desk flags clear when the race is called on air.
Multiplayer decisions (2026-11-27): the director may TAKE a graphic as a one-off override while a graphics
operator holds the job; if the director disconnects, a backup they named gets clock control.

## Seeds (like every other mode)
Every broadcast night comes from a seed (`/?broadcaster=SEED`), and the producer can see and choose it in the app:
- **⋯ menu:** "Scenario: <SEED>" with a copy button (copies the seed; a second button copies the full link with
  station, colour and chambers).
- **Prep → "Tonight's night":** seed field (uppercase, placeholder "Random night", the same help text as Setup
  including the SHAKEUP32 / SHAKEUP219 / SHAKEUP70 hints), station name and colour, the chambers to cover
  (President, Senate, Governors, House), and **Start this night**, which navigates to the matching
  `/?broadcaster=...` URL (random seed when blank; confirm first if the current night is under way).

## "Polls just closed" board (queued)
A ninth board, `justClosed` (label "Just closed"), the counterpart of Coming up, for right after a closing:
header "POLLS JUST CLOSED", kicker "<time> ET". For the most recent closing time ≤ now (or a chosen one): each
state that closed then with its EVs and a row per race there (President/Senate/governor; House summarised as
"N House races") showing the desk's status the way the existing poll-closing graphic does (PROJECTED <winner> if
called on air, otherwise TOO EARLY / TOO CLOSE / LEANS <party> from `gameRaceDeskStatus`), plus totals (EVs,
Senate seats, governors) and how many races were projected at poll close. Available everywhere boards are (library
Full screen, auto feed, preview/TAKE), as a "Just closed board" action on each poll-closing notification, and in the
observer's board rotation right after each closing (in place of Coming up for that beat).

## Keyboard shortcuts (queued)
Shortcuts never fire while typing in an input. **?** opens a cheat sheet overlay (also in ⋯). Defaults:
| Key | Action |
|---|---|
| Space | Play / pause |
| Enter | TAKE (air everything in Up next) |
| Shift+Enter | Take graphics only |
| Backspace | Take the on-air graphic off |
| H | Hold / release the on-air graphic's timer |
| Esc | Close a pop-up, otherwise Clear Up next |
| 1–9 | Ready ★ Pinned item 1–9 |
| F1–F5 | Views: Prep, Director, Rail, Graphics, Auto feed |
| A | Put the auto feed on air |
| N | Open What's happening |
| R | Ready the newest unread item's main action (marks it read) |
| C / S | At a held poll closing: run the countdown / skip it |
| F | Fast-forward to the next votes; Shift+F to the next poll closing; Esc stops |
| , / . | Slower / faster |
Pinned tiles and view tabs show their key as a small badge. Shortcuts are rebindable in ⋯ → Keyboard (stored per
browser), with "Reset to defaults".

## Up next shows the real graphic (queued; overrides "listed rather than animated")
The Up next monitor renders what you readied, so you can judge it before air:
- The readied shot (or program's shot) with the readied lower third and banner, as now.
- The **first readied overlay plays for real on the preview monitor only**: call projection (cutscene or alert-first),
  270, batch card, correction, poll-closing countdown/preview/replay, event card. It runs its animation once and
  then holds on its final frame. Preview rendering has **no side effects**: no sounds, no clock movement (closing
  graphics use `advanceClock={false}`), no airing, no feed changes, no auto-advance timers.
- **▶ Replay** on the Up next monitor plays it again; clicking another readied overlay in the ready strip previews
  that one instead (the strip shows which one is being previewed).
- Buttons that ready poll closings say plainly what TAKE will do: "Ready countdown (polls close at :00)", "Ready
  preview (clock doesn't move)", "Ready replay (clock doesn't move)".

### Desk flags: integration notes (for the follow-up)
- BroadcasterDesk passes `onCutRace={contestId => cut({ kind: 'race', contestId }, cutTx)}` to `BroadcasterInbox`
  (the inbox's secondary "Cut to race" airs directly) and passes `deskMarks` along with `deskWatch` to `boardData`
  so the watchlist board shows the same labels as the race lists.
- Desk flags must last until a call **airs**, not until the AI desk decides it internally: `updateDeskMarks`
  (src/ui/desk-marks.ts) gets an optional `isCalled(contestId)` (default: the desk's own call, as today); the control
  room passes "called on air" so flags on held calls stay up.

## No dead space (queued)
A panel never leaves an empty block beside it: when a grid cell has no content (or a view's bottom row only has the
Graphics library), the library spans the full width of that row; on ultrawide the same rule applies per column.
Applies to every view (e.g. Auto feed's bottom row, where the library sat in one corner with the rest empty).

## The desk runs Races to watch from the start (queued; extends "The desk flags races to watch")
The AI desk owns the watchlist all night so the producer never has to build it:
- **Pre-show:** at night start the desk flags the competitive races from the pre-election ratings (the same rating the
  race board shows: Toss-up and Lean for President by state, Senate and governor; House: Toss-ups only), tagged
  "Pre-election: Toss-up / Lean D / Lean R". One summary notification: "THE DESK IS WATCHING 14 RACES TONIGHT" with
  a Ready Races to watch action. Prep's Watched races lists them under "The desk is watching".
- **As votes come in:** desk marks (close race, long haul, projected flip, looks off) add races, each with its own
  DESK FLAGS notification; a pre-show race whose count turns clearly lopsided (leader ahead by 10+ points with 30%+
  counted and no watch mark) drops off quietly; races drop once called on air.
- **The producer can override:** ★ adds a race (tagged YOU); a ✕ on a desk-flagged race in Prep or the race list hides
  it from the watchlist for the night.
- The Races to watch board and the race lists' "Desk" filter always reflect this list.

## Auto feed default transition (queued)
The auto feed has its own default transition (initially Dissolve), set in the Auto feed view's header and in ⋯ →
Transitions, remembered per browser. New loop items use it; "Apply to all" sets every item in the loop to it; each
item can still override. It is used when the feed advances on air and when the director takes the auto feed.

## Feedback round (queued after the integration pass)
- **Drawer bug:** the What's happening drawer pins its content to the bottom under a tall empty area. The drawer is a
  column: header (title, close ×, House setting) at the top, channel chips, then the list filling the rest and
  scrolling. No empty block.
- **Director: Graphics and What's happening split on the left.** Director becomes: left column split top/bottom (or
  side by side on ultrawide) between **What's happening** (always visible, no drawer needed) and the **Graphics**
  library; On air big in the centre; Up next + TAKE on the right. Ultrawide: notifications | graphics | On air |
  Up next.
- **Updates in your face:** new items must be impossible to miss:
  - an **alert banner** slides in across the top of the control room for each new important item (calls for
    President/Senate/governor, poll closings, chamber control, flips, desk flags; House only if watched): coloured by
    kind, headline + its main **Ready** button + ✕, stacked up to 3, each auto-collapses after ~12 s into the unread
    count (Polls closing banners stay until handled);
  - the What's happening button/tab **pulses** and shows the unread count in a bright badge while anything is unread;
  - a short **notification chime** (cue sound, respects the sound mute; separate toggle in ⋯ → Sound);
  - the browser tab title shows "(3) " unread while the tab is in the background.
- **Up next is never empty:** with nothing readied it mirrors On air (label "Same as On air", slightly dimmed tally).
  As soon as anything is readied it locks to what you readied (graphics without a shot sit over a freeze of On air
  at that moment) and stays put until TAKE or Clear, whatever On air or the auto feed does meanwhile.
- **Graphics without touching the picture:** Up next shows two buttons side by side, **TAKE** and **TAKE GFX**
  (Shift+Enter). TAKE GFX airs only the readied lower third / banner / crawl / overlays; the readied shot stays in
  Up next. Any take that airs no shot (TAKE GFX, or TAKE with only graphics readied) never changes the program
  picture or its source: if the auto feed is on air it stays on air. Only taking a shot moves program off the auto feed.
- **Still counting = the races that matter, not states:** rows are races that are uncalled on air and still counting
  (votes in, not all counted), ranked by impact = importance (PRES by EV, SEN/GOV high, HOU low) × closeness
  (1 − margin/100) × share still to count. Top 6, each with % counted, votes remaining, leader and margin. The national
  % counted meter stays. Empty state "NOTHING LEFT THAT COULD CHANGE THE PICTURE".
- **Desk-called races in the race lists:** the lists read the on-air view, so a race the AI desk has already called
  (call waiting in What's happening) looked like "TOO EARLY TO CALL". In the control room's race lists, such a race
  shows **"DESK CALLED · NOT AIRED"** (yellow) with the projected winner and a **Ready** button (readies the projection,
  same as the inbox's main action), and the status filter gains **"Desk called, not aired"**. Use `game.deskCallFor(id)`
  vs `onAir.isAired(id)`; LiveSidebar/RaceBoard get it through an optional prop so the playing desk is unchanged.

## Standing rules (2026-11-27)
- **Every animation takes over the whole output:** while a projection, 270, alert card, batch card, poll-closing
  graphic or event card is up, the lower
  third, ticker and banners step aside and the graphic fills the frame (program and Up next).
- **Rival networks are hidden by default** in What's happening and the alert banners (toggle "Rival networks" in its
  header). The desk's own "TOO CLOSE TO CALL" news stays.
- **House events default to All.**
- **Desk status:** Too close to call = ≥ 50% counted, margin < 2 points, model < 75%; Too early only for < 5% counted
  or an unsure model under 30% counted; otherwise Close race / Leaning / Almost ready. The desk announces each new
  too-close race once ("DESK: TOO CLOSE TO CALL · …").
