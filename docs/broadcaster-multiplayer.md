# Broadcaster multiplayer

## As built

The room orders actions and keeps time; every browser rebuilds the broadcast itself.

- **The room** (`src/worker/broadcast-room.ts`, `room.ts`) authenticates crew and viewers, checks lanes, and runs
  the shared clock (`src/shared/broadcast-clock.ts`). The clock uses the scenario's poll closings and vote batches
  (`broadcast-scenario.ts`), so the Worker never runs the sim. It stamps every accepted program op with the room's sim
  minute and keeps the full ordered log (chunked in storage, 4,096 ops per night). Crew and viewers receive the log
  after every snapshot and each new op as a delta. The room has no program reducer.
- **Every browser** (`src/ui/BroadcastRoom.tsx`, `BroadcasterDesk` with a `DeskLink`) builds the same night from the
  room options and follows the room clock (750 ms playout delay). It applies each op when its night reaches the op's
  minute. Ops more than 6 s old are applied quietly: their effects, without animations. Human desk decisions
  (`Game.applyStationDecision`) apply in the clock loop at their exact minute, before later votes. A director, crew
  member or viewer action never changes the screen directly: it goes to the room and comes back.
- **Event cards** carry their payload in the op, because night events are sampled locally. **Clock-lane ops** are
  commands, so a stale base is accepted. A conflict in another lane is re-sent once with the room's bases.
- Viewers receive the same op log (without member ids), including human desk decisions. A viewer could read an
  unaired call from the network traffic. That is acceptable for a crew of friends.
- Live test: `npx wrangler dev --port 8799 --local` after `npm run build`, then
  `npx tsx scripts/broadcast-smoke.ts http://127.0.0.1:8799`.

The sections below are the original design. Where they differ from the list above, such as the server-side reducer and
seekable graphics, the list above is what shipped.

One crew runs a station for one general election night. An owner creates the room as director. Crew members can join mid-show and take a vacant job. The viewer link opens the same On air picture in a full-window 16:9 player, including on phones. Offer a full-screen button for browsers that require a gesture. Primaries and election cycles can use the same lanes once they have their own timeline and contest IDs.

## Who controls what

| Job | Writes | Screen |
| --- | --- | --- |
| Director | Program source, manual shots, shot transitions, taking Auto feed on or off, play/pause, speed, Skip ahead, hold rules, role assignments and Go on air. Can also use any vacant lane. | Director and Rail. On air, Up next, TAKE, full-screen Graphics library and the What's happening drawer. Rail race clicks cut directly. |
| Graphics operator | Active overlay and waiting queue, graphic transitions, Hold/Next/Take off, lower third, banners, crawl, airing and dismissing call and correction items. The aired calls set changes as part of these actions. | Graphics. Up next and TAKE for their own graphics, a small On air monitor, What's happening, and the Graphics library filtered to what they can air. A race cut becomes a suggestion for the director. |
| Producer | Auto feed playlist, item lengths and transitions, jump to an item, shared Pinned graphics, watched races, and story suggestions. When Auto feed is on air, playlist changes affect that source directly. | Prep and Auto feed. Show the loop monitor and time remaining in the slot. Go on air belongs to the director. |
| Anchor / voice | No broadcast writes. Voice uses the crew's own voice chat. | Anchor screen with the On air shot, current graphic and its script line, key numbers from aired results, and a live tally lit while program is live. One next-graphic summary can come from the committed queue. |
| Decision desk | In human desk mode, submit a station projection, retract a pending projection, or declare a race too close. | Real race list and `RaceDetail` with returns, model, outstanding vote and call controls. Show pending acknowledgement and whether each accepted decision has aired. |
| Viewer | No broadcast writes. | Program picture and a connection state when tuning in or reconnecting. |

