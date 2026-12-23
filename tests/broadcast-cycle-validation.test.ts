import { readBroadcastOptions, type BroadcastOp } from '../src/shared/broadcast';
import { DEFAULT_ROOM_OPTIONS, type RoomOptions } from '../src/shared/protocol';
import { validBroadcastOp } from '../src/worker/broadcast-validation';
import { applyBroadcastOp, newBroadcastRoom } from '../src/worker/broadcast-room';
import { defaultCycleOptions } from '../src/ui/CycleSetupFields';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }

const bases = { picture: 0, graphics: 0, producer: 0, desk: 0, clock: 0, crew: 0 };
const valid = (op: BroadcastOp) => validBroadcastOp({ type: 'broadcast-op', epoch: 'epoch1', opId: 'op1', bases, op });

// The primary shot, alone and by party, in every place a shot can travel.
ok(valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'delegates' } }, transition: 'cut' }), 'take accepts the delegate count shot');
ok(valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'delegates', party: 'D' } }, transition: 'cut' }), 'take accepts a Democratic delegate count shot');
ok(valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'delegates', party: 'R' } }, transition: 'cut' }), 'take accepts a Republican delegate count shot');
ok(!valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'delegates', party: 'I' as never } }, transition: 'cut' }), 'take rejects a delegate shot for another party');
ok(!valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'results' as never } }, transition: 'cut' }), 'take rejects a primary shot that is not the delegate count');
ok(valid({ kind: 'playlist', items: [{ id: 'feed-1', source: { kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'R' } }, seconds: 15, transition: 'cut' }] }), 'a playlist item accepts the delegate count shot');
ok(valid({ kind: 'pins', items: [{ id: 'pin1', label: 'Delegate count', entry: { kind: 'shot', shot: { kind: 'primary', view: 'delegates' } } }] }), 'a pin accepts the delegate count shot');
ok(!valid({ kind: 'pins', items: [{ id: 'pin1', label: 'Nope', entry: { kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'X' as never } } }] }), 'a pin rejects a bad delegate party');
ok(valid({ kind: 'suggest', action: 'add', suggestion: { id: 'pitch1', source: { kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'D' } }, note: 'look at delegates' } }), 'a pitch accepts the delegate count shot');

// The night and nomination overlays, with and without their feed ids.
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'night', date: '2028-02-10' }, transition: 'wipe' }] } }), 'take accepts a night card');
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'night', date: '2028-02-10', feedId: 'night:2028-02-10' }, transition: 'wipe' }] } }), 'take accepts a night card with its feed id');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'night', date: 'Feb 10' }, transition: 'wipe' }] } }), 'take rejects a night card with a loose date');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'night', date: '2028-02-10', feedId: 'night:today' }, transition: 'wipe' }] } }), 'take rejects a night card with a bad feed id');
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'R', index: 2 }, transition: 'wipe' }] } }), 'take accepts a nomination graphic');
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'D', index: 0, feedId: 'nominee:D' }, transition: 'wipe' }] } }), 'take accepts a nomination graphic with its feed id');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'I' as never, index: 0 }, transition: 'wipe' }] } }), 'take rejects a nomination for another party');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'D', index: -1 }, transition: 'wipe' }] } }), 'take rejects a nomination with a negative index');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'D', index: 1.5 }, transition: 'wipe' }] } }), 'take rejects a nomination with a fractional index');
ok(!valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'nomination', party: 'D', index: 0, feedId: 'nominee:X' }, transition: 'wipe' }] } }), 'take rejects a nomination with a bad feed id');
ok(valid({ kind: 'suggest', action: 'add', suggestion: { id: 'pitch2', source: { kind: 'overlay', spec: { kind: 'night', date: '2028-02-10', feedId: 'night:2028-02-10' }, label: 'Night card' }, note: '' } }), 'a pitch accepts a night card overlay');
ok(valid({ kind: 'suggest', action: 'add', suggestion: { id: 'pitch3', source: { kind: 'overlay', spec: { kind: 'nomination', party: 'D', index: 1, feedId: 'nominee:D' }, label: 'Nomination' }, note: '' } }), 'a pitch accepts a nomination overlay');
ok(valid({ kind: 'suggest', action: 'add', suggestion: { id: 'pitch4', source: { kind: 'story', feedId: 'nominee:R' }, note: '' } }), 'a story pitch accepts a nominee feed id');
ok(!valid({ kind: 'suggest', action: 'add', suggestion: { id: 'pitch5', source: { kind: 'story', feedId: 'nominee:X' }, note: '' } }), 'a story pitch rejects a bad nominee feed id');

