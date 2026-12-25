import { setViewPreference } from '../src/ui/view-preferences';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ComponentProps, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Broadcast } from '../src/ui/Broadcast';
import { HouseGraphic } from '../src/ui/HouseGraphic';
import { PresidentialProjection } from '../src/ui/PresidentialProjection';
import { preloadGeo } from '../src/ui/GeoMap';
import { Ctx, type View } from '../src/ui/store';

let checks = 0;
function ok(value: unknown, message: string): asserts value {
  checks++;
  if (!value) throw new Error(message);
}
const noop = () => {};
const css = readFileSync(fileURLToPath(new URL('../src/ui/studio-boards-base.css', import.meta.url)), 'utf8');

// Barlow Condensed Bold uppercase advances from public/broadcast/broadcast-bold.ttf (em units).
const NAME_WIDTHS: Record<string, number> = {
  A: .482, B: .47, C: .464, D: .476, E: .438, F: .421, G: .467, H: .48, I: .23, J: .452, K: .491, L: .426, M: .548,
  N: .514, O: .473, P: .465, Q: .461, R: .471, S: .444, T: .468, U: .479, V: .488, W: .689, X: .475, Y: .474, Z: .412,
  '-': .331, '.': .223, "'": .17, ' ': .2,
};
function nameEm(name: string) {
  return [...name.toUpperCase()].reduce((sum, char) => sum + (NAME_WIDTHS[char] ?? .56), 0);
}
function nameSize(card: string) {
  const value = /--mr-name-size:\s*([\d.]+)cqw/.exec(card)?.[1];
  ok(value !== undefined, 'candidate card carries its fitted name size');
  return Number(value);
}
const candidateCards = (html: string) => [...html.matchAll(/<article\b[^>]*class="[^"]*\bmr-candidate\b[^"]*"[^>]*>[\s\S]*?<\/article>/g)].map(match => match[0]);

const scenario = generateScenario({
  seed: 'ORIGINAL-BOARDS-FIX', network: 'Decision Desk', assist: 'rookie', playMode: 'live',
  modes: { pres: true, sen: true, hou: true, gov: true },
  presidentialCandidates: { D: 'Tamara Simmons', R: 'Christopher Christopherson-Villanueva' },
});
const game = new Game(scenario);
game.jumpTo(210);
function render(node: ReactNode, selected: string | null = null, view: View = 'broadcast') {
  return renderToStaticMarkup(<Ctx.Provider value={{ game, selected, select: noop, view, setView: noop, openReport: noop, openSaves: noop, mp: null }}>{node}</Ctx.Provider>);
}
function board(selected: string | null = null, props: Omit<ComponentProps<typeof Broadcast>, 'game'> = {}, view: View = 'broadcast') {
  return render(<Broadcast game={game} {...props}/>, selected, view);
}

await preloadGeo();

// 1. Candidate surnames fit the national and race rails without wrapping mid-word.
const national = board();
const nationalCards = candidateCards(national);
const simmonsCard = nationalCards.find(card => card.includes('Simmons')) ?? '';
const longNationalCard = nationalCards.find(card => card.includes('Christopherson-Villanueva')) ?? '';
ok(simmonsCard && longNationalCard, 'national rail renders both the ordinary and long surnames');
ok(nameSize(simmonsCard) * nameEm('Simmons') <= 8.4, 'Simmons fits the national rail name column');
ok(nameSize(longNationalCard) * nameEm('Christopherson-Villanueva') <= 8.4, 'Christopherson-Villanueva fits the national rail name column');
const race = board(game.contests.find(contest => contest.kind === 'PRES')!.id);
const longRaceCard = candidateCards(race).find(card => card.includes('Christopherson-Villanueva')) ?? '';
ok(longRaceCard, 'selected race rail renders the long surname');
ok(nameSize(longRaceCard) * nameEm('Christopherson-Villanueva') <= 20.5, 'Christopherson-Villanueva fits the selected race name column');
const nationalRule = /#root \.mr-national \.mr-person > strong\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
const raceRule = /#root \.mr-race \.mr-person > strong\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
for (const [label, rule] of [['national', nationalRule], ['race', raceRule]] as const) {
  ok(/white-space:\s*nowrap/.test(rule), `${label} candidate surname never wraps mid-word`);
  ok(!/overflow-wrap:\s*anywhere/.test(rule), `${label} candidate surname does not break inside a word`);
}

