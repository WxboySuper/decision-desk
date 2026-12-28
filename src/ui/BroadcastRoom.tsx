import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Game } from '../sim/engine';
import { roomClockTargetAt } from '../shared/broadcast-clock';
import { randomSeedString } from '../sim/rng';
import { BROADCAST_JOBS, type BroadcastJob, type BroadcastProgramOp, type BroadcastRole } from '../shared/broadcast';
import { broadcastScenario, cycleBroadcastSetup } from '../shared/broadcast-scenario';
import { DEFAULT_ROOM_OPTIONS } from '../shared/protocol';
import { CycleGame, cycleGeneralGameSteps } from '../sim/cycle-game';
import { BroadcastClient, type BroadcastClientState } from './mp/broadcast-client';
import { BroadcasterDesk } from './BroadcasterDesk';
import { Popover } from './BroadcasterParts';
import { SOLO_GENERATION_VERSION } from './lab';
import { cycleOptionsFromParams } from './friends';
import { difficultyParam, recklessParam } from './broadcaster-night';
import { opsForStage, type DeskLink } from './broadcaster-link';
import { ConventionBroadcast } from './ConventionBroadcast';
import { CycleRecap, ObserverCycleFrame } from './CycleDesk';
import { completePrimarySummary, syncCycleStage } from './cycle-room';
import { runInSlices } from './sliced-task';
import { shareUrl } from './desktop';
import { DeskMark } from './DeskMark';
import { OpenInApp } from './DesktopInviteLink';
import { inviteFromLocation } from './desktop-invite';

export function conventionProgress(now: number, startMs: number, durationMs: number): number {
  if (durationMs <= 0) return now < startMs ? 0 : 1;
  return Math.max(0, Math.min(1, (now - startMs) / durationMs));
}

/** A shared broadcast: `/?bcast=CODE`, with `#crew=TOKEN` or `#view=TOKEN` from an invite link. The director's own
 *  credential stays in this browser. `/?bcast=new&seed=…&chambers=…&station=…&color=…&desk=human` creates a room.
 *  `&cycle=1&parties=DR&news=normal` makes it a full cycle room (primaries, then election night). */

const directorKey = (code: string) => `decision-desk:bcast:director:${code}`;
const NAME_KEY = 'decision-desk:bcast:name';
const JOB_LABEL: Record<BroadcastJob, string> = { graphics: 'Graphics', producer: 'Producer', anchor: 'Anchor', desk: 'Decision desk' };
const JOB_HINT: Record<BroadcastJob, string> = {
  graphics: 'Airs calls, banners, the lower third and the crawl',
  producer: 'Pinned graphics, the watchlist and the auto feed',
  anchor: 'Reads the night: what is on screen, the numbers, the latest calls',
  desk: 'Watches the races; makes the calls on a human-desk night',
};

export function readAccess(code: string): { connection: 'crew' | 'viewer'; credential: string } | null {
  const normalized = code.trim().toUpperCase();
  const hash = new URLSearchParams(location.hash.slice(1));
  const viewer = hash.get('view');
  if (viewer) return { connection: 'viewer', credential: viewer };
  const crew = hash.get('crew');
  if (crew) return { connection: 'crew', credential: crew };
  try { const own = localStorage.getItem(directorKey(normalized)); if (own) return { connection: 'crew', credential: own }; } catch { /* none */ }
  if (/^[A-HJ-NP-Z2-9]{5}$/.test(normalized)) return { connection: 'crew', credential: normalized };
  return null;
}

function savedName() { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } }

export function BroadcastRoomRoute({ query }: { query: URLSearchParams }) {
  const raw = (query.get('bcast') ?? '').trim();
  if (raw.toLowerCase() === 'new') return <CreateRoom query={query} />;
  const code = raw.toUpperCase();
  return <JoinRoom key={code} code={code} created={query.get('created') === '1'} />;
}

