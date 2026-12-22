// Save and resume across an in-app desktop update: the current activity record, the pre-install save, the one-shot
// "resume after update" flag and the restore decisions. Runs without a browser: storage is a plain Map.
import {
  ACTIVITY_KEY,
  RESUME_KEY,
  RESUME_SAVE_ID,
  cancelResumeAfterUpdate,
  clearActivity,
  deskRestoreProblem,
  loadActivity,
  recordActivity,
  registerSaver,
  restoreUrl,
  saveForUpdate,
  stageResumeAfterUpdate,
  stripResumedParam,
  takeResumeAfterUpdate,
  type Activity,
  armStageResume,
  consumeStageResume,
  isStageResumeArmed,
  stageSessionAgrees,
  sessionDue,
  type ResumeStore,
} from '../src/ui/resume-after-update';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };
const same = (actual: unknown, expected: unknown, message: string) => { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };

const memory = (): ResumeStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
};

// The activity each mode records: solo desk (turn and live, cycle, station, primary all share one kind), the
// control room, a crew room and a multiplayer room.
const MODES: Activity[] = [
  { kind: 'desk', seed: 'ALPHA1', playMode: 'turn' },
  { kind: 'desk', seed: 'BRAVO2', playMode: 'live' },
  { kind: 'control-room', seed: 'CHARLIE3', url: '/?broadcaster=CHARLIE3&chambers=ps' },
  { kind: 'broadcast-room', code: 'DELTA4' },
  { kind: 'room', code: 'ECHO5', name: 'Alex' },
];