// 2. The Road to 270 strip fits the command header without a clipped glyph or year.
const road = national.match(/<svg[^>]*class="mr-road-brand"[\s\S]*?<\/svg>/)?.[0] ?? '';
ok(road.includes('>ROAD<') && road.includes('>TO<') && road.includes('>270<'), 'Road to 270 strip keeps the route and target');
ok(!road.includes('mr-road-trail') && !road.includes('mr-road-year'), 'Road to 270 strip drops the crowded glyph and year');
const roadRule = /#root \.mr-national \.mr-road-brand\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
const roadHeight = Number(/height:\s*([\d.]+)cqw/.exec(roadRule)?.[1] ?? NaN);
ok(Number.isFinite(roadHeight) && roadHeight <= 6.2, 'Road to 270 strip height fits inside the 11.5% header');

// 3. The majority plate overlaps no seat in either chamber.
function polygonsOverlap(a: [number, number][], b: [number, number][]) {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const [x1, y1] = polygon[i];
      const [x2, y2] = polygon[(i + 1) % polygon.length];
      const nx = -(y2 - y1);
      const ny = x2 - x1;
      const project = (points: [number, number][]) => points.map(([x, y]) => x * nx + y * ny);
      const pa = project(a);
      const pb = project(b);
      if (Math.max(...pa) <= Math.min(...pb) + 0.01 || Math.max(...pb) <= Math.min(...pa) + 0.01) return false;
    }
  }
  return true;
}
for (const [kind, view, width, height] of [['senate', 'senate', 29, 21], ['house', 'house', 13, 10]] as const) {
  setViewPreference(view === 'senate' ? 'senateBroadcast' : 'houseBroadcast', 'chamber');
  const markup = view === 'house' ? render(<HouseGraphic game={game} clean initialNationalStyle="semicircle"/>) : board(null, { clean: true }, view);
  const plate = /class="chamber-center-plate"[^>]*>[\s\S]*?<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/.exec(markup);
  ok(plate, `${kind}: chamber center plate renders`);
  const px = Number(plate[1]), py = Number(plate[2]), pw = Number(plate[3]), ph = Number(plate[4]);
  const platePoly: [number, number][] = [[px, py], [px + pw, py], [px + pw, py + ph], [px, py + ph]];
  const seats = [...markup.matchAll(/<g\b[^>]*class="chamber-seat[^"]*"[^>]*>/g)].map(match => match[0]);
  ok(seats.length === (view === 'senate' ? 100 : 435), `${kind}: all seats render`);
  let overlaps = 0;
  for (const seat of seats) {
    const transform = /translate\(([\d.-]+) ([\d.-]+)\) rotate\(([\d.-]+)\)/.exec(seat);
    ok(transform, `${kind}: seat has a positioned transform`);
    const tx = Number(transform[1]), ty = Number(transform[2]), angle = Number(transform[3]) * Math.PI / 180;
    const corners: [number, number][] = [[-width / 2, -height / 2], [width / 2, -height / 2], [width / 2, height / 2], [-width / 2, height / 2]]
      .map(([x, y]) => [tx + x * Math.cos(angle) - y * Math.sin(angle), ty + x * Math.sin(angle) + y * Math.cos(angle)]);
    if (polygonsOverlap(platePoly, corners)) overlaps++;
  }
  ok(overlaps === 0, `${kind}: majority plate overlaps no seat (found ${overlaps})`);
}

// 4. The presidential projection names the decisive state instead of showing its abbreviation.
const nationalCandidate = game.contests.find(contest => contest.kind === 'PRES')!.cands.find(candidate => candidate.last === 'Simmons')!;
const projection = (contestId: string) => renderToStaticMarkup(<Ctx.Provider value={{ game, selected: null, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop, mp: null }}>
  <PresidentialProjection game={game} network="Decision Desk" announcement={{ candidate: nationalCandidate, candidateKey: `${nationalCandidate.party}:${nationalCandidate.name}`, electoralVotes: 286, decisiveContestId: contestId }} onContinue={noop}/>
</Ctx.Provider>);
const indiana = game.contests.find(contest => contest.kind === 'PRES' && contest.state === 'IN')!;
ok(indiana.label === 'IN', 'fixture decisive state uses the IN abbreviation as its source label');
const stateProjection = projection(indiana.id);
ok(stateProjection.includes('Indiana called'), 'projection wording names Indiana, not the IN abbreviation');
ok(!stateProjection.includes('IN called'), 'projection does not read as “in called”');
const district = game.contests.find(contest => contest.kind === 'PRES_CD')!;
const districtProjection = projection(district.id);
const districtNumber = district.label.split('-').at(-1);
ok(districtProjection.includes(`${district.stateName} ${districtNumber} called`), 'district projection names the state and district number');

console.log(`Original boards fixes checks passed (${checks} assertions).`);