function CreateRoom({ query }: { query: URLSearchParams }) {
  const [error, setError] = useState('');
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Rooms take seeds of up to 16 capital letters and digits.
    const seed = (query.get('seed') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || randomSeedString().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    const chambers = query.get('chambers') ?? 'psgh';
    const name = query.get('station')?.trim();
    const color = query.get('color')?.trim();
    const cycle = cycleOptionsFromParams(query);
    const reckless = recklessParam(query.get('reckless'));
    const roomOptions = {
      ...DEFAULT_ROOM_OPTIONS(seed),
      generationVersion: SOLO_GENERATION_VERSION as 7,
      difficulty: difficultyParam(query.get('difficulty')) ?? 'normal',
      ...(cycle ? { cycle, turnMinutes: 10 } : {}),
      modes: { pres: cycle ? true : chambers.includes('p'), sen: chambers.includes('s'), gov: chambers.includes('g'), hou: chambers.includes('h') },
    };
    const broadcast = {
      // A cycle crew room uses the AI desk for the primaries in this version.
      version: 1 as const, deskMode: !cycle && query.get('desk') === 'human' ? 'human' as const : 'ai' as const,
      observer: { ...(reckless === false ? {} : { reckless }), ...(name || color ? { station: { ...(name ? { name } : {}), ...(color ? { color: color.startsWith('#') ? color : `#${color}` } : {}) } } : {}) },
    };
    BroadcastClient.create({ name: savedName() || 'Director', broadcast, roomOptions }).then(({ client, credentials }) => {
      client.close();
      try { localStorage.setItem(directorKey(credentials.code), credentials.directorCredential); } catch { /* this tab only */ }
      localStorage.setItem(`dd-bcast-invites:${credentials.code}`, JSON.stringify({ crew: credentials.crewInvite, viewer: credentials.viewerInvite }));
      location.replace(`${location.pathname}?bcast=${encodeURIComponent(credentials.code)}&created=1`);
    }).catch(e => setError(e instanceof Error ? e.message : String(e)));
  }, [query]);
  return <RoomMessage title={error ? 'Could not start the broadcast' : 'Setting up your control room…'} detail={error} />;
}

function RoomMessage({ title, detail, children }: { title: string; detail?: string; children?: React.ReactNode }) {
  return <div className="bcr-resume sc-room-screen mp-standard"><div className="bcr-resume-card" role="status">
    <div className="sc-room-brand"><DeskMark className="desk-mark-room" /><span>DECISION DESK</span></div>
    <h2>{title}</h2>{detail && <p>{detail}</p>}{children}
  </div></div>;
}

export function CrewInviteReady({ code, invites, onOpen }: {
  code: string; invites: { crew: string; viewer: string }; onOpen: () => void;
}) {
  const base = shareUrl(`${location.pathname}?bcast=${encodeURIComponent(code)}`);
  const crewLink = `${base}#crew=${invites.crew}`;
  const viewerLink = `${base}#view=${invites.viewer}`;
  const [copied, setCopied] = useState<'crew' | 'viewer' | ''>('');
  const copy = (which: 'crew' | 'viewer', text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(which); window.setTimeout(() => setCopied(''), 2000); }); };
  return <RoomMessage title="Your crew room is ready" detail={`Share this link with your crew. They can also enter room code ${code} on the start screen.`}>
    <div className="bcr-invite-links">
      <label htmlFor="bcr-crew-invite">Crew invite link</label>
      <div className="bcr-resume-actions">
        <input id="bcr-crew-invite" readOnly value={crewLink} onFocus={e => e.currentTarget.select()}/>
        <button type="button" className="btn primary" onClick={() => copy('crew', crewLink)}>{copied === 'crew' ? 'Copied ✓' : 'Copy crew link'}</button>
      </div>
      <label htmlFor="bcr-viewer-invite">Viewer link</label>
      <div className="bcr-resume-actions">
        <input id="bcr-viewer-invite" readOnly value={viewerLink} onFocus={e => e.currentTarget.select()}/>
        <button type="button" className="btn" onClick={() => copy('viewer', viewerLink)}>{copied === 'viewer' ? 'Copied ✓' : 'Copy viewer link'}</button>
      </div>
    </div>
    <div className="bcr-resume-actions" style={{ marginTop: '1rem' }}>
      <button type="button" className="btn primary" onClick={onOpen}>Open the control room →</button>
    </div>
  </RoomMessage>;
}

