// The broadcaster saves: named saves, autosaves, archives and the save manager's rows, plus the rules that keep a night
// in progress. Runs without a browser: storage is a plain Map that also lists its keys, as localStorage does.
import type { GameSnapshot, SetupOptions } from '../src/sim/types';
import { SESSION_VERSION, clearSession, loadSession, saveSession, type BroadcasterSessionState } from '../src/ui/broadcaster-session';
import { ACTIVITY_KEY, loadActivity, recordActivity, type ResumeStore } from '../src/ui/resume-after-update';
import type { BroadcastMeta, SaveRecord } from '../src/ui/saves';
import { isInternalSave, RESUME_SAVE_ID } from '../src/ui/saves';
import {
  archiveSaveId, autoCycleId, broadcastTypeLabel, buildBroadcastRecord, defaultBroadcastName, leaveControlRoom, namedSaveId, newNamedSaveId,
  renameSessionIn, sessionAsRecord, sessionRows, SESSION_PREFIX, startOverControlRoom, workingSessionFor,
} from '../src/ui/broadcast-saves';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };
const same = (actual: unknown, expected: unknown, message: string) => { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };

// One Map is the browser's localStorage: the session slots, the activity record and the resume flag share it.
const data = new Map<string, string>();
const storage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value); },
  removeItem: (key: string) => { data.delete(key); },
  keys: () => [...data.keys()],
};
(globalThis as { localStorage?: unknown }).localStorage = storage;
const store = storage as ResumeStore & { keys(): string[] };

const MIN = 60_000;
const state = { view: 'director', live: true, released: [0] } as unknown as BroadcasterSessionState;
const snap = (t: number) => ({ t } as unknown as GameSnapshot);
const setup = {} as SetupOptions;
const record = (id: string, seed: string, savedAt: number): SaveRecord => ({
  id, name: 'Night', savedAt, auto: false, clock: '8:30 PM', turn: null, points: 0, calls: 0, mode: 'live', seed, setup, snapshot: snap(150),
});
const standaloneMeta: BroadcastMeta = { state, url: '/?broadcaster=BCR-A&chambers=psgh', primaries: false };

