import assert from 'node:assert/strict';
import { Game } from '../src/sim/engine';
import { revealedCampaignEvents } from '../src/sim/cycle-news';
import { isPresidentialPrimary } from '../src/sim/primary';
import { generateCycleSeason } from '../src/sim/primary-v5';

const season = generateCycleSeason({ seed: 'news-reveal', parties: ['D', 'R'], network: 'Desk', assist: 'analyst' });
const { events, calendar } = season.cycleSeason!;
const game = new Game(season);
const day = (date: string) => calendar.slots.find(slot => slot.date === date)!.cluster;
const contestsOf = (party: string, cluster: number) => {
  const states = new Set(calendar.slots.filter(slot => slot.cluster === cluster).map(slot => slot.state));
  return game.contests.filter(c => isPresidentialPrimary(c) && c.primary!.cycle!.party === party && states.has(c.state));
};
const count = (party: string, cluster: number) => contestsOf(party, cluster).forEach(c => { c.unitsDone = c.units.length; });

// Late on the first night, polls closed and nothing counted: no news about a result nobody has seen.
game.t = Math.max(...contestsOf('D', day(events[0].date)).map(c => c.closeT)) + 60;
assert.deepEqual(revealedCampaignEvents(game), []);

for (const party of ['D', 'R'] as const) {
  const first = events.find(event => event.party === party)!;
  const cluster = day(first.date);
  const contests = contestsOf(party, cluster);
  assert.ok(contests.length, 'the event belongs to counted contests');
  contests.slice(1).forEach(c => { c.unitsDone = c.units.length; });
  assert.ok(!revealedCampaignEvents(game).some(event => event.party === party && event.date === first.date), `${party}: one state still counting keeps the news back`);
  count(party, cluster);
  assert.ok(revealedCampaignEvents(game).includes(first), `${party}: the news appears once the count is complete`);
}
assert.ok(revealedCampaignEvents(game).length < events.length, 'later nights stay hidden');
// A saved game carries unit counts, not news flags, so a reload shows the same list.
console.log('Cycle news reveal checks passed.');
