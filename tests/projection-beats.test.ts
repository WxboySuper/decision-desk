import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BlankCountyMap } from '../src/ui/StateCallProjection';
import { callGraphicTiming } from '../src/ui/call-graphic-timing';
import { emptyCue } from '../src/ui/broadcaster-cue';
import { PROJECTION_BEATS, projectionLandingShot, readyPreviousShot } from '../src/ui/projection-beats';
import type { Contest } from '../src/sim/types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const b = PROJECTION_BEATS;

// The beats run in this order, and the picture keeps a readable pace of its own.
ok(b.slamMs >= 2500 && b.factOneMs - b.slamMs >= 2000, 'the matchup and then the winner each stay long enough to read');
const order = [b.riserMs, b.slamMs, b.factOneMs, b.factTwoMs, b.resultsMs, b.settledMs];
ok(order.every((ms, i) => i === 0 || ms > order[i - 1]), 'riser, slam, facts, results and settle run in order');

// Every office, including the presidential comparison, uses the same beats: results at 9 s, settled at 14.5 s.
for (const kind of ['SEN', 'HOU', 'PRES', 'PRES_CD', 'GOV'] as const) {
  const timing = callGraphicTiming({ kind } as Pick<Contest, 'kind' | 'primary'>);
  ok(timing.resultsMs === 9_000, `${kind}: the results picture arrives at 9 seconds`);
  ok(timing.autoAdvanceMs === 14_500, `${kind}: the projection settles and ends at 14.5 seconds`);
}

// The program does not go back to the picture it covered: the race the projection called stays on air.
const landing = projectionLandingShot('HOU-KY-3');
ok(landing !== null && landing.kind === 'race' && landing.contestId === 'HOU-KY-3', 'a projection leaves the race it called on air');

// Up next takes the covered picture only when it is empty; a readied item is never replaced.
const cue = readyPreviousShot(emptyCue(), { kind: 'chamber', view: 'president' });
ok(cue.shot?.kind === 'chamber', 'an empty Up next takes the picture the projection covered');
const readied = { ...emptyCue(), shot: { kind: 'chamber' as const, view: 'senate' as const } };
const kept = readyPreviousShot(readied, { kind: 'chamber', view: 'president' }).shot;
ok(kept?.kind === 'chamber' && kept.view === 'senate', 'a readied Up next item is kept, not replaced');

// The build-up shows every county of the state, blank: no party colour before the reveal.
const shape = (id: string) => ({ id, name: id, d: `M0,0L1,1Z`, bbox: [0, 0, 10, 10] as [number, number, number, number] });
const intro = renderToStaticMarkup(createElement(BlankCountyMap, {
  geometry: { states: { OH: shape('39') }, counties: { OH: [shape('39001'), shape('39003'), shape('39005')] } }, state: 'OH',
}));
ok((intro.match(/<path/g) ?? []).length === 3, 'one blank shape per county');
ok(!/fill=|style=/.test(intro), 'no county carries its own colour');

console.log(`projection beats: ${checks} checks passed`);
