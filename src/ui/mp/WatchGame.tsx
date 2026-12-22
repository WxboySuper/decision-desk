import { useMemo, useRef, useSyncExternalStore } from 'react';
import { generationForRoom } from '../../shared/protocol';
import { Game } from '../../sim/engine';
import { generateScenario } from '../../sim/generate';
import { ObserverDesk } from '../ObserverDesk';
import type { PartyControls } from '../observer-party';
import type { MpClient } from './client';

/** A watch-party viewer: the room builds one seeded observer night, the server owns its clock, and this
 *  browser's sim chases that clock. Late joiners and refreshes catch up silently, without replaying graphics. */
export function WatchGame({ client, onLeave }: { client: MpClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion);
  const s = client.state;
  const o = s.options;
  const me = s.players.find(p => p.id === s.you);
  const watch = client.watch;
  const ready = !!o?.watch && !!me && s.synced && !!watch;

  const game = useMemo(() => {
    if (!ready || !o?.watch) return null;
    const g = new Game(generateScenario({
      generationVersion: generationForRoom(o),
      difficulty: o.difficulty ?? 'normal',
      houseGeographyVersion: o.houseGeographyVersion ?? 1,
      seed: o.seed,
      modes: o.modes,
      network: 'Watch party',
      assist: 'analyst',
      observer: o.watch.observer,
    }));
    // Catch up to the room's clock without airing the past: consume its events so the director starts clean.
    g.fastForward(client.watchTargetT());
    g.observerEvents(0);
    g.observerEvents();
    return g;
    // the scenario is fixed once the party starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, o?.seed, o?.generationVersion, o?.houseGeographyVersion, JSON.stringify(o?.modes), JSON.stringify(o?.watch)]);

  const clientRef = useRef(client);
  clientRef.current = client;
  const party: PartyControls | undefined = useMemo(() => {
    if (!watch) return undefined;
    return {
      isHost: !!me?.host,
      playing: watch.playing,
      speedIdx: watch.speedIdx,
      votes: watch.votes ? { playing: watch.votes.playing, count: watch.votes.count, needed: watch.votes.needed } : null,
      viewers: s.players.filter(p => p.connected).length,
      targetT: () => clientRef.current.watchTargetT(),
      setPlaying: (playing: boolean) => clientRef.current.watchPlay(playing),
      setSpeed: (idx: number) => clientRef.current.watchSpeed(idx),
      hold: (t: number) => clientRef.current.watchHold(t),
      release: (t: number) => clientRef.current.watchRelease(t),
    };
  }, [watch, me?.host, s.players]);

  if (!game || !party) return <div className="geoload">Tuning in…</div>;
  return <ObserverDesk game={game} party={party} onNew={() => { client.close(true); onLeave(); }} />;
}