The director's clock and manual picture are always theirs. Each job has one assignee. The director can assign or reclaim a job, and a crew member can claim an empty slot. The first valid claim wins. After a 15-second disconnect grace period the director gets the lane. The returning crew member can reclaim it if it is still vacant. The director can remove an absent crew member to free a seat. Keep the On air state and the queue through handoff. With no director connected, keep the last clock settings and allow the claimed lanes to work. Graphics can still resolve holds by airing or dismissing the matching item. The director owns Play through.

Keep Up next drafts, the What's happening read/unread state, inbox filters, and transition defaults local to the operator. A read is personal. An air or dismissal is a room decision. A producer suggestion carries a shot or story reference and a short note into the director's Up next. The director can accept it into their draft, dismiss it or leave it pending. In a vacant producer lane, the director can edit the same shared pins, watchlist and playlist directly. Use the shared watchlist for the board and House inbox filtering. Keep personal desk bookmarks separate from that list.

Graphics TAKE can cover the picture with a race projection, then reveal the current director shot. Split this from the solo queue's `logShot` side effect in `BroadcasterDesk.tsx`. A director cut updates the shot underneath an active graphic. When a TAKE adds overlays, it replaces the active overlay, appends the new batch and starts the oldest waiting item. Normal expiry advances the queue. Next skips the active overlay and starts the next item. Take off clears the active overlay and leaves waiting items parked until Next or an overlay TAKE. Lower-third, banner and crawl changes leave the active overlay alone. Picture and overlay transitions use separate layers. The topmost graphic covers any shot transition running underneath it.

The director can use any TAKE, including an explicit **Take graphics as director** action when the graphics lane is staffed. A combined TAKE commits the shot and graphics together. Normal ops check the specific lane revisions they read. Concurrent edits in different lanes both succeed. In the same lane, the first committed edit wins and the second sees the current state and keeps its draft. The explicit director TAKE may replace newer graphics settings and increments the graphics revision. A graphics request based on the older revision then fails. Feed references still have to be valid, and a correction must match the exact projection it corrects. Role changes increment the affected lane's revision, so a delayed action from a previous assignment fails even if the lane has since come back to them.

## State and messages

Use a `broadcast` option on the existing `Room` Durable Object. Reuse room creation, WebSocket reconnect, presence and the seed/settings handshake. Keep player turns, observer watch parties, broadcasts and cycle rooms mutually exclusive. The account contracts in `src/shared/sync.ts` and the `UserStore` in `src/worker/user-store.ts` stay outside the room session. Broadcasts work with guest credentials.

The room owns the clock anchors, roles, accepted desk actions, and committed broadcast state. The director client sends commands and renders the result like other crew clients. Every client builds the same live `Game` from frozen seed, generator and House geography versions, difficulty, chambers, station settings and desk mode. It derives vote returns, rival calls, board data and text locally. Time is in sim minutes, as in `Game.t` and `speedValue`. Keep the negative observer preroll. The current `WatchClock` constructor clamps to zero and needs a separate broadcaster clock.

The Worker uses a headless copy of the same game for contest and feed validation, event boundaries, and resolving smart slots. Advance it on room work and scheduled boundaries. Cache it per active room and rebuild from the seed and accepted desk log on cold start. A lookahead cursor can find the next vote or AI call boundary without advancing the committed validation cursor. Keep the serialized clock and deadlines in storage so a restart can apply overdue changes in order. Keep counts, model snapshots and React state off the wire.

Durable broadcast state holds the shot source and resolved shot, transition timestamps, active overlay with phase start and elapsed hold time, pending overlay descriptors, lower-third spec and loop epoch, active banners with expiry times, crawl spec and headline IDs, and aired projections keyed by contest and unique call ID. Also store the Auto feed playlist, slot ID and deadline, pins, watchlist, suggestions and feed dispositions. Start in Prep with a paused clock, the first enabled chamber in the monitor, and both the lower third and crawl off. Go on air starts the clock. Display text generated by a call uses its accepted event and air time. Free text comes from the bounded banner, crawl and suggestion fields.

