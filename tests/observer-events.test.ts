import assert from 'node:assert/strict';
import { AirtimeLog, ObserverEventLog, pollsClosingWeight } from '../src/sim/observer-events';

const log = new ObserverEventLog();
const later = log.push({ t: 20, kind: 'raceTooClose', contestId: 'A', tier: 'PRES' });
const earlier = log.push({ t: 10, kind: 'raceTooClose', contestId: 'B', tier: 'PRES' });
const sameTime = log.push({ t: 10, kind: 'deskRetraction', contestId: 'B', cand: 0, tier: 'SEN' });
assert.equal(later.id, 'raceTooClose:1');
assert.equal(earlier.id, 'raceTooClose:2');
assert.equal(sameTime.id, 'deskRetraction:1');
assert.deepEqual(log.from(0).events.map(event => event.id), [earlier.id, sameTime.id, later.id]);
assert.equal(log.from(1).next, 3);
assert.equal(log.nextEventTime(10), 20);
assert.equal(log.nextEventTime(20), undefined);

const restored = ObserverEventLog.fromJSON(JSON.stringify(log));
assert.deepEqual(restored.from(0).events, log.from(0).events);
assert.equal(restored.push({ t: 30, kind: 'raceTooClose', contestId: 'C', tier: 'PRES' }).id, 'raceTooClose:3');

assert.equal(pollsClosingWeight([{ ev: 10, seats: 4 }, { seats: 8 }]), 13);
assert.equal(pollsClosingWeight([{ ev: 600 }]), 538);

const airtime = new AirtimeLog();
airtime.mark('A', 12, 'lead');
assert.deepEqual(airtime.unseen(['A', 'B']), ['B']);

console.log('observer event tests passed');