function JoinRoom({ code, created = false }: { code: string; created?: boolean }) {
  const access = useMemo(() => readAccess(code), [code]);
  const director = useMemo(() => { try { return localStorage.getItem(directorKey(code)) === access?.credential; } catch { return false; } }, [code, access]);
  const invites = useMemo(() => { try { return JSON.parse(localStorage.getItem(`dd-bcast-invites:${code}`) ?? 'null') as { crew: string; viewer: string } | null; } catch { return null; } }, [code]);
  const locationInvite = useMemo(() => {
    if (created || typeof location === 'undefined') return null;
    try { return inviteFromLocation(location.search, location.hash); } catch { return null; }
  }, [created]);
  const resumable = useMemo(() => {
    if (access?.connection !== 'crew') return false;
    try { return !!(sessionStorage.getItem(`dd-broadcast-${code}`) || localStorage.getItem(`dd-broadcast-${code}`)); } catch { return false; }
  }, [code, access]);
  const [name, setName] = useState(savedName);
  const [ready, setReady] = useState(director || access?.connection === 'viewer' || resumable);
  const [inviteOpen, setInviteOpen] = useState(created && director && !!invites);
  if (inviteOpen && director && invites) {
    return <CrewInviteReady code={code} invites={invites} onOpen={() => {
      try { history.replaceState(null, '', `${location.pathname}?bcast=${encodeURIComponent(code)}`); } catch { /* URL only */ }
      setInviteOpen(false);
    }}/>;
  }
  if (!access) return <RoomMessage title="You need an invite link" detail="Ask the director for a crew or viewer link to this broadcast." />;
  if (!ready) {
    return <RoomMessage title="Join the crew" detail="Your name shows in the crew list.">
      <form className="bcr-resume-actions" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* fine */ } setReady(true); }}>
        <input aria-label="Your name" placeholder="Your name" maxLength={20} value={name} onChange={e => setName(e.target.value)} autoFocus />
        <button type="submit" className="btn primary" disabled={!name.trim()}>Join</button>
      </form>
      {locationInvite && <OpenInApp invite={locationInvite} />}
    </RoomMessage>;
  }
  const connected = <Connected code={code} connection={access.connection} credential={access.credential} name={name.trim() || (director ? 'Director' : 'Viewer')} />;
  if (access.connection !== 'viewer' || !locationInvite) return connected;
  return <>{connected}<OpenInApp invite={locationInvite} corner /></>;
}

function useClient(code: string, connection: 'crew' | 'viewer', credential: string, name: string) {
  const [client] = useState(() => BroadcastClient.join({ code, connection, credential, name }));
  useEffect(() => () => client.close(), [client]);
  const state = useSyncExternalStore(fn => { const off = client.subscribe(fn); return () => { off(); }; }, () => client.getState(), () => client.getState());
  return { client, state };
}

export function StageLoadingOverlay() {
  return <div className="bcr-stage-loading sc-stage-loading" role="status" aria-live="polite" style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--sc-canvas)', color: 'var(--sc-text)', fontFamily: 'var(--sc-font-ui)' }}>
    <span style={{ padding: '0.75rem 1.25rem', borderRadius: '10px', border: '1px solid var(--sc-line-strong)', background: 'var(--sc-surface)', color: 'var(--sc-text)', fontSize: '1rem', fontWeight: 600 }}>Loading next stage...</span>
  </div>;
}