Use `planTake` in `broadcaster-cue.ts` to assemble a request. Move the serializable specs from `broadcaster-types.ts` into the shared contract or re-export them there. The following sketch omits server-only presentation effects.

```ts
type Job = 'graphics' | 'producer' | 'anchor' | 'desk'
type Picture = { kind: 'manual'; shot: Shot } | { kind: 'auto' }
type Crawl = { kind: 'auto' | 'off' } | { kind: 'written'; lines: string[] }
type AirPatch = {
  lowerThird?: LowerThirdSpec
  banner?: BannerSpec | null
  crawl?: Crawl
  overlays?: { spec: OverlaySpec; transition: TransitionKind }[]
}
type BroadcastOp =
  | { kind: 'assign'; job: Job; memberId: string | null }
  | { kind: 'claim'; job: Job }
  | { kind: 'go-live' }
  | { kind: 'take'; picture?: Picture; transition?: TransitionKind; graphics?: AirPatch; directorTake?: true }
  | { kind: 'overlay'; action: 'hold' | 'resume' | 'next' | 'off'; activeId: string | null }
  | { kind: 'dismiss-feed'; ids: string[] }
  | { kind: 'playlist'; items: AutoFeedItem[] }
  | { kind: 'playlist-jump'; itemId: string }
  | { kind: 'pins'; items: ShelfItem[] }
  | { kind: 'watchlist'; contestIds: string[] }
  | { kind: 'suggest'; action: 'add'; suggestion: StorySuggestion }
  | { kind: 'suggest'; action: 'dismiss'; id: string }
  | { kind: 'play'; playing: boolean }
  | { kind: 'speed'; speedIdx: number }
  | { kind: 'hold-rules'; rules: HoldRules }
  | { kind: 'skip'; until: 'votes' | 'closing' | 'call'; afterSpeedIdx: number }
  | { kind: 'desk'; decision: StagedCall | { contestId: string; retractCallId: string } }
type BroadcastOpMsg = {
  type: 'broadcast-op'
  opId: string
  bases: Partial<Record<Lane, number>>
  op: BroadcastOp
}
```

`Lane` includes picture, graphics, producer, desk, clock and crew. Require revision bases for the editable lanes selected by the op. Server-derived effects, such as clearing a matching clock hold or changing the shot when the playlist is already on air, commit in the same transaction and update the affected revisions. Automatic phase changes don't invalidate a draft. Next, Hold and Take off check the active overlay ID to guard against an expiry race. The room checks identity from the socket, lane ownership, current phase, input bounds and live references. It then applies the entire op or returns an error with the relevant revisions. Use `broadcast-ack` with `opId` and the committed revision. The acknowledgement clears only the draft items actually sent. Issue bounded write epochs and key dedupe by member, epoch and op ID. Retries in that epoch return the original result. After eviction, reject work from the expired epoch and require resync and a fresh user action.

Serialize joins, ops, disconnects and alarms through the same room mutation path. Drain due room events before checking a new op. Persist state, log entries and dedupe results atomically before broadcasting. Advance one crew revision per committed change and an independent public revision for visible changes. A `broadcast-delta` carries the stream revision, server effective epoch ms, sim time, and committed field changes. Clock resync samples carry the stream revision and current server time without creating edits. A client applies revisions in order, drops duplicates and requests `broadcast-resync` on gaps. Tie-break same-ms records by revision. Reconnect uses a fresh `broadcast-snapshot` with frozen options, current revision, clock anchors and next cap, current fields and active timing. Crew also load accepted desk and feed disposition history through that snapshot's revision before applying buffered deltas. The viewer projection contains only the public fields and current aired projections, plus any call or correction data needed by an active graphic. Up next, pins, private desk decisions, member credentials and the waiting queue stay in crew state.

