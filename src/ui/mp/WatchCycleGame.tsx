import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { generationForRoom } from '../../shared/protocol';
import { CycleGame } from '../../sim/cycle-game';
import { buildCycleTimeline, type CycleTimeline, type CycleTimelinePlace } from '../../sim/cycle-timeline';
import type { Game } from '../../sim/engine';
import { ConventionBroadcast } from '../ConventionBroadcast';
import { CycleRecap, ObserverCycleFrame } from '../CycleDesk';
import { ObserverDesk } from '../ObserverDesk';
import { ObserverPrimaryDesk } from '../ObserverPrimaryDesk';
import type { PartyControls } from '../observer-party';
import type { MpClient } from './client';

/** Drop the events a catch-up produced: a late joiner should not replay graphics the room already aired. */
function settle(game: Game) {
  game.observerEvents(0);
  game.observerEvents();
}

/** Walks the local cycle to the stage the room's clock is in. Everything is derived from the clock, so every viewer lands on the same screen. */
function reconcile(cycle: CycleGame, place: CycleTimelinePlace) {
  if (place.stage === 'primaries') return;
  if (cycle.stage === 'primaries') {
    cycle.primary.finishAll();
    settle(cycle.primary);
    cycle.beginConventions();
  }
  if (place.stage === 'convention') {
    while (cycle.stage === 'convention' && cycle.conventionIndex < place.index) cycle.nextConvention();
    return;
  }
  while (cycle.stage === 'convention') cycle.nextConvention();
  if (place.stage === 'recap') return;
  if (cycle.stage === 'recap') cycle.startGeneral();
}

/** A watch-party viewer for a whole election cycle. The room's clock counts "timeline minutes" and the shared
 *  cycle timeline says which stage that is: primaries, each convention, the recap, then election night. */
export function WatchCycleGame({ client, onLeave }: { client: MpClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion);
  const s = client.state;
  const o = s.options;
  const me = s.players.find(p => p.id === s.you);
  const watch = client.watch;
  const ready = !!o?.watch && !!o.cycle && !!me && s.synced && !!watch;

  const rt = useMemo(() => {
    if (!ready || !o?.watch || !o.cycle) return null;
    const cycle = CycleGame.start({
      cycle: o.cycle, seed: o.seed, modes: { ...o.modes, pres: true }, network: 'Watch party', assist: 'analyst', playMode: 'live',
      difficulty: o.difficulty ?? 'normal', houseGeographyVersion: o.houseGeographyVersion === 3 ? 3 : 2, generationVersion: generationForRoom(o), observer: o.watch.observer,
    });
    const timeline = buildCycleTimeline(cycle.season);
    // Catch up to the room's clock without airing the past.
    const place = timeline.locate(client.watchTargetT());
    if (place.stage === 'primaries') { cycle.primary.fastForward(place.simT); settle(cycle.primary); }
    reconcile(cycle, place);
    if (place.stage === 'general' || place.stage === 'done') {
      const general = cycle.general!;
      general.fastForward(place.stage === 'general' ? place.simT : Infinity);
      settle(general);
    }
    return { cycle, timeline };
    // the cycle is fixed once the party starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, o?.seed, o?.generationVersion, JSON.stringify(o?.modes), JSON.stringify(o?.cycle), JSON.stringify(o?.watch)]);

  // The room's clock moves the stage; poll it a few times a second.
  const [, setPulse] = useState(0);
  useEffect(() => {
    if (!rt) return;
    const timer = window.setInterval(() => {
      reconcile(rt.cycle, rt.timeline.locate(client.watchTargetT()));
      setPulse(n => n + 1);
    }, 250);
    return () => window.clearInterval(timer);
  }, [rt, client]);

  const clientRef = useRef(client);
  clientRef.current = client;
  const viewers = s.players.filter(p => p.connected).length;
  const room = (timeline: CycleTimeline, stage: 'primaries' | 'general'): PartyControls | undefined => {
    if (!watch) return undefined;
    const simAt = () => {
      const place = timeline.locate(clientRef.current.watchTargetT());
      return place.stage === stage ? place.simT : place.stage === 'done' || (stage === 'primaries' && place.stage !== 'primaries') ? Infinity : 0;
    };
    const toTimeline = (t: number) => stage === 'primaries' ? timeline.primaryToTimeline(t) : timeline.generalToTimeline(t);
    return {
      isHost: !!me?.host,
      playing: watch.playing,
      speedIdx: watch.speedIdx,
      votes: watch.votes ? { playing: watch.votes.playing, count: watch.votes.count, needed: watch.votes.needed } : null,
      viewers,
      targetT: simAt,
      setPlaying: (playing: boolean) => clientRef.current.watchPlay(playing),
      setSpeed: (idx: number) => clientRef.current.watchSpeed(idx),
      hold: (t: number) => clientRef.current.watchHold(toTimeline(t)),
      release: (t: number) => clientRef.current.watchRelease(toTimeline(t)),
    };
  };

  if (!rt || !watch) return <div className="geoload">Tuning in…</div>;
  const { cycle, timeline } = rt;
  const leave = () => { client.close(true); onLeave(); };
  const place = timeline.locate(client.watchTargetT());

  if (cycle.stage === 'primaries') {
    return <ObserverPrimaryDesk key="primaries" game={cycle.primary} cycleLabel="ELECTION CYCLE · PRIMARIES" onNew={leave} room={room(timeline, 'primaries')}/>;
  }
  if (cycle.stage === 'convention') {
    const result = cycle.conventions[Math.min(cycle.conventionIndex, cycle.conventions.length - 1)];
    const roster = cycle.season.cycleSeason!.rosters[result.party];
    const progress = place.stage === 'convention' && place.index === cycle.conventionIndex ? place.progress : 0;
    return <ObserverCycleFrame cycle={cycle} label={`CONVENTIONS · ${cycle.conventionIndex + 1} OF ${cycle.conventions.length}`} onNew={leave}>
      <ConventionBroadcast key={result.party} result={result} candidates={roster} year={cycle.season.env.year} onDone={() => undefined} progress={progress}/>
    </ObserverCycleFrame>;
  }
  if (cycle.stage === 'recap') return <CycleRecap cycle={cycle} mp={false} passive onNew={leave} onGeneral={() => undefined}/>;
  const general = cycle.general!;
  return <ObserverDesk key={general.scenario.seed + ':general'} game={general} onNew={leave} party={room(timeline, 'general')}/>;
}
