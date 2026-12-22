// The manual Save in the broadcaster control room: its own slot, so an autosave, an update or a forget of the
// pre-install save never overwrites or deletes it, plus the pieces the start screen and the restore use. Runs without a
// browser: storage is a plain Map shared the way localStorage is shared in the app.
import type { GameSnapshot } from '../src/sim/types';
import { SESSION_VERSION, clearSession, loadSession, saveSession, type BroadcasterSession, type BroadcasterSessionState } from '../src/ui/broadcaster-session';
import {
  ACTIVITY_KEY, RESUME_KEY, RESUME_SAVE_ID, clearActivity, recordActivity, restoreUrl, stageResumeAfterUpdate, takeResumeAfterUpdate, type ResumeStore,
} from '../src/ui/resume-after-update';
import {
  MANUAL_SAVE_ID, MANUAL_SAVE_KEY, buildManualSave, clearManualSave, loadManualSave, manualSaveLine, parseManualSave, restoreStageSession, savedAtText, writeManualSave,
  type ManualSave,
} from '../src/ui/broadcast-manual-save';
import { isInternalSave } from '../src/ui/saves';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };
const same = (actual: unknown, expected: unknown, message: string) => { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };

// One Map is the localStorage of the browser: the resume flag, the activity record, the autosave and the manual save all live in it.
const data = new Map<string, string>();
const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const store: ResumeStore = storage;

const MIN = 60_000;
const session = (seed: string, savedAt: number, clock = '8:30 PM'): BroadcasterSession => ({
  version: SESSION_VERSION, seed, savedAt, clock,
  snapshot: { t: 150 } as unknown as GameSnapshot,
  state: { view: 'director', live: true, released: [0, 60] } as unknown as BroadcasterSessionState,
});
const controlRoom: ManualSave = buildManualSave({
  label: 'Election night',
  target: { kind: 'control-room', url: '/?broadcaster=BCR-ONE&chambers=psgh&station=WXBS' },
  session: session('BCR-ONE', 1_000 * MIN),
});