Crew clients rebuild the night, replay desk actions at their assigned sim minute and in room commit order, then consume past feed events without playing their old graphics. A viewer builds the same returns and attaches the public projection records to its on-air view. Render the same program component in `BroadcasterDesk` and the viewer route using `Fit`, `ShotContext`, `BroadcastBoards`, and the existing graphic renderers. Use `makeOnAir` as the starting point for a separate map of immutable aired call records with live verdict derivation. Its current contest-ID filter over `Game.calls` loses a retracted winner immediately and can expose a replacement before it airs. A correction explicitly clears the old aired record. Until then, the map keeps that projection and a fresh call waits for the correction before TAKE. Audit all program consumers, including `tally`, the ticker and smart slots, for reads that bypass the aired view.

Call TAKE marks the call generations aired and adds the requested graphics or headlines in one commit, using `airCalls` and `airCorrection` as behavior references. Derive the 270 graphic from the before/after aired tally in that commit. Reuse `broadcaster-feed.ts` for transitions such as withdrawn, aired and missed. Use `scanEvents` in `broadcast-graphics.ts` on canonical samples at whole sim minutes and after an aired-set change. The current 500 ms browser scans can produce different events and IDs at different speeds. The room retains the bounded event descriptors used by crew and resolves a taken event to its immutable payload for program.

The room advances Auto feed on its slot deadlines and uses `resolveSource` against the aired view at each boundary. Publish the resolved shot, slot and deadline so an empty smart slot or closely timed call is handled once. An empty smart slot keeps the last picture and advances after two seconds. A playlist edit preserves the active slot's shot and deadline. If it removes that slot, advance to the first remaining item when the deadline arrives. An empty playlist leaves the last shot on air and switches program to manual. An explicit playlist jump starts a new slot immediately. A director manual cut always leaves Auto feed. The producer's edits can still advance its off-air monitor.

## Clock and graphics timing

Follow `WatchGame` and `MpClient.watchTargetT()` for the clock-chasing shape. Estimate server time using a timestamped ping reply and the lowest recent round-trip samples, then anchor that estimate to a monotonic local clock. A small common playout delay, initially 750 ms, gives menu actions and alarms time to reach the crew and viewers before the effective timestamp is rendered. Apply queued deltas against that clock and clamp extrapolation at the advertised next boundary. On unexpected lateness, seek to the current phase and rebuild from a snapshot if the local game crossed a changed cap or a desk action's timestamp. A background tab catches up by time on focus. A reconnect starts from the snapshot's current program when its timestamp reaches playout, so neither old transitions nor sound cues restart.

The room extrapolates `t + elapsedSeconds * speedValue(speedIdx)` only while playing and before the earliest cap. `broadcaster-clock.ts` already defines the closing stop at `closeT - POLLS_COUNTDOWN_MINUTES`. Publish the next closing hold in advance. Major/all call holds stop on the next qualifying new station decision. In AI mode use the deterministic lookahead and in human mode install the hold in the desk commit. Tied reasons at one instant are kept until handled. TAKE or dismiss resolves the matching call hold and restores the previous play intent when the last reason clears. Director Play at a hold bypasses those reasons once. A director Pause always clears the intent to resume. Changing the hold preset takes effect at the current clock and future events. The watch-party votes, per-viewer holds and hold expiry in `watch-clock.ts` are for Observer.

A live closing TAKE can start only against the currently held `closeT`. Replace an active overlay as usual, then insert the live countdown ahead of the waiting queue. Start it at the graphic's room-stamped enter time after its transition. Schedule the clock advance to `closeT` at the shared countdown's zero timestamp and keep it there through the closing card. Resume the director's play intent when the card leaves. Preview and replay use the same graphic with no clock effect. Overlay Hold freezes its elapsed time, shifting the server deadlines on resume. Next or Take off before zero cancels the advance and leaves the closing hold in place. The director can then Play through it, or Graphics can TAKE it again. After zero, the clock never rewinds. The room resolves a live countdown once, including after a restart. Due actions run at their recorded deadlines even when an alarm callback arrives late.

