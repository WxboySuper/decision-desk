import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcasterDesk, type JobView, runTakeSteps } from '../src/ui/BroadcasterDesk';
import { Ticker } from '../src/ui/BroadcasterParts';
import { cueAction, emptyCue, planTake } from '../src/ui/broadcaster-cue';
import { makeOnAir, snapshotOnAir } from '../src/ui/broadcaster-onair';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const noop = () => {};

const game = new Game(generateScenario({ seed: 'BCR-UI-1', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: { station: { name: 'Harbor Eleven', color: '#0a6cff' } } }));
const renderView = (view: JobView) => renderToStaticMarkup(<BroadcasterDesk game={game} onNew={noop} initialView={view} />);
const views: JobView[] = ['prep', 'director', 'rail', 'graphics', 'autofeed'];
const markup = Object.fromEntries(views.map(view => [view, renderView(view)]) as [JobView, string][]);

ok(markup.prep!.includes('Go on air'), 'prep renders the go on air action');
ok(markup.director!.includes('Harbor Eleven'), 'the control room carries the station name');
ok(markup.director!.includes('aria-label="On air monitor"') && markup.director!.includes('Graphics library'), 'director has On air and the library');
ok(markup.director!.includes('class="bix-inbox"') && !markup.director!.includes('is-drawer'), 'director keeps the inbox visible beside the monitors');
ok(!markup.director!.includes('aria-label="Auto feed monitor"'), 'director uses auto feed as a source');
ok(markup.director!.includes('Loop is empty'), 'director shows the auto feed source even with an empty loop');
for (const html of [markup.director!, markup.graphics!]) {
  ok(html.includes('aria-label="Up next"') && html.includes('aria-label="Ready list"') && html.includes('TAKE ⏎') && html.includes('>Clear<'), 'switching views keeps the Ready and TAKE workflow');
  ok(html.includes('>TAKE GFX<') && html.includes('Transition for this take'), 'TAKE GFX is visible beside TAKE and the transition remains in Take options');
  ok(html.includes('Same as On air') && html.includes('is-mirroring'), 'Up next mirrors the program when nothing is ready');
  ok(!html.includes('ON AIR GFX'), 'on-air graphics controls are hidden without an active overlay');
}
ok(markup.graphics!.includes('class="bix-inbox"') && markup.graphics!.includes('House events'), 'graphics has the full inbox and House volume control');
ok(markup.rail!.includes('Click a race to cut to it') && markup.rail!.includes('Cut transition'), 'rail keeps direct race cuts with a transition');
ok(markup.autofeed!.includes('Graphics library') && markup.autofeed!.includes('Closest race') && markup.autofeed!.includes('aria-label="Auto feed monitor"'), 'auto feed has a loop monitor and its own library');
ok(!markup.autofeed!.includes('aria-label="On air monitor"'), 'auto feed has one monitor');
for (const [view, html] of Object.entries(markup)) {
  ok(html!.includes('★ Pinned') && html!.includes("What&#x27;s happening · 1 new") && html!.includes('bcr-unread-badge is-unread'), `${view} shows the unread pre-show update in the shared pinned strip`);
  ok(['Prep', 'Director', 'Rail', 'Graphics', 'Auto feed'].every((label, i) =>
    html!.includes(`>${label} <kbd class="bks-badge">F${i + 1}</kbd>`)), `${view} has all five view tabs with shortcut badges`);
  ok(html!.includes('Control room settings') && html!.includes('Skip ahead'), `${view} has the shared top bar`);
}

// Issue #159: the station name contrasts with the dark header, and user-chosen station colors get readable ink.
const broadcasterCss = readFileSync(new URL('../src/ui/broadcaster.css', import.meta.url), 'utf8');
const inboxCss = readFileSync(new URL('../src/ui/bcr-inbox.css', import.meta.url), 'utf8');
ok(/\.bcr-app\s+\.bcr-bar\s+\.brand\s+b\{[^}]*color:var\(--bcr-fg\)/.test(broadcasterCss),
  'the control-room station name has an explicit readable color on the dark header');
ok(broadcasterCss.includes('var(--station-ink') && inboxCss.includes('var(--station-ink'),
  'station-colored controls use a computed readable text color');
