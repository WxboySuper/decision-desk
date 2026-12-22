# Local lab telemetry

Telemetry schema version 1 records the desk-visible state of a game for offline
model review. It is a local lab tool and is never deployed.

## Export

The lab UI can attach a recorder to a game and export the report after the
count:

```ts
const telemetry = new TelemetryRecorder(game);
telemetry.attach();
// ...play...
const report = telemetry.finalize();
download(JSON.stringify(report));
telemetry.detach();
```

`attach()` observes game notifications. It does not advance or alter the game.
`noteUiEvent(name, data)` can record actions such as race selection, opening
analysis, or a speed change. `finalize()` adds the reveal once the count is
finished. Do not share exports as live game state.

## Schema

- `schema` is the schema version, currently `1`.
- `build` stores a local label and ISO timestamp.
- `setup` stores seed, generation version, assist, play mode, turn length,
  enabled modes, network name, and optional presidential candidate names.
- `snapshots` store sim time and only races that changed enough to record. A
  race qualifies on its first reading, a 1-point counted-share change, a 0.05
  confidence change, or count completion. Readings contain counted total,
  counted margin, leader, percent counted, and a model summary rounded to four
  decimals. The recorder allows one snapshot per sim minute and 4,000 total by
  default.
- `events` stores player calls, retractions, rival calls, alerts, turn ends, speed changes, UI actions, and status notices. Race mark and note actions use `kind: "ui"`:
  - `name: "mark"`, `data: { contestId, mark, on, pctIn, confidence, leader }`. `mark` is `long`, `almost`, `waiting`, `doubt`, or `close`; `on` records both activation and clearing. Confidence is the model's call confidence from 0 to 1, or `null`. Leader is the displayed candidate and party, or `null`.
  - `name: "note"`, `data: { contestId, noteId, text, pctIn, confidence, leader }` records a timestamped note.
  - `name: "note-delete"`, `data: { contestId, noteId }` records deletion. Notes remain in the export history so the analysis can show when they were added and deleted.
- `reveal` is added by `finalize()`. It contains final vote totals and winners,
  hidden environment parameters, player-call verdicts, and the score summary
  used by the Night report.

Hidden results and environment fields stay out of snapshots and events. The
recorder stores no user identity, browser information, or location. Files stay
with the local lab unless someone exports and shares them.

## Analysis

Run the TypeScript script with one or more exported JSON files:

```sh
npx tsx scripts/analyze-telemetry.ts telemetry.json
npx tsx scripts/analyze-telemetry.ts telemetry.json --out report.md --json combined.json --html charts.html
npx tsx scripts/make-telemetry-sample.ts
```

The report summarizes setup and reveals, confidence by counted share, crossing
and spike/drop races, player calls, leader changes and close finishes, and
calibration. Section 4 compares each player call with the model's first 0.5 and
0.9 confidence crossings. Section 7 adds a timestamped marks and notes timeline
for each race with UI actions. It also summarizes almost, long, waiting, doubt,
and close marks, plus active notes and their model confidence. Close mark details
include counted margin at marking, leader changes through the count, final margin,
and any later player call. Unknown mark kinds remain visible in the timeline and
are counted under other marks. Timeline times show
elapsed hours and minutes from 6 PM alongside the election-day clock. The clock
uses `reveal.scenario.env.year` when present, and 2028 otherwise. Candidate
leaders use party and last name when the report has names, or `cand N` when it
does not. If no marks or notes exist, section 7 says so. The optional JSON file includes
the source reports and structured section 7 analysis. The HTML contains the
Markdown report and inline SVG charts, with no external resources.
