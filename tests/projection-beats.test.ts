import { callGraphicTiming } from '../src/ui/call-graphic-timing';
import { emptyCue } from '../src/ui/broadcaster-cue';
import { PROJECTION_BEATS, projectionLandingShot, readyPreviousShot } from '../src/ui/projection-beats';
import type { Contest } from '../src/sim/types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const b = PROJECTION_BEATS;

// The beats run in this order, and the slam is the recording's slam at 1.97 seconds.
ok(b.slamMs === 1970, 'the winner reveal lands on the sound cue slam at 1.97 seconds');
const order = [b.riserMs, b.slamMs, b.factOneMs, b.factTwoMs, b.resultsMs, b.settledMs];
ok(order.every((ms, i) => i === 0 || ms > order[i - 1]), 'riser, slam, facts, results and settle run in order');

// Every office, including the presidential comparison, uses the same beats: results at 3.7 s, settled at 6.6 s.
for (const kind of ['SEN', 'HOU', 'PRES', 'PRES_CD', 'GOV'] as const) {
  const timing = callGraphicTiming({ kind } as Pick<Contest, 'kind' | 'primary'>);
  ok(timing.resultsMs === 3_700, `${kind}: the results picture arrives at the chord, 3.7 seconds`);
  ok(timing.autoAdvanceMs === 6_600, `${kind}: the projection settles and ends at 6.6 seconds`);
}

// The program does not go back to the picture it covered: the race the projection called stays on air.
const landing = projectionLandingShot('HOU-KY-3');
ok(landing !== null && landing.kind === 'race' && landing.contestId === 'HOU-KY-3', 'a projection leaves the race it called on air');

// Up next takes the covered picture only when it is empty; a readied item is never replaced.
const cue = readyPreviousShot(emptyCue(), { kind: 'chamber', view: 'president' });
ok(cue.shot?.kind === 'chamber', 'an empty Up next takes the picture the projection covered');
const readied = { ...emptyCue(), shot: { kind: 'chamber' as const, view: 'senate' as const } };
ok(readyPreviousShot(readied, { kind: 'chamber', view: 'president' }).shot?.kind === 'chamber' && readyPreviousShot(readied, { kind: 'chamber', view: 'president' }).shot?.view === 'senate', 'a readied Up next item is kept, not replaced');

console.log(`projection beats: ${checks} checks passed`);