Give `PollClosingGraphic` a seekable elapsed-time input and extend that model to projection, event cards, transitions, banner expiry, lower-third rotation and crawl phase. Share the existing duration constants and derive every phase from the room timeline. Use the render-only path of `ObserverClosing`; its current font-ready and `onDone` timers cannot drive room time. During the live countdown, the clock readout and graphics use the same zero deadline. Preload fonts and show fallback fonts when needed.

Skip ahead temporarily uses the solo fast speed and sets a cap at the next vote batch, closing, or station call. At the cap restore the chosen continue speed and keep playing if no hold applies. Skip to closing honors the pre-close hold when enabled and otherwise stops fast-forward at the closing itself. Any earlier mandatory hold ends the skip. In human desk mode, Skip to call stops on the next accepted winner projection or at the end of the night. A director pause or speed change cancels the skip. Ordinary graphics playback follows wall time during skips.

## Human desk

Choose AI or human desk in Prep and freeze that choice at Go on air. AI is the default. In human mode an empty or disconnected desk falls back to the director under the same role rules. An operator can change hands mid-night and inherit the decisions already made. Keeping the source fixed avoids reviving latent AI calls partway through the night.

Reuse the multiplayer pattern of submitting an intent and replaying accepted actions, plus the `StagedCall` contest/candidate shape. `MpGame` and `mp/replay.ts` apply calls at a turn boundary with `endTurn`. Here the room stamps actions at the current effective sim minute and distributes them immediately to crew. There are no lock-ins, turn reports or remote rival slots for crew. Extract the relevant call controls from `RaceDetail.tsx` and feed them a broadcaster desk adapter. The desk watches the shared clock and uses the unfiltered game to work a race. Submit by click/confirm, then show the accepted state when the room echoes it. A call is still off air until Graphics takes it.

Add a human-station branch to `Game` in `src/sim/engine.ts`. Preserve the observer log, preroll, vote and rival processing. Skip AI station scheduling, firing and `completeDeskCalls` in this branch, and let `isFinished` end the sim after votes and rival deadlines without requiring all races to be called. Reuse the call, too-close and retract validation in `Game.call`, `projectTooClose` and `retract` via an explicit broadcaster decision path. The current observer guard in `call` rejects player calls. Apply each accepted action after advancing through all sim boundaries at its timestamp and before later votes. Emit the existing `deskCall` and `deskRetraction` shapes and a distinct station too-close entry understood by `applyEvents`. Use room decision IDs for human call generations. Compute first-to-call and confidence from the sim at the accepted time. Run the same path on the Worker and crew clients. If the sim finishes, the crew can keep airing items and the desk can still call an eligible race at the final sim minute.

## Room boundaries and limits

- Bump `MP_PROTOCOL_VERSION` from 16 to 17 and gate broadcast in `canJoinRoom` at v17, both at join and for messages on hibernated sockets. Give `optionsForCreate` and `Room.normalizeOptions` one shared broadcaster option reader. Reject mixtures with Watch, primary or cycle options and make room kind immutable. Leave existing room message paths available to their current protocol versions.
- Extend `join` with a broadcaster access credential and the requested connection class. Issue the director credential to the create response before anyone joins. Use independent, high-entropy crew and viewer invite tokens with separate scopes. Put invite tokens in the URL fragment and send them in the WebSocket join frame. Trade a crew invite for a per-member resume credential, keep credential hashes in the room, and attach only the authenticated member ID, connection class and protocol to the socket. Rotate invites from the director UI and allow the director to revoke crew membership. Send viewer sockets only public messages. Permit ping and rate-limited resync on those sockets, and reject all role, clock, decision and broadcast writes.
- Keep a versioned broadcaster record under the existing room's storage. Store ordered desk and feed records separately from the hot state, for example in SQL tables on the current SQLite `Room`. Bound the dedupe table and retain decision history through room expiry. Reuse the 24-hour idle cleanup and hibernating sockets. Include lease expiry, clock boundaries and graphics deadlines in `scheduleAlarm`. Advance due changes before building snapshots. Presence, viewer pings and reconnects never affect the sim anchor.
- Start with five crew seats including the director and 50 concurrent viewer sockets. Keep the existing 64 KiB frame limit and cap broadcaster requests at 8 KiB. Bound requests to 10 writes/sec per crew socket with a 20-request burst and resync to one request/sec per socket. Cap the overlay queue at 16, batch projections at 20 calls, playlist and pins at 32 each, watchlist at 100, pending suggestions at 8, and custom crawl at 8 lines. Bound each free-text field to 160 chars, reject control characters and render as plain text. Check IDs, enums, unique item IDs, durations and timestamps on the server. Use a paged crew history snapshot for large logs and enforce a 4,096 accepted desk-action ceiling per night.
- A public viewer can inspect the seed and run the sim ahead in their own browser, as in Watch. Keep unofficial human decisions off the public socket. Check parity of the vote and rival streams with and without human actions, since the viewer runs the returns without that private log.