function Connected({ code, connection, credential, name }: { code: string; connection: 'crew' | 'viewer'; credential: string; name: string }) {
  const { client, state } = useClient(code, connection, credential, name);
  const snapshot = state.snapshot;
  const [error, setError] = useState('');
  // One stage per room at a time, built from the room's frozen options (the same in every browser).
  // A cycle room keeps one CycleGame for the whole show: primaries play its primary game, conventions and
  // recap project from the same season, and election night is built from that season during the primaries.
  const options = snapshot?.options;
  const stage = snapshot?.program.stage ?? (options?.cycle ? 'primaries' : 'night');
  const roomKey = options ? JSON.stringify([options.seed, options.broadcast, options.cycle, options.modes, options.generationVersion, options.houseGeographyVersion, options.difficulty]) : '';
  const cycle = useMemo(() => options?.cycle ? CycleGame.start(cycleBroadcastSetup(options)) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomKey]);
  const nightGame = useMemo(() => options && !options.cycle ? new Game(broadcastScenario(options, 'night')) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomKey]);
  const [preparedNight, setPreparedNight] = useState<{ key: string; game: Game } | null>(null);
  // Build election night during the conventions and recap, not during the primaries: keeping a second full game
  // in memory during the primary catch-up loop adds GC pressure to a room that is otherwise playing normally.
  const preloadNight = stage !== 'primaries';
  const nightReady = preparedNight?.key === roomKey;
  useEffect(() => {
    if (!cycle || !options?.cycle || !preloadNight || nightReady) return;
    let cancelled = false;
    const setup = cycleBroadcastSetup(options);
    void runInSlices(cycleGeneralGameSteps(setup, cycle.season), { budgetMs: 8, cancelled: () => cancelled })
      .then(game => { if (!cancelled && game) setPreparedNight({ key: roomKey, game }); })
      .catch(prepareError => console.error('[broadcast] could not prepare election night', prepareError));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycle, roomKey, preloadNight, nightReady]);
  const liveCycle = useMemo(() => {
    if (!cycle) return null;
    if (stage === 'convention' || stage === 'recap') {
      syncCycleStage(cycle, stage);
      completePrimarySummary(cycle.primary);
    }
    return cycle;
  }, [cycle, stage]);
  const game = options?.cycle
    ? stage === 'primaries' ? liveCycle?.primary ?? null
      : stage === 'night' ? (preparedNight?.key === roomKey ? preparedNight.game : null)
      : null
    : nightGame;
  const waitingForNextStage = !!options?.cycle && stage === 'night' && !game;
  const [, setPulse] = useState(0);
  useEffect(() => {
    if (stage !== 'convention') return;
    const timer = window.setInterval(() => setPulse(n => n + 1), 500);
    return () => window.clearInterval(timer);
  }, [stage]);
  const stageOps = useMemo(() => opsForStage(state.ops, stage), [state.ops, stage]);

  const crew = snapshot?.stream === 'crew' ? snapshot.crew : null;
  const role: BroadcastRole = connection === 'viewer' ? 'viewer'
    : crew && state.you === crew.directorId ? 'director'
    : (BROADCAST_JOBS.find(job => crew?.jobs[job] === state.you) ?? 'viewer');
  const unassigned = connection === 'crew' && crew && role === 'viewer';

  const link = useMemo<DeskLink | null>(() => {
    if (!snapshot) return null;
    const clock = snapshot.program.clock;
    return {
      role,
      send: (op: BroadcastProgramOp) => { client.send(op).catch(e => setError(e instanceof Error ? e.message : String(e))); },
      ops: stageOps,
      logReady: state.logReady,
      targetT: () => {
        if (!client.getState().snapshot?.program.clock) return -5;
        return roomClockTargetAt(client.clockSegments(), client.playoutNow()) ?? -5;
      },
      playoutNow: () => client.playoutNow(),
      releasedClosings: () => client.getState().snapshot?.program.clock.releasedClosings ?? [],
      get live() { return client.getState().snapshot?.program.live ?? snapshot.program.live; },
      get playing() { return client.playoutClock()?.playing ?? clock.playing; },
      get speedIdx() { return client.playoutClock()?.speedIdx ?? clock.speedIdx; },
      memberName: id => (client.getState().snapshot?.stream === 'crew' ? (client.getState().snapshot as Extract<BroadcastClientState['snapshot'], { stream: 'crew' }>).crew.members.find(member => member.id === id)?.name : undefined),
    };
  }, [snapshot, stageOps, state.logReady, role, client]);

  useEffect(() => { if (!error) return; const t = window.setTimeout(() => setError(''), 5000); return () => window.clearTimeout(t); }, [error]);
  const restartNotice = state.notice?.kind === 'restart' ? state.notice : null;
  useEffect(() => {
    if (!restartNotice) return;
    const timer = window.setTimeout(() => location.reload(), 1800);
    return () => window.clearTimeout(timer);
  }, [restartNotice]);

  if (state.status === 'error' && !snapshot) return <RoomMessage title="Could not join this broadcast" detail={state.error} />;
  if (!snapshot || !link || ((stage === 'primaries' || stage === 'night') && !game && !waitingForNextStage)) return <RoomMessage title={state.status === 'reconnecting' ? 'Reconnecting…' : 'Tuning in…'} />;
  if (!state.logReady) return <RoomMessage title="Catching up on the broadcast…" />;
  if (waitingForNextStage) return <StageLoadingOverlay/>;

  const bar = <RoomBar code={code} client={client} state={state} role={role} error={error} />;
  if (unassigned) return <PickJob client={client} state={state} bar={bar} />;
  const nextStage = () => link.send({ kind: 'next-stage' });
  const onNew = () => { client.close(); location.assign(location.pathname); };
  if (liveCycle && (stage === 'convention' || stage === 'recap')) return <BroadcastCycleStage cycle={liveCycle} stage={stage} role={role} interlude={snapshot.program.interlude} now={client.playoutNow()} bar={bar} onNext={nextStage} onNew={onNew}/>;
  if (!game) return <RoomMessage title="Tuning in…" />;
  return <BroadcasterDesk key={`${role}:${stage}`} game={game} link={link} roomBar={bar}
    onFinished={stage === 'primaries' ? { label: 'On to the conventions →', run: nextStage } : undefined}
    onNew={onNew} />;
}