async function main() {
// The slot's name is its own: nothing else reads or writes it.
const keyName: string = MANUAL_SAVE_KEY;
const saveName: string = MANUAL_SAVE_ID;
ok(keyName !== ACTIVITY_KEY && keyName !== RESUME_KEY, 'the manual save has its own storage key');
ok(keyName.startsWith('decision-desk:'), 'the manual save key sits in the app namespace');
ok(saveName !== RESUME_SAVE_ID, 'the manual save has its own save id, not the pre-install one');

// Round trip through storage keeps the save whole.
eq(loadManualSave(store), null, 'no manual save until the player saves');
ok(writeManualSave(controlRoom, store), 'a manual save writes');
same(loadManualSave(store), controlRoom, 'a manual save loads back as it was written');
same(parseManualSave(JSON.parse(JSON.stringify(controlRoom))), controlRoom, 'a manual save survives JSON');

// Anything that is not a whole, current save is refused rather than misread.
eq(parseManualSave(null), null, 'nothing is not a save');
eq(parseManualSave('save'), null, 'a string is not a save');
eq(parseManualSave({ ...controlRoom, version: 2 }), null, 'a save from another version is refused');
eq(parseManualSave({ ...controlRoom, label: '' }), null, 'a save with no label is refused');
eq(parseManualSave({ ...controlRoom, target: { kind: 'control-room' } }), null, 'a control-room save needs its URL');
eq(parseManualSave({ ...controlRoom, target: { kind: 'elsewhere' } }), null, 'an unknown target is refused');
eq(parseManualSave({ ...controlRoom, session: { ...controlRoom.session, version: SESSION_VERSION + 1 } }), null, 'a session from another version is refused');
eq(parseManualSave({ ...controlRoom, session: { ...controlRoom.session, snapshot: undefined } }), null, 'a session with no game is refused');
eq(parseManualSave({ ...controlRoom, session: { ...controlRoom.session, state: undefined } }), null, 'a session with no state is refused');
data.set(MANUAL_SAVE_KEY, '{ not json');
eq(loadManualSave(store), null, 'damaged storage reads as no manual save');

// A full cycle keeps its own target: the cycle itself is in the saves store under the manual id.
const cycle = buildManualSave({ label: 'Primaries of your cycle', target: { kind: 'cycle' }, session: session('BCR-PRIM', 2_000 * MIN, '3:00 PM') });
same(parseManualSave(JSON.parse(JSON.stringify(cycle))), cycle, 'a cycle save keeps its target');
ok(writeManualSave(cycle, store), 'a cycle save writes');
eq(loadManualSave(store)?.target.kind, 'cycle', 'the latest manual save replaces the one before');
ok(writeManualSave(controlRoom, store), 'the control-room save writes again');

// The autosave, the pre-install save and the activity record never touch the manual slot.
const before = JSON.stringify(loadManualSave(store));
saveSession({ seed: 'BCR-ONE', clock: '9:45 PM', snapshot: { t: 300 } as unknown as GameSnapshot, state: controlRoom.session.state }, 1_500 * MIN);
ok(loadSession('BCR-ONE')?.clock === '9:45 PM', 'an autosave writes its own session');
eq(JSON.stringify(loadManualSave(store)), before, 'an autosave leaves the manual save as it was');
clearSession('BCR-ONE');
eq(JSON.stringify(loadManualSave(store)), before, 'leaving the control room (clearing the autosave) keeps the manual save');
recordActivity({ kind: 'control-room', seed: 'BCR-ONE', url: '/?broadcaster=BCR-ONE' }, store);
clearActivity('control-room', store);
clearActivity('any', store);
eq(JSON.stringify(loadManualSave(store)), before, 'the activity record never touches the manual save');
await stageResumeAfterUpdate(store, async () => true);
ok(takeResumeAfterUpdate(store) !== undefined, 'an update flag can be taken');
eq(JSON.stringify(loadManualSave(store)), before, 'an update, and its restore, keep the manual save');
eq(data.has(RESUME_KEY), false, 'taking the update flag clears only the flag');

// Restoring the control room writes the session back at the moment it was saved, so the route resumes it exactly.
ok(restoreStageSession(controlRoom), 'a control-room save restores its session');
const restored = loadSession('BCR-ONE');
ok(restored !== null, 'the restored session can be read back');
eq(restored?.savedAt, 1_000 * MIN, 'the restored session keeps its saved time');
same(restored?.state, controlRoom.session.state, 'the restored session keeps its desk state');
same(restored?.snapshot, controlRoom.session.snapshot, 'the restored session keeps the game');
eq(JSON.stringify(loadManualSave(store)), before, 'restoring leaves the manual save in its slot');

// The resumed control room opens with the marker, so it resumes without asking again.
const url = restoreUrl(controlRoom.target.kind === 'control-room' ? controlRoom.target.url : '');
ok(url.includes('resumed=1'), 'a control-room restore URL carries the resume marker');
ok(url.includes('broadcaster=BCR-ONE') && url.includes('station=WXBS'), 'a control-room restore URL keeps its options');

// Start screen line: the mode, the clock, and how long ago it was saved.
eq(manualSaveLine(controlRoom, 1_003 * MIN), 'Election night · 8:30 PM · saved 3 min ago', 'the start screen says what was saved and when');
eq(manualSaveLine(controlRoom, 1_000 * MIN), 'Election night · 8:30 PM · saved just now', 'a save from this minute says just now');
eq(manualSaveLine(cycle, 2_001 * MIN), 'Primaries of your cycle · 3:00 PM · saved 1 min ago', 'a cycle save names its stage');

// The confirmation shows a clock time.
ok(/^\d{1,2}:\d{2}\D*(AM|PM)$/i.test(savedAtText(Date.UTC(2026, 11, 22, 15, 42))), 'the confirmation shows a clock time');

// Forgetting the manual save removes only that save.
clearManualSave(store);
eq(loadManualSave(store), null, 'forgetting removes the manual save');
ok(data.size === 0 || !data.has(MANUAL_SAVE_KEY), 'forgetting clears its key');

// The saves list hides both internal slots, and nothing else.
ok(isInternalSave(RESUME_SAVE_ID), 'the pre-install save is internal');
ok(isInternalSave(MANUAL_SAVE_ID), 'the manual save is internal');
eq(isInternalSave('s1abc2def'), false, 'a player save is listed');

console.log(`broadcast manual save: ${checks} checks passed`);
}

main().catch((error) => { console.error(error); process.exit(1); });
