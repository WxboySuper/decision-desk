import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Desk } from '../App';
import { PrimaryDesk } from '../PrimaryDesk';
import { CycleDesk } from '../CycleDesk';
import type { MpCtx } from '../store';
import type { MpClient } from './client';
import { buildMpCycle, buildMpGame, currentCycleGame, replayCycleLog, replayLog } from './replay';
import { buildSharedTurnReport, captureSubmittedResults, hasSharedReportDecisions, replaySharedCycleReports, replaySharedReports, type SharedTurnReport } from './shared-report';
import { loadStaged, saveStaged } from './session';
import { buildTurnRecap, captureTurnRecapStart } from '../turn-recap';
import { TOO_CLOSE_CALL } from '../../sim/types';
import { buildElectionBulletin, captureElectionBulletinStart, publiclyCalledContestIds } from '../election-bulletins';

/** Builds the shared deterministic game, replays resolved turns, stages/locks calls. */
export function MpGame({ client, onLeave }: { client: MpClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion);
  const s = client.state;
  // A spectator has no network of their own: every player is a rival, and they never call or hold up a turn.
  const spectating = s.spectating;
  const me = spectating && s.you ? { id: s.you, name: `Room ${client.code}`, connected: true, host: false } : s.players.find((p) => p.id === s.you);
  const others = useMemo(() => s.players.filter((p) => p.id !== s.you), [s.players, s.you]);

  // Build the game only once we hold the complete history, and replay all of it BEFORE the first paint. A player who
  // refreshes (or comes back after a deploy) therefore lands exactly where everyone else is, with no flash of old turns.
  const rt = useMemo(() => {
    const o = s.options;
    if (!o || !me || !s.synced) return null;
    // A cycle room is one linear turn log: it plays on the primary game, then on the general night.
    const cycle = o.cycle ? buildMpCycle(o, me, others) : null;
    const root = cycle ? cycle.primary : buildMpGame(o, me, others);
    const live = () => cycle ? currentCycleGame(cycle) : root;
    const reports = new Map<number, SharedTurnReport>();
    const latest = Math.max(0, ...s.log.map(entry => entry.turn));
    // Keep the latest public report for an active barrier after reconnect, but do not
    // autoplay history. Progress can arrive one message after the history snapshot.
    let callResults: ReturnType<typeof captureSubmittedResults> | undefined;
    let recapStart: ReturnType<typeof captureTurnRecapStart> | undefined;
    let bulletinStart: ReturnType<typeof captureElectionBulletinStart> | undefined;
    const onResolution = (entry: Parameters<Parameters<typeof replayLog>[7] & {}>[0], fromT: number) => {
      const game = live();
      if (entry.turn === latest) reports.set(entry.turn, buildSharedTurnReport(game, entry, fromT, s.you, s.players, callResults, recapStart ? buildTurnRecap(game, recapStart) : undefined, bulletinStart ? buildElectionBulletin(game, bulletinStart, publiclyCalledContestIds(game)) : undefined));
    };
    const onBefore = (entry: Parameters<Parameters<typeof replayLog>[7] & {}>[0]) => {
      const game = live();
      if (entry.turn === latest) {
        callResults = captureSubmittedResults(game, entry);
        recapStart = captureTurnRecapStart(game);
        bulletinStart = captureElectionBulletinStart(game);
      }
    };
    const applied = { n: cycle ? replayCycleLog(cycle, s.log, 0, s.you, others, undefined, onResolution, onBefore) : replayLog(root, s.log, 0, s.you, others, undefined, onResolution, onBefore) };
    return { game: root, cycle, applied, reports, liveReports: new Set<number>() };
    // the scenario is fixed once the room starts; later turns are applied incrementally below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.options?.seed, s.options?.generationVersion, s.options?.houseGeographyVersion, me?.id, s.synced]);
  const cycle = rt?.cycle ?? null;
  const game = rt ? cycle ? currentCycleGame(cycle) : rt.game : null;

  const [staged, setStaged] = useState<Map<string, number>>(new Map());
  const [, force] = useState(0);
  const [legacyReports, setLegacyReports] = useState<SharedTurnReport[]>([]);

  // Apply every newly resolved turn (in order) to our local copy of the sim.
  useEffect(() => {
    if (!rt) return;
    const before = rt.applied.n;
    const resolved = rt.cycle ? replaySharedCycleReports(rt.cycle, s.log, rt.applied.n, s.you, s.players, client.liveResolvedTurns) : replaySharedReports(rt.game, s.log, rt.applied.n, s.you, s.players, client.liveResolvedTurns);
    rt.applied.n = resolved.applied;
    for (const report of resolved.snapshots) rt.reports.set(report.turn, report);
    for (const report of resolved.reports) rt.liveReports.add(report.turn);
    if (rt.applied.n !== before) {
      if (!s.options?.collectiveReports && resolved.reports.length) setLegacyReports(previous => [...previous, ...resolved.reports.filter(hasSharedReportDecisions)]);
      setStaged(new Map());
      force((n) => n + 1);
    }
  }, [s.log, rt, others, s.players, s.you, s.options?.collectiveReports, client]);

  // Server turn numbers keep counting across a cycle's stages; each Game restarts its own count.
  const turn = cycle && rt ? rt.applied.n + 1 : game?.turn ?? 1;
  const progress = s.progress && s.progress.turn === turn ? s.progress : null;
  const reportPhase = progress?.report ?? null;
  const sharedReport = s.options?.collectiveReports ? reportPhase ? rt?.reports.get(reportPhase.turn) : undefined : legacyReports[0];
  const locked = !!reportPhase || !!progress && progress.submitted.includes(s.you ?? '');
  // Includes players who dropped off: the server holds the turn for them briefly in case they are just refreshing.
  const waitingFor = progress ? s.players.filter((p) => !progress.submitted.includes(p.id)).map((p) => (p.connected ? p.name : `${p.name} (reconnecting)`)) : [];

  // Calls you have staged survive a refresh: restore them for this turn once we are in step with the server...
  const loadedTurn = useRef<number | null>(null);
  useEffect(() => {
    if (!game || !s.you || !progress || loadedTurn.current === turn) return;
    loadedTurn.current = turn;
    const saved = loadStaged(client.code, s.you, turn)?.filter(call => call.cand !== TOO_CLOSE_CALL || s.options?.tooCloseProjections && !s.options.primary);
    setStaged(new Map((saved ?? []).map((c) => [c.contestId, c.cand] as const)));
  }, [game, s.you, progress, turn, client.code]);
  // ...and are written back whenever they change (never before the restore above has run for this turn).
  useEffect(() => {
    if (!game || !s.you || loadedTurn.current !== turn) return;
    saveStaged(client.code, s.you, turn, [...staged].map(([contestId, cand]) => ({ contestId, cand })));
  }, [staged, game, s.you, turn, client.code]);

  // when a timed turn is about to expire, submit whatever is staged
  const stagedRef = useRef(staged);
  stagedRef.current = staged;
  useEffect(() => {
    if (!progress?.deadline || locked || !game) return;
    const ms = progress.deadline - Date.now() - 1500;
    const h = setTimeout(() => {
      client.submitTimedTurn(turn, [...stagedRef.current].map(([contestId, cand]) => ({ contestId, cand })), game.scenario.primary?.config.version);
    }, Math.max(0, ms));
    return () => clearTimeout(h);
  }, [progress?.deadline, locked, game, turn, client]);

  if (!game) return <div className="geoload">{s.connected ? 'Rejoining the night…' : 'Reconnecting…'}</div>;

  const mp: MpCtx = {
    sharedReport,
    sharedReportPending: !!reportPhase && !sharedReport || !!rt && s.log.some(entry => entry.turn > rt.applied.n) || !!s.options?.collectiveReports && !progress && !!rt?.liveReports.has(rt.applied.n),
    sharedReportAutoplay: !!sharedReport && !!rt?.liveReports.has(sharedReport.turn),
    report: reportPhase,
    readyForNextTurn: () => {
      if (spectating) return;
      if (reportPhase) client.reportReady(reportPhase.turn);
      else setLegacyReports(previous => previous.slice(1));
    },
    spectating,
    you: s.you ?? '',
    code: client.code,
    players: s.players,
    staged,
    tooCloseProjections: s.options?.tooCloseProjections === true && !s.options.primary,
    stage: (id, cand) => !locked && (cand !== TOO_CLOSE_CALL || s.options?.tooCloseProjections && !s.options.primary) && setStaged((m) => new Map(m).set(id, cand)),
    unstage: (id) =>
      !locked &&
      setStaged((m) => {
        const n = new Map(m);
        n.delete(id);
        return n;
      }),
    locked,
    lockIn: () => {
      if (spectating) return;
      if (reportPhase || game.isFinished()) return;
      if (progress?.submitted.includes(s.you ?? '')) client.advanceVote(turn, false);
      else client.submit(turn, [...staged].map(([contestId, cand]) => ({ contestId, cand })));
    },
    readyForNextVote: (skipCalledRaces = false) => {
      if (spectating) return;
      if (reportPhase || game.isFinished()) return;
      if (progress?.submitted.includes(s.you ?? '')) client.advanceVote(turn, true, skipCalledRaces);
      else client.submit(turn, [...staged].map(([contestId, cand]) => ({ contestId, cand })), true, skipCalledRaces);
    },
    waitingFor,
    submitted: progress?.submitted ?? [],
    skipVotes: progress?.skipVotes ?? [],
    skipCalledVotes: progress?.skipCalledVotes ?? [],
    turn,
    graceUntil: progress?.graceUntil ?? null,
    deadline: progress?.deadline ?? null,
    connected: s.connected,
    leave: () => {
      client.close(true);
      onLeave();
    },
  };
  if (cycle) return <CycleDesk key={s.options!.seed} cycle={cycle} onNew={mp.leave} onLoadSave={() => undefined} mp={mp} renderGeneral={(g, onNew) => <Desk key={s.options!.seed + ':general'} game={g} onNew={onNew} mp={mp}/>}/>;
  if (game.scenario.primary) return <PrimaryDesk key={s.options!.seed} game={game} onNew={mp.leave} mp={mp}/>;
  return <Desk key={s.options!.seed} game={game} onNew={mp.leave} mp={mp} />;
}