const lightStation = new Game(generateScenario({
  seed: 'BCR-UI-LIGHT-STATION', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', observer: { station: { name: 'TEST TOWER', color: '#efdf17' } },
}));
const lightHtml = renderToStaticMarkup(<BroadcasterDesk game={lightStation} onNew={noop} initialView="director" />);
ok(lightHtml.includes('--station-ink:#111111'), 'a bright station color gets dark readable text');
const darkStation = new Game(generateScenario({
  seed: 'BCR-UI-DARK-STATION', network: 'x', modes: { pres: true, sen: true, hou: true, gov: true },
  assist: 'analyst', observer: { station: { name: 'TEST TOWER', color: '#123456' } },
}));
const darkHtml = renderToStaticMarkup(<BroadcasterDesk game={darkStation} onNew={noop} initialView="director" />);
ok(darkHtml.includes('--station-ink:#ffffff'), 'a dark station color gets light readable text');

// Issue #184: the delegate count is light broadcast artwork on a light grey stage, but inside the control room it
// inherited the gallery's near-white text color. A broadcaster-scoped light-theme rule gives it dark ink.
const primaryCss = readFileSync(new URL('../src/ui/primary.css', import.meta.url), 'utf8');
const delegateInk = broadcasterCss.match(/html:not\(\[data-theme=dark\]\)\s+\.bcr-app\s+\.bcr-frame\s+\.primary-workspace\s*\{[^}]*color:\s*(#[0-9a-f]{6})/i);
ok(delegateInk, 'the control room delegate graphic sets its own ink on the light grey stage');
if (delegateInk) {
  const channel = (hex: string) => { const c = parseInt(hex.slice(1), 16); return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; };
  const lum = (hex: string) => channel(hex).map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const ink = delegateInk[1]!;
  const paper = '#dfe4e7';
  const ratio = (Math.max(lum(ink), lum(paper)) + 0.05) / (Math.min(lum(ink), lum(paper)) + 0.05);
  ok(ratio >= 4.5, `control room delegate graphic headline and explainer contrast with the light grey stage (${ratio.toFixed(2)}:1)`);
}
ok(!/\.(?:primary-workspace|primary-delegates)\s*\{[^}]*color\s*:/i.test(primaryCss.replace(/\/\*[\s\S]*?\*\//g, '')),
  'the shared primary stylesheet does not recolor the workspace for the observer or playing desk');

// Issue #159: a short crawl renders its line once, not twice side by side.
const crawlText = 'NEXT POLLS CLOSE: 7:00 PM ET - SOUTH CAROLINA';
const tickerHtml = renderToStaticMarkup(<Ticker game={game} station="Harbor Eleven" headline={null} auto={false} lines={[{ id: 'crawl-1', text: crawlText }]} />);
ok((tickerHtml.match(/NEXT POLLS CLOSE/g) ?? []).length === 1, 'a short crawl renders NEXT POLLS CLOSE once');

const contest = game.contests[0]!;
const onAir = makeOnAir(game);
const queued = cueAction(cueAction(emptyCue(), { kind: 'shot', shot: { kind: 'race', contestId: contest.id } }),
  { kind: 'overlay', overlay: { kind: 'calls', feedIds: ['feed-call-test'], method: 'graphic' }, label: 'Projection' });
const plan = planTake(queued, 'gfx');
ok(plan.rest.shot === queued.shot && plan.steps.every(step => step.kind !== 'shot'), 'TAKE GFX keeps the readied picture for the next TAKE');
runTakeSteps(plan.steps, step => {
  if (step.kind === 'overlay' && step.overlay.kind === 'calls') onAir.air([contest.id]);
});
ok(onAir.isAired(contest.id), 'taking a cued call plan sends its race to air');
const frozen = snapshotOnAir(onAir.game);
const firstVote = contest.votes[0];
contest.votes[0]++;
game.t++;
ok(frozen.t === game.t - 1 && frozen.byId.get(contest.id)?.votes[0] === firstVote, 'the preview holds its clock and returns when the live shot changes');

console.log(`broadcaster-ui: ${checks} checks passed`);
