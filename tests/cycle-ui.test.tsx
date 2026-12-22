import { renderToStaticMarkup } from 'react-dom/server';
import { CycleGame } from '../src/sim/cycle-game';
import { PrimaryBroadcast, PrimaryDelegates } from '../src/ui/PrimaryBroadcast';
import { PrimaryDesk } from '../src/ui/PrimaryDesk';
import { PrimaryPartyContext } from '../src/ui/primary-party';
import { CycleDesk } from '../src/ui/CycleDesk';
import { ConventionBroadcast } from '../src/ui/ConventionBroadcast';
import { CycleSetupFields, defaultCycleOptions } from '../src/ui/CycleSetupFields';
import { Setup } from '../src/ui/Setup';
import { Ctx } from '../src/ui/store';
import { adoptCycle, makeRecord } from '../src/ui/saves';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const noop = () => {};

const setup = { seed: 'CYCLE-UI', cycle: defaultCycleOptions(), modes: { pres: true, sen: false, hou: false }, network: 'Cycle Desk', assist: 'analyst' as const, playMode: 'turn' as const, turnMinutes: 10 };
const cycle = CycleGame.start(setup);
const season = cycle.season.cycleSeason!;

// Setup offers the cycle and its options.
const setupMarkup = renderToStaticMarkup(<Setup onStart={noop} busy={false}/>);
ok(setupMarkup.includes('Full election cycle'), 'setup lists the full election cycle');
const fields = renderToStaticMarkup(<CycleSetupFields value={defaultCycleOptions()} onChange={noop}/>);
ok(fields.includes('Both parties') && fields.includes('Campaign news'), 'cycle setup chooses parties and news level');

// The primary desk shows both parties, a party switch and the news tab.
const desk = renderToStaticMarkup(<PrimaryDesk game={cycle.primary} cycle={cycle} onNew={noop}/>);
ok(desk.includes('Both parties') && desk.includes('Democrats') && desk.includes('Republicans'), 'cycle primary desk has a party switch');
ok(desk.includes('Campaign news') && desk.includes('Election cycle'), 'cycle primary desk has the news tab and cycle label');

// Each party has its own delegate board with its own majority.
for (const party of ['D', 'R'] as const) {
  const board = renderToStaticMarkup(<PrimaryPartyContext.Provider value={party}><PrimaryDelegates game={cycle.primary} party={party}/></PrimaryPartyContext.Provider>);
  ok(board.includes(party === 'D' ? 'DEMOCRATIC DELEGATE COUNT' : 'REPUBLICAN DELEGATE COUNT'), `${party} board is labeled`);
  ok(board.includes(season.pools[party].needed.toLocaleString()), `${party} board shows its own majority`);
  for (const candidate of season.rosters[party]) ok(board.includes(candidate.last), `${party} board lists ${candidate.name}`);
}

// A cycle save is one whole-cycle record, whichever game is in front of the player.
adoptCycle(cycle);
const record = makeRecord(cycle.primary, 'test');
ok(record.cycle === true && (record.snapshot as unknown as { version: number }).version === 1, 'cycle saves store the whole cycle');

// Convention broadcast runs from the precomputed script.
for (const result of cycle.conventions) {
  const markup = renderToStaticMarkup(<ConventionBroadcast result={result} candidates={season.rosters[result.party]} year={cycle.season.env.year} onDone={noop} auto={false}/>);
  ok(markup.includes('NATIONAL CONVENTION') && markup.includes(result.party === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN'), `${result.party} convention is labeled`);
  ok(markup.includes('Skip to nominee'), 'conventions can be skipped');
}

// Walk the stages through the desk.
cycle.primary.finishAll();
cycle.beginConventions();
const conventionMarkup = renderToStaticMarkup(<CycleDesk cycle={cycle} onNew={noop} onLoadSave={noop} renderGeneral={() => null}/>);
ok(conventionMarkup.includes('NATIONAL CONVENTION'), 'convention stage shows the convention');
while (cycle.stage === 'convention') cycle.nextConvention();
const recap = renderToStaticMarkup(<CycleDesk cycle={cycle} onNew={noop} onLoadSave={noop} renderGeneral={() => null}/>);
ok(recap.includes('On to election night') && recap.includes('Start election night'), 'recap leads into election night');
for (const party of ['D', 'R'] as const) ok(recap.includes(cycle.nominees()[party]!.candidate.name), `recap names the ${party} nominee`);
cycle.startGeneral();
const general = renderToStaticMarkup(<CycleDesk cycle={cycle} onNew={noop} onLoadSave={noop} renderGeneral={game => <p id="general">{game.scenario.network}</p>}/>);
ok(general.includes('id="general"') && general.includes('CYCLE SCORE'), 'general stage shows the election night with the cycle score');

// Down-ballot primaries show their own broadcast without delegates.
const full = CycleGame.start({ ...setup, seed: 'CYCLE-DOWN', modes: { pres: true, sen: true, hou: true, gov: true } });
for (const kind of ['SEN', 'GOV', 'HOU'] as const) {
  const race = full.primary.contests.find(c => c.kind === kind && c.primary?.downBallot);
  ok(race, `a ${kind} primary exists`);
  if (!race) continue;
  const markup = renderToStaticMarkup(<Ctx.Provider value={{ mp: null, game: full.primary, selected: race.id, select: noop, view: 'broadcast', setView: noop, openReport: noop, openSaves: noop }}><PrimaryPartyContext.Provider value={race.primary?.downBallotParty}><PrimaryBroadcast game={full.primary} contest={race}/></PrimaryPartyContext.Provider></Ctx.Provider>);
  ok(markup.includes(race.cands[0].last) && !markup.includes(' delegates'), `${kind} primary broadcast lists the field without delegates`);
}

// Watching the cycle uses the broadcast shell for the primaries, conventions and recap.
const watched = CycleGame.start({ ...setup, seed: 'CYCLE-WATCH', observer: { station: { name: 'WXBY' } } });
const watchedPrimaries = renderToStaticMarkup(<CycleDesk cycle={watched} onNew={noop} onLoadSave={noop} renderGeneral={() => null}/>);
ok(watchedPrimaries.includes('observer-primary') && watchedPrimaries.includes('WXBY') && watchedPrimaries.includes('observer-ticker'), 'watched primaries use the Observer broadcast shell');
ok(!watchedPrimaries.includes('Lock in') && !watchedPrimaries.includes('Stage '), 'watching never offers calls');
watched.primary.finishAll();
watched.beginConventions();
const watchedConvention = renderToStaticMarkup(<CycleDesk cycle={watched} onNew={noop} onLoadSave={noop} renderGeneral={() => null}/>);
ok(watchedConvention.includes('observer-bar') && watchedConvention.includes('NATIONAL CONVENTION'), 'watched conventions keep the station chrome');

console.log(`cycle ui tests passed (${checks} checks)`);