export function BroadcastCycleStage({ cycle, stage, role, interlude, now, bar, onNext, onNew }: {
  cycle: CycleGame; stage: 'convention' | 'recap'; role: BroadcastRole;
  interlude: { index: number; startMs: number; durationMs: number } | null; now: number;
  bar: React.ReactNode; onNext: () => void; onNew: () => void;
}) {
  const shared = stage === 'convention'
    ? (() => {
      const result = cycle.conventions[Math.min(interlude?.index ?? cycle.conventionIndex, cycle.conventions.length - 1)];
      const roster = cycle.season.cycleSeason!.rosters[result.party];
      const progress = interlude ? conventionProgress(now, interlude.startMs, interlude.durationMs) : 0;
      return <><ConventionBroadcast key={result.party} result={result} candidates={roster} year={cycle.season.env.year} onDone={() => undefined} progress={progress}/>
        {role === 'director' && <button className="btn ghost" type="button" onClick={onNext}>{(interlude?.index ?? 0) + 1 >= cycle.conventions.length ? 'Skip to the recap' : 'Skip to the next convention'}</button>}</>;
    })()
    : <><CycleRecap cycle={cycle} mp passive frame={false} onNew={onNew} onGeneral={() => undefined}/>
      {role === 'director' ? <button className="btn primary" type="button" onClick={onNext}>On to election night →</button> : <p role="status">Waiting for the director to go on to election night</p>}</>;
  return <><ObserverCycleFrame cycle={cycle} label={stage === 'convention' ? `CONVENTIONS · ${(interlude?.index ?? 0) + 1} OF ${cycle.conventions.length}` : 'CYCLE RECAP'} onNew={onNew} className="bcr-cycle-frame">{shared}</ObserverCycleFrame>{bar}</>;
}
function PickJob({ client, state, bar }: { client: BroadcastClient; state: BroadcastClientState; bar: React.ReactNode }) {
  const crew = state.snapshot?.stream === 'crew' ? state.snapshot.crew : null;
  const nameOf = (id: string | null) => crew?.members.find(member => member.id === id)?.name;
  return <RoomMessage title="Pick your job" detail="Each job has one person. The director can move people around.">
    <ul className="bcr-jobs">{BROADCAST_JOBS.map(job => {
      const holder = crew?.jobs[job] ?? null;
      return <li key={job}>
        <button type="button" className="btn" disabled={holder !== null} onClick={() => { void client.send({ kind: 'claim', job }); }}>
          <b>{JOB_LABEL[job]}</b><small>{holder ? `Taken by ${nameOf(holder) ?? 'someone'}` : JOB_HINT[job]}</small>
        </button>
      </li>;
    })}</ul>
    {bar}
  </RoomMessage>;
}