// Feed ids in dismissals and holds.
ok(valid({ kind: 'dismiss-feed', ids: ['night:2028-02-10', 'nominee:D'] }), 'dismiss accepts night and nominee feed ids');
ok(!valid({ kind: 'dismiss-feed', ids: ['night:soon'] }), 'dismiss rejects a loose night feed id');
ok(!valid({ kind: 'dismiss-feed', ids: ['nominee:X'] }), 'dismiss rejects a loose nominee feed id');
ok(valid({ kind: 'hold-call', id: 'night:2028-02-10' }), 'a hold accepts a night feed id');
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'alert', feedId: 'nominee:R' }, transition: 'cut' }] } }), 'an alert overlay accepts a nominee feed id');

// Election night shapes are unchanged.
ok(valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'chamber', view: 'senate' } }, transition: 'cut' }), 'a chamber shot still validates');
ok(valid({ kind: 'take', graphics: { overlays: [{ spec: { kind: 'calls', feedIds: ['deskCall:1'], method: 'graphic' }, transition: 'wipe' }] } }), 'a calls overlay still validates');
ok(!valid({ kind: 'take', picture: { kind: 'manual', shot: { kind: 'primary', view: 'delegates', party: 'D', extra: 1 } as never }, transition: 'cut' }), 'a shot with an extra field still fails');

// A cycle room may not switch to a human desk, at creation or by op. A plain room still may.
const cycle = defaultCycleOptions();
ok(readBroadcastOptions({ broadcast: { deskMode: 'human' }, cycle }) === null, 'a cycle room with a human desk is not a valid broadcast room');
ok(readBroadcastOptions({ broadcast: { deskMode: 'ai' }, cycle })?.deskMode === 'ai', 'a cycle room with the AI desk reads fine');
ok(readBroadcastOptions({ broadcast: { deskMode: 'human' } })?.deskMode === 'human', 'a plain room with a human desk still reads fine');

const now = 1_000_000;
const cycleOptions: RoomOptions = {
  ...DEFAULT_ROOM_OPTIONS('CYCLEVAL'),
  generationVersion: 5,
  cycle,
  broadcast: { version: 1, deskMode: 'ai', observer: {} },
};
const { broadcast: cycleRoom } = await newBroadcastRoom(cycleOptions, now);
const director = cycleRoom.members[0]!;
// A present director holds the clock lease (the room sets this when the director is connected).
director.absentSince = null;
cycleRoom.clockControllerId = director.id;
const deskModeOp = (mode: 'ai' | 'human') => ({
  type: 'broadcast-op' as const, epoch: director.epoch, opId: `op-${mode}-${checks}`,
  bases: { ...cycleRoom.lanes }, op: { kind: 'desk-mode' as const, mode },
});
const rejected = await applyBroadcastOp(cycleRoom, cycleOptions.broadcast!, director, deskModeOp('human'), now);
ok(rejected.result.type === 'broadcast-error' && rejected.result.code === 'invalid-op' && /human decision desk/i.test(rejected.result.message), 'a cycle room rejects a human desk op with a clear message');
ok(cycleOptions.broadcast!.deskMode === 'ai', 'the rejected human desk op leaves the AI desk in place');
const accepted = await applyBroadcastOp(cycleRoom, cycleOptions.broadcast!, director, deskModeOp('ai'), now);
ok(accepted.result.type === 'broadcast-ack', 'a cycle room still accepts the AI desk op');

