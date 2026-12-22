import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { buildElectionBulletin, captureCloseRaceSnapshot, captureElectionBulletinStart, type ElectionBulletin } from './election-bulletins';

/** Listen to completed advances. Loading a saved night establishes a baseline;
 * it never announces its old poll closings or old close-race statuses. */
export class ElectionBulletinQueue {
  private before: ReturnType<typeof captureElectionBulletinStart>;
  private announcedClose = new Set<string>();
  entries: ElectionBulletin[] = [];
  notice: ElectionBulletin | null = null;

  constructor(private game: Game) {
    this.before = captureElectionBulletinStart(game);
    this.before.tooClose.forEach(id => this.announcedClose.add(id));
  }

  observe(): boolean {
    const before = this.before;
    this.before = captureElectionBulletinStart(this.game);
    // Final-results actions should finish the night immediately, not produce a
    // queue of historical closings from the fast-forward to the last ballot.
    if (this.game.isFinished()) { const hadNotice = !!this.notice; this.notice = null; return hadNotice; }
    const bulletin = buildElectionBulletin(this.game, before);
    // Only a new decision by this player opens a close-race graphic. Model
    // networks keep their own designations in the wire and completed-turn recap.
    const tooClose = [...this.game.tooCloseCalls.values()].filter(record => !this.announcedClose.has(record.contestId) && !this.game.calls.has(record.contestId)).flatMap(record => {
      const contest = this.game.byId.get(record.contestId);
      return contest ? [{ ...captureCloseRaceSnapshot(this.game, contest, record), networks: [this.game.scenario.network] }] : [];
    });
    tooClose.forEach(race => this.announcedClose.add(race.id));
    if (!bulletin && !tooClose.length) return false;
    if (bulletin) {
      const closings = new Map([...(this.notice?.closings ?? []), ...bulletin.closings].map(state => [`${state.state}:${state.closeT}`, state]));
      this.notice = { ...bulletin, fromT: this.notice?.fromT ?? bulletin.fromT, closings: [...closings.values()] };
    }
    if (tooClose.length) this.entries = [...this.entries, { id: `${before.t}:${this.game.t}:${this.game.version}`, fromT: before.t, toT: this.game.t, closings: [], tooClose }];
    return true;
  }

  dismiss(): void { this.entries = this.entries.slice(1); }
  dismissNotice(): void { this.notice = null; }
  presentClosings(bulletin: ElectionBulletin): void {
    if (bulletin.closings.length) this.entries = [...this.entries, { ...bulletin, tooClose: [] }];
  }
}

/** Solo only. Multiplayer owns one shared bulletin in the completed-turn report. */
export function useElectionBulletins(game: Game, enabled = true) {
  const queue = useMemo(() => new ElectionBulletinQueue(game), [game]);
  const [, refresh] = useState(0);
  const pending = useRef(false);
  const resume = useRef(false);
  const sync = useCallback(() => {
    const first = !pending.current;
    pending.current = queue.entries.length > 0;
    if (first && pending.current && game.scenario.playMode === 'live') {
      resume.current = game.playing;
      if (game.playing) game.setPlaying(false);
    }
    refresh(version => version + 1);
  }, [game, queue]);
  useEffect(() => {
    if (!enabled) return;
    return game.subscribe(() => {
      if (!queue.observe()) return;
      sync();
    });
  }, [game, queue, enabled, sync]);
  const dismissNotice = useCallback(() => { queue.dismissNotice(); refresh(version => version + 1); }, [queue]);
  const presentClosings = useCallback((closing: ElectionBulletin) => {
    queue.presentClosings(closing);
    queue.dismissNotice();
    sync();
  }, [queue, sync]);
  const dismiss = useCallback(() => {
    queue.dismiss();
    pending.current = queue.entries.length > 0;
    refresh(version => version + 1);
    if (!pending.current && resume.current) {
      resume.current = false;
      game.setPlaying(true);
    }
  }, [game, queue]);
  return { current: enabled ? queue.entries[0] ?? null : null, notice: enabled ? queue.notice : null, pending, dismiss, dismissNotice, presentClosings };
}