async function main() {
  // Record, pre-install save, flag and restore round-trip for every mode.
  for (const activity of MODES) {
    const store = memory();
    recordActivity(activity, store);
    same(loadActivity(store), activity, `${activity.kind} is recorded as the current activity`);
    registerSaver(activity.kind, () => true);
    const staged = await stageResumeAfterUpdate(store);
    eq(staged.ok, true, `${activity.kind} stages for update when the save succeeds`);
    ok(store.data.has(RESUME_KEY), `${activity.kind} sets the resume flag`);
    same(takeResumeAfterUpdate(store), activity, `${activity.kind} comes back after the restart`);
  }

  // A failed save blocks the install: no flag, and the activity is kept so the player can retry.
  for (const failing of [() => false, () => { throw new Error('quota'); }, async () => { throw new Error('quota'); }]) {
    const store = memory();
    recordActivity(MODES[0], store);
    const off = registerSaver('desk', failing);
    const staged = await stageResumeAfterUpdate(store);
    eq(staged.ok, false, 'a failed pre-install save blocks the install');
    ok(typeof (staged as { reason?: string }).reason === 'string' && (staged as { reason: string }).reason.length > 0, 'a blocked install says why');
    ok(!store.data.has(RESUME_KEY), 'a blocked install leaves no resume flag');
    same(loadActivity(store), MODES[0], 'a blocked install keeps the current activity');
    off();
  }

  // The flag is one-shot: the first take consumes it, the second finds nothing.
  {
    const store = memory();
    recordActivity(MODES[1], store);
    registerSaver('desk', () => true);
    await stageResumeAfterUpdate(store);
    same(takeResumeAfterUpdate(store), MODES[1], 'the first launch takes the flag');
    eq(takeResumeAfterUpdate(store), null, 'the flag is gone after one use');
    ok(!store.data.has(RESUME_KEY), 'the flag key is removed');
  }

  // A failed or cancelled install removes the flag and changes nothing else.
  {
    const store = memory();
    recordActivity(MODES[2], store);
    registerSaver('control-room', () => true);
    await stageResumeAfterUpdate(store);
    cancelResumeAfterUpdate(store);
    eq(takeResumeAfterUpdate(store), null, 'a cancelled install leaves no flag');
    same(loadActivity(store), MODES[2], 'a cancelled install keeps the activity');
  }

  // No activity means a plain install: no flag, nothing to restore.
  {
    const store = memory();
    const staged = await stageResumeAfterUpdate(store);
    eq(staged.ok, true, 'with nothing open the install is not blocked');
    eq(takeResumeAfterUpdate(store), null, 'with nothing open there is nothing to restore');
  }

  // A stale desk activity (no night in memory) is dropped instead of blocking the install.
  {
    const store = memory();
    recordActivity(MODES[0], store);
    const staged = await stageResumeAfterUpdate(store, (activity) => saveForUpdate(activity, store, () => undefined));
    eq(staged.ok, true, 'a desk activity with no night open does not block the install');
    eq(takeResumeAfterUpdate(store), null, 'a stale desk activity is not resumed');
    eq(loadActivity(store), null, 'a stale desk activity is cleared');
  }

  // Control room without a live saver falls back to its saved session on this browser.
  {
    const store = memory();
    recordActivity(MODES[2], store);
    const noSession = await saveForUpdate(MODES[2], store, () => undefined, () => false);
    // A control room that never went on air has no session. Nothing is lost by installing, and it reopens from its URL.
    eq(noSession, true, 'an unmounted control room with no saved session (not yet on air) can install');
    const withSession = await saveForUpdate(MODES[2], store, () => undefined, () => true);
    eq(withSession, true, 'an unmounted control room with a saved session can install');
  }

  // Clearing: a finished or abandoned night drops its activity, but only its own kind.
  {
    const store = memory();
    recordActivity(MODES[0], store);
    recordActivity(MODES[4], store);
    clearActivity('desk', store);
    same(loadActivity(store), MODES[4], 'clearing the desk leaves the room activity alone');
    clearActivity('room', store);
    eq(loadActivity(store), null, 'clearing the room empties the activity');
  }

  // A corrupt activity or flag is ignored rather than resumed.
  {
    const store = memory();
    store.data.set(ACTIVITY_KEY, '{not json');
    eq(loadActivity(store), null, 'a corrupt activity record is ignored');
    store.data.set(RESUME_KEY, JSON.stringify({ version: 99, activity: MODES[0] }));
    eq(takeResumeAfterUpdate(store), null, 'a flag from another version is ignored');
  }

  // Restore URLs: the control room reopens with resumed=1, and that marker is removed after it is read.
  eq(restoreUrl('/?broadcaster=CHARLIE3&chambers=ps'), '/?broadcaster=CHARLIE3&chambers=ps&resumed=1', 'restore adds the resumed marker');
  eq(stripResumedParam('?broadcaster=CHARLIE3&resumed=1&chambers=ps'), '?broadcaster=CHARLIE3&chambers=ps', 'the marker is stripped and the rest kept');
  eq(stripResumedParam('?broadcaster=CHARLIE3'), '?broadcaster=CHARLIE3', 'no marker, no change');

  const DESK: Extract<Activity, { kind: 'desk' }> = { kind: 'desk', seed: 'ALPHA1', playMode: 'turn' };
  // Save that cannot load: a missing or different night shows a message and the save is kept (never deleted here).
  ok(deskRestoreProblem(DESK, null) !== null, 'a missing save gives a message');
  ok(deskRestoreProblem(DESK, { seed: 'OTHER' }) !== null, 'a save for another night gives a message');
  eq(deskRestoreProblem(DESK, { seed: 'ALPHA1' }), null, 'a matching save restores');

  // A produced cycle: its cycle save and the open stage's broadcaster session are saved together, and either failing
  // blocks the install.
  {
    const CYCLE: Activity = { kind: 'desk', seed: 'CYCLE1', playMode: 'turn' };
    const bothOk = memory();
    recordActivity(CYCLE, bothOk);
    const offDesk = registerSaver('desk', () => true);
    const offStage = registerSaver('control-room', () => true);
    eq((await stageResumeAfterUpdate(bothOk)).ok, true, 'a produced cycle stages when the cycle and the stage session both save');
    ok(bothOk.data.has(RESUME_KEY), 'a produced cycle sets the flag once both are saved');
    offStage();
    const sessionFails = memory();
    recordActivity(CYCLE, sessionFails);
    const stageFail = registerSaver('control-room', () => false);
    eq((await stageResumeAfterUpdate(sessionFails)).ok, false, 'a failed stage session save blocks the install');
    ok(!sessionFails.data.has(RESUME_KEY), 'a blocked produced cycle leaves no flag');
    stageFail();
    const cycleFails = memory();
    recordActivity(CYCLE, cycleFails);
    const throwing = registerSaver('control-room', () => true);
    const cycleOff = registerSaver('desk', async () => { throw new Error('quota'); });
    eq((await stageResumeAfterUpdate(cycleFails)).ok, false, 'a failed cycle save blocks the install even when the session saved');
    cycleOff();
    throwing();
    offDesk();
  }

  // Produced stages resume their session only after an update restore, and only once.
  eq(isStageResumeArmed('CYCLE1'), false, 'a normal load of a cycle does not arm a stage session');
  armStageResume('CYCLE1');
  ok(isStageResumeArmed('CYCLE1'), 'an update restore arms the produced stage');
  ok(!isStageResumeArmed('OTHER'), 'arming is per cycle');
  consumeStageResume('CYCLE1');
  eq(isStageResumeArmed('CYCLE1'), false, 'the first stage to mount consumes the arming');
  consumeStageResume('CYCLE1');
  eq(isStageResumeArmed('CYCLE1'), false, 'consuming again does nothing');

  // The session and the restored cycle must agree on the sim clock before the session is used.
  ok(stageSessionAgrees({ v: 1, t: 120 } as never, 120), 'a session at the same sim minute as the cycle agrees');
  eq(stageSessionAgrees({ v: 1, t: 121 } as never, 120), false, 'a session at another minute does not');
  eq(stageSessionAgrees({ v: 1 } as never, 120), false, 'a session with no clock does not');

  // An update restarts the app, so it must write the session even before the night is on air: prep would be lost.
  eq(sessionDue(-1, 'timer'), false, 'the timer leaves an unstarted night unsaved');
  eq(sessionDue(-1, 'update'), true, 'an update saves a night that is not on air yet');
  eq(sessionDue(10, 'update'), true, 'an update saves a night in progress');

  // The reserved save id is what the pre-install save writes to.
  eq(RESUME_SAVE_ID, 'resume-after-update', 'the pre-install save has a fixed id');

  console.log(`resume after update: ${checks} checks passed`);
}

main().catch((error) => { console.error(error); process.exit(1); });
