import { useEffect, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { gameRaceDeskStatus } from './election-bulletins';
import { fmtPct, fmtVotes, partyColor, ranked } from './format';
import { nextClosing, raceTag, rundownSlides, type RundownSlide } from './observer-rundown-slides';
import { useGameVersion } from './store';

const SLIDE_MS = 7_000;
const REFRESH_MS = 10_000;

/** One rundown panel: a chamber balance "at this hour". Broadcaster mode pins these by hand. */
export function Balance({ game, chamber, label }: { game: Game; chamber: 'PRES' | 'SEN' | 'HOU' | 'GOV'; label: string }) {
  const tally = game.tally(chamber);
  const uncalled = game.contests.filter(c => (chamber === 'PRES' ? c.kind === 'PRES' : c.kind === chamber) && !game.calls.has(c.id)).length;
  return <>
    <div className="obr-tag obr-tag-plain"><b>{label.split(' AT ')[0]}</b><small>AT THIS HOUR</small></div>
    <div className="obr-body obr-balance">
      <div className="obr-side obr-d"><i>D</i><b>{tally.called[0]}</b></div>
      <div className="obr-side obr-r"><b>{tally.called[1]}</b><i>R</i></div>
      <div className="obr-note"><b>{uncalled}</b> UNCALLED{tally.needed ? <small>{tally.needed} NEEDED</small> : null}</div>
    </div>
  </>;
}

/** One rundown panel: a race's top two, or its projected winner. */
export function Race({ game, contest, winner }: { game: Game; contest: Contest; winner: boolean }) {
  const total = contest.votes.reduce((a, v) => a + (v || 0), 0);
  const call = game.calls.get(contest.id);
  const top = winner && call ? [call.cand, ...ranked(contest).filter(i => i !== call.cand)].slice(0, 2) : ranked(contest).slice(0, 2);
  const status = gameRaceDeskStatus(game, contest, !!call && call.verdict !== 'retracted');
  return <>
    <div className="obr-tag"><b>{raceTag(contest)}</b><small>{total > 0 ? `${Math.round(contest.pctIn * 100)}% IN` : 'NO VOTES YET'}</small><em>{winner ? 'PROJECTED WINNER' : status.label}</em></div>
    <div className="obr-body obr-race">
      {top.map((i, row) => {
        const cand = contest.cands[i];
        const lead = winner && row === 0;
        return <div key={i} className={'obr-cand' + (lead ? ' obr-won' : '')} style={{ background: partyColor(cand.party) }} data-party={cand.party}>
          <span className="obr-initials" aria-hidden="true">{cand.name.split(/\s+/).map(n => n[0]).slice(0, 2).join('')}</span>
          <span className="obr-name">{lead ? '✓ ' : ''}{cand.last ? cand.last.toUpperCase() : cand.name.toUpperCase()}</span>
          <span className="obr-pct">{total > 0 ? fmtPct((contest.votes[i] || 0) / total) : '—'}</span>
          <span className="obr-votes">{total > 0 ? fmtVotes(contest.votes[i] || 0) : ''}</span>
        </div>;
      })}
    </div>
  </>;
}

/** The lower-third graphics loop: chamber balances, key races and the latest projections, on repeat while the main
 *  screen follows a story. The yellow box on the right counts down to the next poll closing. Placeholder-grade
 *  styling that borrows the broadcast look; the data and rhythm are the point. */
export function ObserverRundown({ game, featured = null, still = false }: { game: Game; /** The race the main screen is already showing; the loop skips it so nothing airs twice. */ featured?: string | null; still?: boolean }) {
  useGameVersion(game);
  const [slides, setSlides] = useState<RundownSlide[]>(() => rundownSlides(game, new Set(featured ? [featured] : [])));
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (still) return;
    const exclude = new Set(featured ? [featured] : []);
    setSlides(rundownSlides(game, exclude));
    const refresh = window.setInterval(() => setSlides(rundownSlides(game, exclude)), REFRESH_MS);
    return () => window.clearInterval(refresh);
  }, [game, featured, still]);
  useEffect(() => {
    if (still) return;
    const advance = window.setInterval(() => setIndex(i => i + 1), SLIDE_MS);
    return () => window.clearInterval(advance);
  }, [still]);
  const slide = slides.length ? slides[index % slides.length] : null;
  const closing = nextClosing(game);
  const contest = slide && slide.kind !== 'balance' ? game.byId.get(slide.contestId) : undefined;
  if (!slide) return null;
  const called = game.calls.size;
  return <section className="observer-rundown" aria-label="Election rundown">
    <div className="obr-slide" key={slide.id}>
      {slide.kind === 'balance' && <Balance game={game} chamber={slide.chamber} label={slide.label} />}
      {slide.kind !== 'balance' && contest && <Race game={game} contest={contest} winner={slide.kind === 'winner'} />}
    </div>
    <div className="obr-clock">
      {closing ? <><b>POLL CLOSINGS</b><span><i>{closing.label}</i><em>{closing.mmss}</em></span></>
        : <><b>RACES CALLED</b><span><i>{called}</i><em>OF {game.contests.length}</em></span></>}
    </div>
  </section>;
}
