import { useEffect, useMemo, useRef, useState } from 'react';
import { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { cyclePartyStandings, primaryStandings } from '../sim/primary';
import { PrimaryBroadcast, PrimaryDelegates, primaryClock } from './PrimaryBroadcast';
import { PrimaryNightOpen } from './PrimaryNightOpen';
import { PrimaryNominationProjection, PrimaryStateProjection } from './PrimaryProjection';
import { PrimaryPartyContext, type PrimaryParty } from './primary-party';
import { PrimaryRundown } from './ObserverPrimaryRundown';
import { ObserverPrimaryExplore } from './ObserverPrimaryExplore';
import { graphicCue } from './audio-cues';
import { useObserverAudio, useObserverFeed, useObserverPlaybackKeys } from './observer-hooks';
import { ObserverShell } from './ObserverShell';
import { useStageWipe, useWipeLeave } from './observer-stage';
import { useObserverClock, type PartyControls } from './observer-party';
import { Ctx, useGameVersion, type View } from './store';
import { currentPrimaryNight, NIGHT_OPEN_LEAD_MIN, PRIMARY_LEAD_MIN, primaryNights } from './primary-schedule';

const BEAT_MS = 9_000;
const FIRST_BEAT_MS = 4_000;

/** One graphic waiting for air. The desk never makes the viewer click: every call and nomination airs on its own. */
type Airing =
  | { id: string; kind: 'call'; contestId: string; cand: number }
  | { id: string; kind: 'nomination'; party: PrimaryParty; index: number }
  | { id: string; kind: 'night'; date: string };

const importance = (contest: Contest) => contest.kind === 'PRES' ? Math.max(4, contest.primary?.delegates ?? 4) : contest.kind === 'HOU' ? 3 : 12;

function margin(contest: Contest) {
  const votes = [...contest.votes].sort((a, b) => b - a);
  const total = (votes[0] ?? 0) + (votes[1] ?? 0);
  return total > 0 ? ((votes[0] ?? 0) - (votes[1] ?? 0)) / total : 1;
}

/** The race the main screen should cut to next: open, reporting, biggest and closest first. */
export function pickPrimarySpotlight(game: Game, exclude: ReadonlySet<string>, party?: PrimaryParty): Contest | undefined {
  return game.contests
    .filter(contest => contest.closeT <= game.t && contest.total > 0 && contest.pctIn < 1 && !game.calls.has(contest.id) && !exclude.has(contest.id) && (!party || !contest.primary?.cycle || contest.primary.cycle.party === party))
    .map(contest => ({ contest, score: importance(contest) * (1 - Math.min(1, margin(contest))) * Math.max(0.15, contest.pctIn) }))
    .sort((a, b) => b.score - a.score || a.contest.id.localeCompare(b.contest.id))[0]?.contest;
}

/** How far ahead tonight's races go on air before their polls close. */
export const PRIMARY_UPCOMING_MIN = 180;

/** Tonight's races for the board when no uncalled race is counting: races still counting after a call, else the races
 *  whose polls close next (shown with their field before the first votes). Delegates only air when this is empty. */
export function primaryOnAirRaces(game: Game, party?: PrimaryParty): Contest[] {
  const inParty = (contest: Contest) => !party || !contest.primary?.cycle || contest.primary.cycle.party === party;
  const counting = game.contests
    .filter(contest => contest.closeT <= game.t && contest.pctIn < 1 && inParty(contest))
    .sort((a, b) => importance(b) - importance(a) || a.pctIn - b.pctIn || a.id.localeCompare(b.id));
  if (counting.length) return counting;
  return game.contests
    .filter(contest => contest.closeT > game.t && contest.closeT - game.t <= PRIMARY_UPCOMING_MIN && inParty(contest))
    .sort((a, b) => a.closeT - b.closeT || importance(b) - importance(a) || a.id.localeCompare(b.id));
}

/** The next of tonight's races in rotation, so the board moves rather than parking on one. */
function pickPrimaryCounting(game: Game, current: string | null, party?: PrimaryParty): Contest | undefined {
  const races = primaryOnAirRaces(game, party);
  if (!races.length) return undefined;
  const at = races.findIndex(contest => contest.id === current);
  return races[(at + 1) % races.length];
}

/** Observer mode for the primaries. It shares the election-night broadcast shell (station bug, wipes, chyron, lower-third
 *  rundown, ticker, score) and swaps the stage for the primary results and delegate boards. The desk makes every call. */
export function ObserverPrimaryDesk({ game, onNew, onSeasonDone, cycleLabel, room }: { game: Game; onNew: () => void; onSeasonDone?: () => void; cycleLabel?: string; /** A watch party: the room's clock drives the desk and the host sets the pace. */ room?: PartyControls; }) {
  const version = useGameVersion(game);
  const station = game.scenario.observer!.station;
  const parties = game.scenario.cycleSeason?.parties ?? [];
  const [mode, setMode] = useState<'broadcast' | 'explore' | 'delegates'>('broadcast');
  // Open on tonight's race, never on an empty delegate count.
  const [selected, setSelected] = useState<string | null>(() => {
    for (const side of parties.length ? parties : [undefined]) {
      const pick = pickPrimarySpotlight(game, new Set(), side) ?? pickPrimaryCounting(game, null, side);
      if (pick) return pick.id;
    }
    return null;
  });
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [focus, setFocus] = useState<PrimaryParty | undefined>(parties[0]);
  const [queue, setQueue] = useState<Airing[]>([]);
  const [presented, setPresented] = useState<Airing | null>(null);
  const { recent, banners, pushEvents } = useObserverFeed(game, station.name);
  const seenNominee = useRef<Partial<Record<PrimaryParty, number | null>>>(Object.fromEntries(Object.entries(cyclePartyStandings(game)).map(([party, standing]) => [party, standing?.nominee ?? null])));
  const shown = useRef(new Set<string>());
  const beat = useRef(0);
  const stage = useStageWipe();
  const { wipeTo, isBusy: wipeBusy } = stage;
  const finished = game.isFinished();
  const busy = !!presented || queue.length > 0;

  // In a party the room's clock drives this desk and it holds the room while a graphic is on air.
  const reportBusy = useObserverClock(game, room, () => busy);
  useEffect(() => { reportBusy(busy); });
  // A primary night is long and quiet next to a general: start at 5x unless the viewer already chose a speed.
  useEffect(() => { if (room) return; if (game.speedIdx === 1) game.setSpeed(0); if (!game.isFinished()) game.setPlaying(true); }, [game, room]);

  // The desk's calls and the other networks' headlines become on-air graphics and ticker items.
  useEffect(() => {
    const { events } = game.observerEvents();
    if (!events.length) return;
    pushEvents(events);
    const calls = events.flatMap(e => e.kind === 'deskCall' ? [{ id: e.id, kind: 'call', contestId: e.contestId, cand: e.cand } satisfies Airing] : []);
    if (calls.length) setQueue(prev => [...prev, ...calls]);
  }, [game, version, pushEvents]);
  // Each primary night opens with its card of tonight's states and races, once, in the minutes before the first polls close.
  const openedNights = useRef(new Set<string>());
  useEffect(() => {
    const night = primaryNights(game).find(item => item.closeT > game.t && item.closeT - game.t <= NIGHT_OPEN_LEAD_MIN);
    if (!night || openedNights.current.has(night.date)) return;
    openedNights.current.add(night.date);
    setQueue(prev => [...prev, { id: `night:${night.date}`, kind: 'night', date: night.date }]);
    // The board is already on tonight's biggest race when the card leaves.
    const lead = [...night.contests].sort((x, y) => importance(y) - importance(x) || x.closeT - y.closeT || x.id.localeCompare(y.id))[0];
    if (lead && (!selectedRef.current || !night.contests.some(contest => contest.id === selectedRef.current))) { setSelected(lead.id); const side = lead.primary?.cycle?.party; if (side) setFocus(side); }
  }, [game, version]);
  // A clinched nomination airs its own graphic, once per party.
  useEffect(() => {
    for (const [party, standing] of Object.entries(cyclePartyStandings(game)) as [PrimaryParty, ReturnType<typeof primaryStandings>][]) {
      if (standing.nominee !== null && seenNominee.current[party] == null) {
        seenNominee.current[party] = standing.nominee;
        setQueue(prev => [...prev, { id: `nominee:${party}`, kind: 'nomination', party, index: standing.nominee! }]);
      }
    }
  }, [game, version]);

  // Head of the queue airs after the wipe, and leaves through another.
  useEffect(() => {
    if (presented || !queue.length) return;
    stage.run(queue[0].kind === 'night' ? 'wipe' : 'stinger', () => setPresented(prev => prev ?? queue[0] ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, presented, stage.phase]);
  const leave = useWipeLeave(wipeTo, () => { setQueue(prev => prev.slice(1)); setPresented(null); });

  // Graphics own the clock: pause while anything is on air or queued, resume when the last one clears.
  const wasPlaying = useRef(true);
  useEffect(() => {
    if (room) return;
    if (busy) { if (game.playing) { wasPlaying.current = true; game.setPlaying(false); } return; }
    if (wasPlaying.current && !game.playing && !game.isFinished()) { wasPlaying.current = false; game.setPlaying(true); }
  });

  // The clock jumps from contest night to contest night: when every open count is done, skip to five minutes before the
  // next polls close (the season opens the same way).
  useEffect(() => {
    if (room || busy || finished) return;
    const counting = game.contests.some(contest => contest.closeT <= game.t && contest.pctIn < 1);
    if (counting) return;
    const next = game.contests.filter(contest => contest.closeT > game.t).sort((a, b) => a.closeT - b.closeT)[0];
    if (next && next.closeT - game.t > PRIMARY_LEAD_MIN) game.fastForward(next.closeT - PRIMARY_LEAD_MIN);
  }, [game, version, busy, finished]);

  // Between calls the broadcast keeps moving between tonight's results: closest uncalled race first, then races still
  // counting after a call. The delegate board only airs when no state is counting; it is a primary night first.
  useEffect(() => {
    if (mode !== 'broadcast') return;
    const cut = () => {
      if (busy || !(room ? room.playing : game.playing) || wipeBusy()) return;
      beat.current += 1;
      const party = parties.length > 1 ? parties[beat.current % parties.length] : parties[0];
      const pickFor = (side?: PrimaryParty) => {
        let pick = pickPrimarySpotlight(game, shown.current, side);
        if (!pick && shown.current.size) { shown.current.clear(); pick = pickPrimarySpotlight(game, shown.current, side); }
        return pick ?? pickPrimaryCounting(game, selectedRef.current, side);
      };
      const pick = pickFor(party) ?? (parties.length > 1 ? pickFor(undefined) : undefined);
      if (pick) { shown.current.add(pick.id); const id = pick.id; const side = pick.primary?.cycle?.party; if (id === selectedRef.current) return; wipeTo(() => { setSelected(id); if (side) setFocus(side); }); return; }
      wipeTo(() => { setSelected(null); setFocus(party); });
    };
    const first = window.setTimeout(cut, FIRST_BEAT_MS);
    const timer = window.setInterval(cut, BEAT_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [game, mode, busy, wipeTo, wipeBusy, parties]);
  const callContest = presented?.kind === 'call' ? presented.contestId : null;
  useEffect(() => { if (mode === 'broadcast' && callContest) setSelected(callContest); }, [mode, callContest]);

  // Original score, as on election night.
  const audio = useObserverAudio({
    game,
    duckKey: presented?.id,
    stinger: presented ? {
      key: presented.id,
      cue: graphicCue(game.byId, presented),
    } : null,
  });

  useObserverPlaybackKeys({ game, party: room, disabled: busy });

  const ctx = useMemo(() => ({
    mp: null, game, selected, select: setSelected, view: 'broadcast' as View, setView: () => {}, openReport: () => {}, openSaves: () => {},
  }), [game, selected]);
  const contest = selected ? game.byId.get(selected) : undefined;
  const activeParty = contest?.primary?.cycle?.party ?? focus;
  // The map sits on the state on air, counties and all; a night with one state stays on it between races.
  const tonight = currentPrimaryNight(primaryNights(game, activeParty));
  const onlyState = tonight?.states.length === 1 ? tonight.states[0] : undefined;
  const clock = primaryClock(game);
  const call = presented?.kind === 'call' ? presented : null;

  return <Ctx.Provider value={ctx}><PrimaryPartyContext.Provider value={activeParty}>
    <ObserverShell
      quickSave={false}
      game={game}
      onNew={onNew}
      party={room}
      className="observer-primary"
      onAir={mode === 'broadcast'}
      brandSubtitle={`ELECTION ${game.scenario.env.year} · ${cycleLabel ?? 'PRIMARIES'} · DECISION DESK`}
      clock={clock}
      finished={finished}
      finishedLabel="PRIMARIES COMPLETE"
      busy={busy}
      wipePhase={stage.phase} stinger={stage.kind === 'stinger'}
      musicMuted={audio.musicMuted}
      sfxMuted={audio.sfxMuted}
      onToggleMusic={audio.toggleMusic}
      onToggleSfx={audio.toggleSfx}
      banners={banners}
      recent={recent}
      headerControls={
        <div className="observer-mode" role="group" aria-label="Viewing mode">
          <button type="button" aria-pressed={mode === 'broadcast'} className={mode === 'broadcast' ? 'on' : ''} onClick={() => setMode('broadcast')}>Broadcast</button>
          <button type="button" aria-pressed={mode === 'explore'} className={mode === 'explore' ? 'on' : ''} onClick={() => setMode('explore')} title="Browse the calendar and any contest yourself">Explore</button>
          <button type="button" aria-pressed={mode === 'delegates'} className={mode === 'delegates' ? 'on' : ''} onClick={() => { setMode('delegates'); setSelected(null); }}>Delegates</button>
        </div>
      }
      rundown={<PrimaryRundown game={game} party={activeParty} featured={selected} />}
      finale={finished && !busy && !room ? <div className="observer-finale" role="status"><b>{station.name} · primary season complete</b>{onSeasonDone ? <button type="button" className="btn primary" onClick={onSeasonDone}>On to the conventions →</button> : <button type="button" className="btn primary" onClick={onNew}>Watch another season</button>}</div> : null}
    >
      {mode === 'explore' ? <ObserverPrimaryExplore game={game} selected={selected} select={setSelected}/>
        : mode === 'delegates'
        ? <div className="observer-explore-body"><div className="observer-races primary-workspace">{(parties.length ? parties : [undefined]).map(party => <PrimaryDelegates key={party ?? 'all'} game={game} party={party}/>)}</div></div>
        : <PrimaryBroadcast game={game} contest={contest} stateZoom={contest?.state ?? onlyState}/>}
      {call && <PrimaryStateProjection key={call.id} game={game} call={{ id: call.contestId, index: call.cand, network: station.name }} auto embedded next={leave}/>}
      {presented?.kind === 'night' && <PrimaryNightOpen key={presented.id} game={game} date={presented.date} onClose={leave}/>}
      {presented?.kind === 'nomination' && <PrimaryNominationProjection key={presented.id} game={game} index={presented.index} party={presented.party} embedded onClose={leave}/>}
    </ObserverShell>
  </PrimaryPartyContext.Provider></Ctx.Provider>;
}