function RoomBar({ code, client, state, role, error }: { code: string; client: BroadcastClient; state: BroadcastClientState; role: BroadcastRole; error: string }) {
  const snapshot = state.snapshot;
  const crew = snapshot?.stream === 'crew' ? snapshot.crew : null;
  const invites = useMemo(() => { try { return JSON.parse(localStorage.getItem(`dd-bcast-invites:${code}`) ?? 'null') as { crew: string; viewer: string } | null; } catch { return null; } }, [code]);
  const base = shareUrl(`${location.pathname}?bcast=${encodeURIComponent(code)}`);
  const [copied, setCopied] = useState('');
  const copy = (label: string, text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(label); window.setTimeout(() => setCopied(''), 2000); }); };
  const myJob = BROADCAST_JOBS.find(job => crew?.jobs[job] === state.you);
  const status = state.status === 'live' ? null : state.status === 'reconnecting' ? 'Reconnecting…' : state.status;
  const notice = state.notice?.kind === 'restart'
    ? <div className="bcr-restart-notice" role="status" aria-live="assertive">{state.notice.message} Reloading…</div> : null;
  if (role === 'viewer' && !crew) return <>{notice}{status && <div className="bcr-roomstatus" role="status">{status}</div>}</>;
  return <div className="bcr-roombar">
    {notice}
    {status && <span className="bcr-roomstatus" role="status">{status}</span>}
    {error && <span className="bcr-roomerror" role="alert">{error}</span>}
    <Popover label="Crew" trigger={<>👥 {role === 'director' ? 'Director' : myJob ? JOB_LABEL[myJob] : 'Crew'}</>}>
      {() => <div className="bcr-crewpanel">
        <h3>Crew</h3>
        <ul>{crew?.members.map(member => {
          const job = member.id === crew.directorId ? 'Director' : BROADCAST_JOBS.filter(j => crew.jobs[j] === member.id).map(j => JOB_LABEL[j]).join(', ') || 'No job';
          return <li key={member.id} className={member.connected ? '' : 'is-away'}><b>{member.name}</b><span>{job}{member.connected ? '' : ' · away'}</span>
            {role === 'director' && member.id !== crew.directorId && <span className="bcr-crew-actions">
              <select aria-label={`Job for ${member.name}`} value="" onChange={e => { const job = e.target.value as BroadcastJob; if (job) void client.send({ kind: 'assign', job, memberId: member.id }); }}>
                <option value="">Assign…</option>{BROADCAST_JOBS.map(j => <option key={j} value={j}>{JOB_LABEL[j]}</option>)}
              </select>
              <button type="button" className="btn ghost" onClick={() => void client.send({ kind: 'backup-director', memberId: crew.backupDirectorId === member.id ? null : member.id })}>{crew.backupDirectorId === member.id ? 'Backup ✓' : 'Make backup'}</button>
            </span>}
          </li>;
        })}</ul>
        {role === 'director' && <>
          <h3>Invite</h3>
          {invites ? <div className="bcr-invites">
            <button type="button" className="btn" onClick={() => copy('crew', `${base}#crew=${invites.crew}`)}>{copied === 'crew' ? 'Copied ✓' : 'Copy crew link'}</button>
            <button type="button" className="btn" onClick={() => copy('viewer', `${base}#view=${invites.viewer}`)}>{copied === 'viewer' ? 'Copied ✓' : 'Copy viewer link'}</button>
          </div> : <p className="bcr-hint">Invite links are shown in the browser that created the room.</p>}
        </>}
        {role === 'director' && snapshot && !snapshot.program.live && <label className="bcr-deskmode">Decision desk
          <select value={snapshot.options.broadcast.deskMode} onChange={e => void client.send({ kind: 'desk-mode', mode: e.target.value as 'ai' | 'human' })}>
            <option value="ai">AI desk makes the calls</option>
            {!snapshot.options.cycle && <option value="human">A crew member makes the calls</option>}
          </select>
        </label>}
        {myJob && <button type="button" className="btn ghost" onClick={() => void client.send({ kind: 'release', job: myJob })}>Leave this job</button>}
        <p className="bcr-hint">Room {code}</p>
      </div>}
    </Popover>
  </div>;
}
