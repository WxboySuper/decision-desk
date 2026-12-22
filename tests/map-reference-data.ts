import type { Game } from '../src/sim/engine';

/** Visual comparison fixture only. Never used by production games or saves. */
export function applyMapReferenceData(game: Game) {
  game.scenario.env.year = 2024;
  game.t = Math.max(game.t, ...game.contests.map(race => race.closeT)) + 60;
  game.calls.clear();
  game.tooCloseCalls.clear();
  game.rivalTooCloseCalls.forEach(calls => calls.clear());
  for (const race of game.contests) {
    race.rivalCalls.fill(null);
    race.rivalPending.fill(null);
  }

  // Preview fixture: Alaska, Arizona, Nevada and all Maine votes uncalled.
  // Nebraska remains split: four Republican electoral votes and one Democratic.
  const uncalled = new Set(['AK', 'AZ', 'NV', 'ME']);
  const democraticStates = new Set(['CA', 'CO', 'CT', 'DE', 'DC', 'HI', 'IL', 'MD', 'MA', 'MN', 'NH', 'NJ', 'NM', 'NY', 'OR', 'RI', 'VT', 'VA', 'WA']);
  for (const race of game.contests.filter(race => race.kind === 'PRES' || race.kind === 'PRES_CD')) {
    if (uncalled.has(race.state)) {
      // This fixture has no public returns for the still-gray states. County
      // totals stay consistent if a reviewer opens one of those states.
      race.votes.fill(0); race.total = 0; race.pctIn = 0;
      race.unitsStarted = 0; race.unitsDone = 0; race.started = false;
      race.units.forEach(unit => { unit.rep.fill(0); unit.total = 0; unit.done = 0; });
      continue;
    }
    const party = democraticStates.has(race.state) || race.id === 'PRES_CD-NE-2' ? 'D' : 'R';
    const candidate = race.cands.findIndex(person => person.party === party);
    if (candidate < 0) throw new Error(`Reference data is missing the ${party} nominee in ${race.id}.`);
    // Completed sample counts must not mark a requested reference call incorrect.
    race.winner = candidate;
    const call = game.call(race.id, candidate);
    if (!call.ok) throw new Error(`Reference call failed for ${race.id}: ${call.reason}`);
  }
  const tally = game.tally('PRES');
  if (tally.called[0] !== 223 || tally.called[1] !== 291 || tally.total !== 538) {
    throw new Error(`Reference electoral totals changed: ${tally.called.join('/')} of ${tally.total}.`);
  }

  const house = game.byId.get('HOU-NC-01');
  if (!house) throw new Error('Reference data requires North Carolina House district 01.');
  house.cands = [
    { name: 'Don Davis', last: 'Davis', party: 'D', incumbent: true },
    { name: 'Laurie Buckhout', last: 'Buckhout', party: 'R' },
    { name: 'Tom Bailey', last: 'Bailey', party: 'L' },
  ];
  // The two legible reference counts imply a 10,405-vote difference. Total
  // 312,800 makes all displayed shares round to the reference's 50.1/46.8/3.2.
  house.votes = [156_664, 146_259, 9_877];
  house.total = house.votes.reduce((sum, votes) => sum + votes, 0);
  house.pctIn = .99;
  house.incumbentParty = 'D'; house.winner = 0;
  house.finalVotes = house.votes.map(votes => Math.round(votes / .99));
  house.preExpect = house.votes.map(votes => votes / house.total);
  house.unitsStarted = house.units.length;
  house.unitsDone = Math.max(0, house.units.length - 1);
  const distributed = [0, 0, 0];
  house.units.forEach((unit, index) => {
    unit.rep = house.votes.map((votes, candidate) => {
      const count = index === house.units.length - 1 ? votes - distributed[candidate] : Math.floor(votes / house.units.length);
      distributed[candidate] += count;
      return count;
    });
    unit.total = unit.rep.reduce((sum, votes) => sum + votes, 0);
  });
  house.model = { a: 0, b: 1, winner: 0, p: .9999, projMargin: 10_405 / .99, projTotal: house.total / .99, sd: 500, remaining: Math.round(house.total / .99 - house.total), needs: 1 };
  const houseCall = game.call(house.id, 0);
  if (!houseCall.ok) throw new Error(`Reference House call failed: ${houseCall.reason}`);
}