async function main() {
  // Named saves: one per night, overwritten by Save; "Save as new copy" makes another. Archives never collide.
  eq(namedSaveId('BCR-A'), 'broadcast-BCR-A', 'a night has one named save id');
  eq(namedSaveId('BCR-A'), namedSaveId('BCR-A'), 'the named save id is stable, so Save overwrites it');
  ok(newNamedSaveId('BCR-A', 1_000 * MIN) !== namedSaveId('BCR-A'), 'a save as new copy gets its own id');
  ok(newNamedSaveId('BCR-A', 1_000 * MIN) !== newNamedSaveId('BCR-A', 1_001 * MIN), 'copies saved at different times get different ids');
  eq(autoCycleId('CYC1'), 'auto-cycle-CYC1', 'a produced cycle has one autosave id');
  ok(archiveSaveId('BCR-A', 1_000 * MIN) !== archiveSaveId('BCR-A', 1_001 * MIN), 'archives of different autosaves do not collide');
  ok(!isInternalSave(namedSaveId('BCR-A')) && !isInternalSave(autoCycleId('CYC1')), 'broadcast saves are listed, not hidden');
  ok(isInternalSave(RESUME_SAVE_ID), 'the pre-install save stays hidden');

  // Default names come from the mode and the clock.
  eq(defaultBroadcastName({ stage: 'Election night', clock: '8:30 PM', cycle: false }), 'Election night · 8:30 PM', 'a night is named by its stage and clock');
  eq(defaultBroadcastName({ stage: 'Primaries', clock: 'Jan 5', cycle: true }), 'Full cycle · Primaries · Jan 5', 'a cycle is named with its stage');

  // The save manager's type column.
  eq(broadcastTypeLabel({ broadcast: standaloneMeta, cycle: false }), 'Broadcast · Election night', 'a standalone night is a broadcast');
  eq(broadcastTypeLabel({ broadcast: { ...standaloneMeta, primaries: true }, cycle: false }), 'Broadcast · Primaries', 'a primary night is labelled as one');
  eq(broadcastTypeLabel({ broadcast: { state, primaries: true, stage: { seed: 'STG', clock: 'Jan 5', label: 'Primaries' } }, cycle: true }), 'Full cycle · Primaries', 'a broadcast cycle names its stage');
  eq(broadcastTypeLabel({ cycle: false }), 'Solo desk', 'a desk save is labelled as a solo desk');

  // A named save of a produced cycle keeps the stage's snapshot next to the cycle's.
  const cycleRec = buildBroadcastRecord({ ...record('auto-cycle-CYC1', 'CYC1', 2_000 * MIN), cycle: true }, { state, primaries: true, stage: { seed: 'STG', clock: 'Jan 5', label: 'Primaries' } }, snap(200));
  ok(cycleRec.broadcast?.stage?.seed === 'STG' && cycleRec.stage !== undefined, 'a cycle record keeps its stage and the stage snapshot');
  const standaloneRec = buildBroadcastRecord(record(namedSaveId('BCR-A'), 'BCR-A', 1_000 * MIN), standaloneMeta);
  ok(standaloneRec.broadcast?.url === standaloneMeta.url && !('stage' in standaloneRec), 'a standalone record keeps its URL and no stage');

  // Resuming reads the working session back out of a save: a cycle's stage, or a standalone night.
  const working = workingSessionFor(standaloneRec)!;
  eq(working.seed, 'BCR-A', 'a standalone save resumes its own seed');
  eq(working.savedAt, 1_000 * MIN, 'a resumed session keeps its saved time');
  eq(working.url, standaloneMeta.url, 'a resumed session keeps the URL it reopens at');
  eq((working.snapshot as unknown as { t: number }).t, 150, 'a standalone save resumes its own game');
  const stageWorking = workingSessionFor(cycleRec)!;
  eq(stageWorking.seed, 'STG', 'a cycle save resumes its open stage session');
  eq((stageWorking.snapshot as unknown as { t: number }).t, 200, 'a cycle save resumes the stage game, not the cycle');
  eq(workingSessionFor(record('x', 'X', 1)), null, 'a desk save has no broadcast session to resume');

  // An autosave turned into a save for the list keeps everything it needs.
  const saved = saveSession({ seed: 'BCR-A', clock: '9:45 PM', snapshot: snap(300), state, url: standaloneMeta.url, primaries: false }, 1_500 * MIN);
  ok(saved, 'the autosave writes');
  const archived = sessionAsRecord(loadSession('BCR-A')!, archiveSaveId('BCR-A', 1_500 * MIN), 'Autosave before resume', true);
  eq(archived.auto, true, 'an archived autosave is an autosave');
  eq(archived.broadcast?.url, standaloneMeta.url, 'an archived autosave keeps its URL');
  eq(archived.savedAt, 1_500 * MIN, 'an archived autosave keeps its time');

  // The save manager lists the broadcaster sessions in this browser, newest first, and hides stage sessions of a cycle.
  saveSession({ seed: 'BCR-B', clock: '7:00 PM', snapshot: snap(90), state, url: '/?broadcaster=BCR-B', primaries: true }, 900 * MIN);
  saveSession({ seed: 'STG', clock: 'Jan 5', snapshot: snap(200), state, cycleSeed: 'CYC1' } as Parameters<typeof saveSession>[0], 2_000 * MIN);
  store.setItem('decision-desk:resume-after-update', '{"version":1}');
  const rows = sessionRows(store);
  eq(rows.length, 2, 'the list shows each standalone broadcast session and no cycle stage session');
  eq(rows[0].seed, 'BCR-A', 'the newest session is listed first');
  eq(rows[1].seed, 'BCR-B', 'the older session follows');
  eq(rows[0].name, 'Autosave · Election night', 'a session with no name is named by its stage');
  eq(rows[1].name, 'Autosave · Primaries', 'a primary session is named as one');
  eq(rows[0].url, standaloneMeta.url, 'a listed session keeps the URL it resumes at');
  ok(SESSION_PREFIX.length > 0 && data.has(SESSION_PREFIX + 'BCR-A'), 'sessions are stored under their own prefix');

  // Renaming changes the name the list shows, and only for a session that exists.
  eq(renameSessionIn(store, 'BCR-A', 'Night one'), true, 'a session can be renamed');
  eq(sessionRows(store)[0].name, 'Night one', 'the renamed session shows its new name');
  eq(renameSessionIn(store, 'NOPE', 'x'), false, 'renaming a missing session does nothing');

  // #69: leaving the control room keeps the night. Only the pointer to the open activity is dropped.
  recordActivity({ kind: 'control-room', seed: 'BCR-A', url: standaloneMeta.url! }, store);
  leaveControlRoom('BCR-A', store);
  ok(loadSession('BCR-A') !== null, 'leaving keeps the night in progress');
  eq(loadActivity(store), null, 'leaving drops the open control-room activity');
  recordActivity({ kind: 'desk', seed: 'DESK1', playMode: 'live' }, store);
  leaveControlRoom('BCR-A', store);
  eq(loadActivity(store)?.kind, 'desk', 'leaving one control room never drops another activity');

  // Start over is the only explicit way a control room's night is removed here.
  recordActivity({ kind: 'control-room', seed: 'BCR-A', url: standaloneMeta.url! }, store);
  startOverControlRoom('BCR-A', store);
  eq(loadSession('BCR-A'), null, 'start over removes the night');
  eq(loadActivity(store)?.kind, 'desk', 'start over drops only its own control-room activity');
  eq(ACTIVITY_KEY.length > 0, true, 'the activity key is the shared one');
  clearSession('BCR-B');

  console.log(`broadcast saves: ${checks} checks passed`);
}

main().catch((error) => { console.error(error); process.exit(1); });
