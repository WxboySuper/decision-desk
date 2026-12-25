// Broadcast rail, rendered: which states show which parts. Three-way races fill three candidate segments, the vote meter
// has a part per shown candidate, "off" leaves only the ticker, the chamber meter is pinned on the ticker row, and a
// night with no poll left to close shows the races-called box.
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcastRail, type BroadcastRailProps } from '../src/ui/BroadcastRail';
import type { LowerThird } from '../src/ui/broadcaster-program';
import type { Shot } from '../src/ui/broadcaster-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const count = (html: string, needle: RegExp) => (html.match(needle) ?? []).length;

const general = (seed: string) => new Game(generateScenario({
  seed, network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', playMode: 'live', generationVersion: 5, houseGeographyVersion: 2,
  observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } },
}));

const game = general('RAIL-UI-1');
for (let i = 0; i < 4000 && game.t < 150; i++) game.stepNextBatch();

const base = (over: Partial<BroadcastRailProps>): BroadcastRailProps => ({
  game, lt: { kind: 'auto' }, shot: { kind: 'chamber', view: 'president' } as Shot, primarySeason: false,
  station: 'Harbor Eleven', headline: null, crawlAuto: false, crawlLines: [{ id: 'crawl-1', text: 'Crawl line' }], still: true, ...over,
});
const render = (over: Partial<BroadcastRailProps>) => renderToStaticMarkup(<BroadcastRail {...base(over)} />);

// A three-way race with votes counted: every candidate gets a segment and a meter part.
const threeWay = game.contests.find(c => c.cands.length === 3 && c.votes.some(v => v > 0));
ok(threeWay, 'the test night has a counted three-way race');
const three = render({ lt: { kind: 'race', contestId: threeWay!.id } as LowerThird, shot: { kind: 'race', contestId: threeWay!.id } });
ok(count(three, /class="rail-cand[ "]/g) === 3, `a three-way race shows three candidate segments (got ${count(three, /class="rail-cand[ "]/g)})`);
ok(count(three, /class="rail-vote-cand"/g) === 3, 'a three-way race draws three candidate parts on the vote meter');
ok(three.includes('class="rail-vote"'), 'the race has a vote meter in the main row');
ok(three.includes('aria-label="Lower third"'), 'the race renders the main row');
ok(three.includes('aria-label="Ticker"'), 'the race renders the ticker row');

// Bigger fields show the top three only.
const field = game.contests.find(c => c.cands.length > 3 && c.votes.some(v => v > 0));
if (field) {
  const big = render({ lt: { kind: 'race', contestId: field.id } as LowerThird, shot: { kind: 'race', contestId: field.id } });
  ok(count(big, /class="rail-cand[ "]/g) === 3, 'a bigger field shows three candidate segments');
}

// Lower third off: the ticker only, no main row and no pinned meter.
const off = render({ lt: { kind: 'off' } });
ok(!off.includes('aria-label="Lower third"'), 'with the lower third off there is no main row');
ok(!off.includes('rail-pinned'), 'with the lower third off the balance meter is not pinned');
ok(off.includes('aria-label="Ticker"'), 'with the lower third off the ticker still airs');

// A chamber balance: D and R seat blocks, and the chamber meter pinned on the ticker row.
const senate = render({ lt: { kind: 'balance', chamber: 'SEN' } as LowerThird });
ok(senate.includes('SENATE') && senate.includes('rail-pinned'), 'a Senate balance shows the Senate meter on the ticker row');
ok(count(senate, /class="rail-cand[ "]/g) === 2, 'a chamber balance shows its D and R seat segments');
ok(senate.includes('aria-label="SENATE: '), 'the pinned chamber meter is labelled for screen readers');

// No poll left to close: the races-called box replaces the countdown.
const late = general('RAIL-UI-2');
for (let i = 0; i < 40000 && late.contests.some(c => c.closeT > late.t); i++) late.stepNextBatch();
ok(!late.contests.some(c => c.closeT > late.t), 'the late night has no poll left to close');
const called = renderToStaticMarkup(<BroadcastRail {...base({ game: late, lt: { kind: 'auto' } })} />);
ok(called.includes('RACES CALLED'), 'with no closing left the box shows the races-called count');

// Primary season: delegates and the primary races share the rail.
const primaryGame = new Game(generateScenario({
  seed: 'RAIL-UI-PRIMARY', primary: { version: 3, party: 'D', candidates: ['Ana Bell', 'Cal Dunn', 'Eli Ford', 'Gia Hart'] },
  network: 'Decision Desk', assist: 'analyst', playMode: 'live', turnMinutes: 10,
} as never));
primaryGame.jumpTo(Math.min(...primaryGame.contests.map(c => c.closeT)) + 60);
const primary = renderToStaticMarkup(<BroadcastRail {...base({ game: primaryGame, primarySeason: true, lt: { kind: 'auto' } })} />);
ok(primary.includes('class="rail-race"'), 'a primary shows its race or delegate block in the main row');
ok(primary.includes('aria-label="Lower third"'), 'the primary rail renders the main row');


// Nothing is cut off: the longest state name shows whole in the race block, the office and the count sit on their own
// line below it, a surname and the closing-box state carry a fitted size, and the closing box stacks its state name.
const placeOf = (c: { kind: string; label: string; stateName: string }) => (c.kind === "HOU" || c.kind === "PRES_CD" ? c.label : c.stateName);
const longest = game.contests.reduce((a, c) => (placeOf(c).length > placeOf(a).length ? c : a));
const longRace = render({ lt: { kind: "race", contestId: longest.id } as LowerThird, shot: { kind: "race", contestId: longest.id } });
const title = /class="rail-race"><b[^>]*>([^<]*)<\/b>/.exec(longRace)?.[1];
ok(title === placeOf(longest).toUpperCase(), "the longest place name shows whole in the race block (got " + title + ")");
ok(/<small[^>]*>(PRESIDENT|SENATE|HOUSE|GOVERNOR)[^<]*% IN<\/small>/.test(three), "the office and the count sit on the line below the place");
ok(/class="rail-name" style="font-size:min\(/.test(three), "a candidate surname is sized to fit its segment");
ok(/<i style="font-size:min\(/.test(three), "the closing box state name is sized to fit its box");
ok(/<i style="font-size:min\(1\.5rem, calc\(\(100cqw - 0rem\) \* 0\.94 \/[0-9.]+\)\)">[A-Z ]+<\/i>/.test(three), 'the closing state name uses a size that fits the poll box');

console.log(`broadcast rail UI: ${checks} checks passed`);