## Build order

Land the shared contract first. The clock, desk and rendering packages below can then use fixtures and run independently. Integrate after the current solo control-room UI work lands.

| Phase | Files and acceptance tests |
| --- | --- |
| 1. Contract and authorization | `src/shared/broadcast.ts`, `src/shared/protocol.ts`, `src/worker/index.ts`, `src/worker/room.ts`. Test room-kind normalization, old-client rejection only where required, credential scope, concurrent claims and deduped role changes. Use `watch-room.test.mjs` and `spectator-room.test.mjs` as fixtures. |
| 2. Clock and scheduler | New `src/worker/broadcast-clock.ts` and shared timing helpers. Adapt the caps in `broadcaster-clock.ts`. Test with a fake wall clock, including negative preroll, tied caps, speed changes, skip restore, interrupted and held countdowns, early/late alarms and storage round trips. Use `watch-clock.test.ts` and `broadcaster-clock.test.ts` as references. |
| 3. Station decisions and replay | `src/sim/engine.ts`, `src/sim/observer-types.ts`, new replay helper under `src/shared/`, and the desk adapter for `RaceDetail.tsx`. Verify AI baseline, human-only decisions, close-time validation, retraction/re-call, private desk versus public returns parity, and one live stream matching a fresh replay. Run `npm run test:engine`. |
| 4. Broadcast reducer and programs | New reducer in `src/shared/`, `broadcaster-feed.ts`, `broadcaster-onair.ts`, `broadcaster-autofeed.ts` and `broadcast-graphics.ts`. Test atomic mixed TAKE, ownership collisions, queued and late corrections, 270 crossing, smart slots across edits, and deterministic event sampling. Test renderer timing from a fixture in an extracted program frame using `BroadcasterParts.tsx`, `ObserverClosing.tsx` and `PollClosingGraphic.tsx`. |
| 5. Integration | Wire phases 2–4 into `room.ts`, `mp/client.ts`, `mp/Lobby.tsx`, `App.tsx` and `BroadcasterDesk.tsx`. Add the viewer and anchor routes. Test several crew clients and a viewer across a claim, a human call and its TAKE, a director cut during an overlay, a late join at countdown zero, and a reconnect with the clock held. Re-run the solo broadcaster, Watch, spectator, player and cycle suites. Run `npm run build` and `npm test`. |

Measure cold rebuild and lookahead cost on a House-heavy v5 seed at the fastest speed before wiring the room up to UI. Keep lookahead and event scans bounded per advance. If cold replay cannot recover within the playout budget, use periodic Worker-only checkpoints and keep the clock capped while rebuilding. Build a deterministic fixture for the worst seed measured. The second risk is graphics with CSS or audio that assume a fresh mount. Test joining during those animations and seek to the current phase before enabling the public route.

## Open decisions

- Is a director TAKE over a staffed graphics lane the intended emergency override? The proposal keeps the operator's assignment intact after that TAKE.
- Should the clock wait indefinitely at a hold if the director drops, or should a designated backup get clock control after the grace period? The proposal preserves the director's ownership.