const plainOptions: RoomOptions = {
  ...DEFAULT_ROOM_OPTIONS('PLAINVAL'),
  broadcast: { version: 1, deskMode: 'ai', observer: {} },
};
const { broadcast: plainRoom } = await newBroadcastRoom(plainOptions, now);
const plainDirector = plainRoom.members[0]!;
plainDirector.absentSince = null;
plainRoom.clockControllerId = plainDirector.id;
const plainHuman = await applyBroadcastOp(plainRoom, plainOptions.broadcast!, plainDirector, {
  type: 'broadcast-op', epoch: plainDirector.epoch, opId: 'op-plain-human', bases: { ...plainRoom.lanes },
  op: { kind: 'desk-mode', mode: 'human' },
}, now);
ok(plainHuman.result.type === 'broadcast-ack' && plainOptions.broadcast!.deskMode === 'human', 'a plain room still accepts a human desk op');

// Crew-room fast-forward caps are computed by the Director's local primary schedule and must pass validation.
ok(valid({ kind: 'skip', until: 'votes', afterSpeedIdx: 3, capT: 42 }), 'a votes skip accepts its explicit primary cap');
ok(valid({ kind: 'skip', until: 'closing', afterSpeedIdx: 3, capT: 42 }), 'a closing skip accepts its explicit primary cap');

const randomItem = { id: 'feed-7', source: { kind: 'slot', slot: 'random' }, seconds: 120, transition: 'dissolve', raceSeconds: 15 };
ok(valid({ kind: 'playlist', items: [randomItem] } as BroadcastOp), 'a shared loop accepts a random races item with its race length');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, raceSeconds: 500 }] } as BroadcastOp), 'a random races race length above the desk limit is rejected');
ok(!valid({ kind: 'playlist', items: [{ id: 'feed-8', source: { kind: 'slot', slot: 'closest' }, seconds: 15, transition: 'cut', raceSeconds: 15 }] } as BroadcastOp), 'only the random races item may carry a race length');
ok(valid({ kind: 'playlist', items: [{ id: 'feed-9', source: { kind: 'slot', slot: 'justClosed' }, seconds: 15, transition: 'cut' }] } as BroadcastOp), 'the other smart slots still validate without a race length');

const raceFilters = { calledChance: 'occasional', offices: ['PRES', 'HOU'], closeWithin: 5, minVoteIn: 25 };
ok(valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: raceFilters }] } as unknown as BroadcastOp), 'a shared loop accepts random races filters on a random races item');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: { ...raceFilters, closeWithin: 3 } }] } as unknown as BroadcastOp), 'a close-race margin outside the offered choices is rejected');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: { ...raceFilters, minVoteIn: 40 } }] } as unknown as BroadcastOp), 'a vote-in minimum outside the offered choices is rejected');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: { ...raceFilters, offices: ['PRES', 'MAYOR'] } }] } as unknown as BroadcastOp), 'an unknown office is rejected');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: { ...raceFilters, calledChance: 'never' } }] } as unknown as BroadcastOp), 'an unknown called-race setting is rejected');
ok(!valid({ kind: 'playlist', items: [{ ...randomItem, randomRaces: { ...raceFilters, extra: true } }] } as unknown as BroadcastOp), 'extra fields in random races filters are rejected');
ok(!valid({ kind: 'playlist', items: [{ id: 'feed-12', source: { kind: 'slot', slot: 'closest' }, seconds: 15, transition: 'cut', randomRaces: raceFilters }] } as unknown as BroadcastOp), 'only the random races item may carry race filters');

const stateRandom = { id: 'feed-10', source: { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup' } }, seconds: 180, transition: 'wipe', raceSeconds: 20 };
ok(valid({ kind: 'playlist', items: [stateRandom] } as BroadcastOp), 'a shared loop accepts a state roundup with no state as a random state period');
ok(!valid({ kind: 'playlist', items: [{ ...stateRandom, source: { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup', state: 'OH' } } }] } as BroadcastOp), 'a state roundup with a picked state cannot carry a race length');
ok(valid({ kind: 'playlist', items: [{ id: 'feed-11', source: { kind: 'shot', shot: { kind: 'board', board: 'stateRoundup', state: 'OH' } }, seconds: 15, transition: 'cut' }] } as BroadcastOp), 'a picked state roundup still validates as a plain item');

console.log(`broadcast cycle validation: ${checks} checks passed`);

