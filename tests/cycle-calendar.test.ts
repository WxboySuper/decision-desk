import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATES } from '../src/sim/data';
import { generateCycleCalendar } from '../src/sim/cycle-calendar';

const territories = ['PR', 'GU', 'VI', 'AS', 'MP', 'DA'];
const expected = [...STATES.map(state => state.abbr), ...territories].sort();
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const sample = generateCycleCalendar('calendar-integrity');
assert.deepEqual(sample.slots.map(slot => slot.state).sort(), expected, 'each state and territory appears once');
assert.equal(new Set(sample.slots.map(slot => slot.state)).size, expected.length);
assert.deepEqual(sample.dates, [...new Set(sample.slots.map(slot => slot.date))].sort());
assert.equal(sample.slots.filter(slot => slot.superTuesday).length > 0, true);
assert.equal(new Set(sample.slots.filter(slot => slot.superTuesday).map(slot => slot.date)).size, 1);
assert.equal(sample.slots.filter(slot => slot.superTuesday).length >= 12 && sample.slots.filter(slot => slot.superTuesday).length <= 18, true);
for (const slot of sample.slots) {
  assert.match(slot.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(`${slot.date}T00:00:00Z`).toISOString().slice(0, 10), slot.date, 'date is valid');
  assert.ok(slot.date >= '2028-01-15' && slot.date <= '2028-06-15', 'date stays within the cycle window');
  assert.equal(slot.territory, territories.includes(slot.state));
  assert.ok(slot.format.D === 'primary' || slot.format.D === 'caucus');
  assert.ok(slot.format.R === 'primary' || slot.format.R === 'caucus');
  if (!slot.territory && !slot.superTuesday && sample.dates.indexOf(slot.date) >= 5) assert.equal(weekday(slot.date), 2, 'later state contests are Tuesdays');
}
assert.ok(sample.slots.filter(slot => ['IA', 'NH', 'SC', 'NV'].includes(slot.state) && sample.dates.indexOf(slot.date) < 5).length >= 3, 'at least three small states open the cycle');
assert.equal(new Set(sample.slots.map(slot => slot.cluster)).size, sample.dates.length);
for (const date of sample.dates) {
  const slots = sample.slots.filter(slot => slot.date === date);
  assert.equal(new Set(slots.map(slot => slot.cluster)).size, 1, 'a date has one cluster id');
}
assert.deepEqual(generateCycleCalendar('repeatable'), generateCycleCalendar('repeatable'), 'same inputs produce byte-identical data');
assert.notDeepEqual(generateCycleCalendar('repeatable'), generateCycleCalendar('different'), 'different seeds change the calendar');

const firstStates = new Map<string, number>();
const superDates = new Set<string>();
const caucusCounts = new Set<number>();
const clusterCounts = new Set<number>();
for (let i = 0; i < 200; i++) {
  const calendar = generateCycleCalendar(`variation-${i}`);
  const first = calendar.slots[0].state;
  firstStates.set(first, (firstStates.get(first) ?? 0) + 1);
  superDates.add(calendar.slots.find(slot => slot.superTuesday)!.date);
  caucusCounts.add(calendar.slots.filter(slot => slot.format.D === 'caucus' || slot.format.R === 'caucus').length);
  clusterCounts.add(calendar.dates.length);
}
assert.ok(Math.max(...firstStates.values()) <= 120, 'first state varies across seeds');
assert.ok(superDates.size >= 6, 'Super Tuesday date varies across seeds');
assert.ok(caucusCounts.size > 1, 'caucus counts vary across seeds');
assert.ok(clusterCounts.size > 1, 'cluster counts vary across seeds');
const source = readFileSync(resolve('src/sim/cycle-calendar.ts'), 'utf8');
assert.doesNotMatch(source, /primary\.ts/, 'calendar generator does not import or touch the legacy primary module');

console.log('Cycle calendar tests passed');
