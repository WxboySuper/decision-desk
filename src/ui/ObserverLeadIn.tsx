import { useEffect } from 'react';
import type { Game } from '../sim/engine';
import type { DirectorItem } from './observer-director';
import { LEAD_IN_MS } from './observer-stage';
import { raceTag } from './observer-rundown-slides';

/** What the alert card says for an item about to air. It names the race, never the winner. */
export function leadInText(game: Game, item: DirectorItem, station: string): { kicker: string; headline: string } {
  if (item.kind === 'batch') return { kicker: `${station} DECISION DESK`, headline: `${item.contestIds.length} PROJECTIONS` };
  if (item.kind === 'retraction') {
    const contest = game.byId.get(item.contestId);
    return { kicker: 'CORRECTION', headline: contest ? raceTag(contest) : 'PROJECTION RETRACTED' };
  }
  if (item.kind === 'call') {
    const contest = game.byId.get(item.contestId);
    return { kicker: `${station} PROJECTION`, headline: contest ? raceTag(contest) : 'PROJECTION' };
  }
  return { kicker: station, headline: '' };
}

/** The beat between a wipe and a projection graphic: a branded card that says what is coming, so the graphic
 *  never just appears. Placeholder styling for the graphics pass; the sequencing is the point. */
export function ObserverLeadIn({ game, item, station, onDone }: { game: Game; item: DirectorItem; station: string; onDone?: () => void }) {
  useEffect(() => {
    if (!onDone) return;
    const timer = window.setTimeout(onDone, LEAD_IN_MS);
    return () => window.clearTimeout(timer);
  }, [item.id, onDone]);
  const { kicker, headline } = leadInText(game, item, station);
  return <div className={'observer-leadin' + (item.kind === 'retraction' ? ' is-correction' : '')} role="status" aria-live="polite">
    <div className="observer-leadin-band">
      <small>{kicker}</small>
      <b>{headline}</b>
    </div>
  </div>;
}
