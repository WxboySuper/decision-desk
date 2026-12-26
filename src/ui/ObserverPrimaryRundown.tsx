import { tonightIds } from '../shared/primary-schedule';
import { useEffect, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { cyclePartyStandings, primaryStandings, type PrimaryStandings } from '../sim/primary';
import { fmtPct, fmtVotes, ranked } from './format';
import { primaryClock, primaryColor, raceOffice } from './PrimaryBroadcast';
import { gameRaceDeskStatus } from './election-bulletins';
import { useGameVersion } from './store';
import { partyOf, type PrimaryParty } from './primary-party';

const SLIDE_MS = 7_000;

/** Minutes for tonight, hours for later today, the date beyond that. */
export function untilClose(game: Game, closeT: number) {
  const minutes = Math.max(0, Math.round(closeT - game.t));
  if (minutes < 120) return `${minutes} MIN`;
  if (minutes < 18 * 60) return `${Math.round(minutes / 60)} HRS`;
  return primaryClock(game, closeT).day.toUpperCase();
}

export type Slide = { id: string; kind: 'delegates'; party?: PrimaryParty } | { id: string; kind: 'race' | 'winner'; contestId: string };

export function slidesFor(game: Game, featured: string | null, party?: PrimaryParty): Slide[] {
  const parties = game.scenario.cycleSeason?.parties ?? [undefined];
  // Results first: races still counting, then the latest projections. Delegate balances wait until no state is counting.
  const slides: Slide[] = [];
  // Race slides are about tonight's primaries only; the delegate balances below keep the whole season.
  const tonight = tonightIds(game);
  const contests = game.contests.filter(contest => !tonight || tonight.has(contest.id));
  const open = contests
    .filter(contest => contest.id !== featured && contest.total > 0 && !game.calls.has(contest.id) && contest.pctIn < 1 && (!party || !contest.primary?.cycle || contest.primary.cycle.party === party))
    .sort((a, b) => b.total - a.total).slice(0, 4);
  for (const contest of open) slides.push({ id: `race:${contest.id}:${Math.round(contest.pctIn * 20)}`, kind: 'race', contestId: contest.id });
  const won = [...game.calls.entries()].filter(([id, call]) => id !== featured && call.verdict !== 'retracted' && call.verdict !== 'miscall' && (!tonight || tonight.has(id))).slice(-3);
  for (const [id] of won) slides.push({ id: `winner:${id}`, kind: 'winner', contestId: id });
  // Before the polls close, tonight's races go up with their fields.
  if (!open.length) {
    const soon = contests
      .filter(contest => contest.id !== featured && contest.pctIn < 1 && contest.closeT - game.t <= 180 && (contest.closeT > game.t || contest.total === 0) && (!party || !contest.primary?.cycle || contest.primary.cycle.party === party))
      .sort((a, b) => a.closeT - b.closeT || b.cands.length - a.cands.length).slice(0, 4);
    for (const contest of soon) slides.unshift({ id: `race:${contest.id}:upcoming`, kind: 'race', contestId: contest.id });
  }
  const counting = contests.some(contest => contest.pctIn < 1 && contest.closeT - game.t <= 180);
  if (!counting || !slides.length) slides.push(...parties.map(side => ({ id: `delegates:${side ?? 'all'}`, kind: 'delegates' as const, party: side })));
  return slides;
}

function Delegates({ standing, party }: { standing: PrimaryStandings; party?: PrimaryParty }) {
  const rows = [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.projected - a.projected).slice(0, 2);
  return <>
    <div className="obr-tag obr-tag-plain"><b>{party === 'D' ? 'DEMOCRATIC DELEGATES' : party === 'R' ? 'REPUBLICAN DELEGATES' : 'DELEGATES'}</b><small>AT THIS HOUR</small></div>
    <div className="obr-body obr-race">
      {rows.map((row, index) => <div key={row.index} className={'obr-cand' + (standing.nominee === row.index ? ' obr-won' : '')} style={{ background: primaryColor(row.candidate.color, row.index) }}>
        <span className="obr-initials" aria-hidden="true">{row.candidate.name.split(/\s+/).map(n => n[0]).slice(0, 2).join('')}</span>
        <span className="obr-name">{standing.nominee === row.index ? '✓ ' : ''}{row.candidate.last.toUpperCase()}</span>
        <span className="obr-pct">{row.allocated.toLocaleString()}</span>
        <span className="obr-votes">{index === 0 ? `${standing.needed.toLocaleString()} TO WIN` : row.projected ? `+${row.projected} est.` : ''}</span>
      </div>)}
    </div>
  </>;
}

function Race({ game, contest, winner }: { game: Game; contest: Contest; winner: boolean }) {
  const total = contest.votes.reduce((a, v) => a + (v || 0), 0);
  const call = game.calls.get(contest.id);
  const top = winner && call ? [call.cand, ...ranked(contest).filter(i => i !== call.cand)].slice(0, 2) : ranked(contest).slice(0, 2);
  const status = gameRaceDeskStatus(game, contest, !!call && call.verdict !== 'retracted');
  const side = partyOf(contest);
  return <>
    <div className="obr-tag"><b>{contest.kind === 'HOU' ? contest.label : contest.state} {raceOffice(contest)}{side ? ` (${side})` : ''}</b><small>{total > 0 ? `${Math.round(contest.pctIn * 100)}% IN` : contest.closeT > game.t ? `POLLS CLOSE ${primaryClock(game, contest.closeT).time}` : 'NO VOTES YET'}</small><em>{winner ? 'PROJECTED WINNER' : status.label}</em></div>
    <div className="obr-body obr-race">
      {top.map((i, row) => {
        const cand = contest.cands[i];
        const lead = winner && row === 0;
        return <div key={i} className={'obr-cand' + (lead ? ' obr-won' : '')} style={{ background: primaryColor(cand.color, i) }}>
          <span className="obr-initials" aria-hidden="true">{cand.name.split(/\s+/).map(n => n[0]).slice(0, 2).join('')}</span>
          <span className="obr-name">{lead ? '✓ ' : ''}{(cand.last || cand.name).toUpperCase()}</span>
          <span className="obr-pct">{total > 0 ? fmtPct((contest.votes[i] || 0) / total) : '—'}</span>
          <span className="obr-votes">{total > 0 ? fmtVotes(contest.votes[i] || 0) : ''}</span>
        </div>;
      })}
    </div>
  </>;
}

/** The primary season's lower-third loop: delegate balances, races still reporting and the latest projections. */
export function PrimaryRundown({ game, party, featured = null }: { game: Game; party?: PrimaryParty; featured?: string | null }) {
  useGameVersion(game);
  const [slides, setSlides] = useState<Slide[]>(() => slidesFor(game, featured, party));
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setSlides(slidesFor(game, featured, party));
    const refresh = window.setInterval(() => setSlides(slidesFor(game, featured, party)), 10_000);
    return () => window.clearInterval(refresh);
  }, [game, featured, party]);
  useEffect(() => {
    const advance = window.setInterval(() => setIndex(i => i + 1), SLIDE_MS);
    return () => window.clearInterval(advance);
  }, []);
  const slide = slides.length ? slides[index % slides.length] : null;
  if (!slide) return null;
  const standings = game.scenario.cycleSeason ? cyclePartyStandings(game) : { D: primaryStandings(game) };
  const contest = slide.kind === 'delegates' ? undefined : game.byId.get(slide.contestId);
  const next = game.contests.filter(c => c.closeT > game.t).sort((a, b) => a.closeT - b.closeT)[0];
  return <section className="observer-rundown" aria-label="Primary rundown">
    <div className="obr-slide" key={slide.id}>
      {slide.kind === 'delegates' && (slide.party ? standings[slide.party] : Object.values(standings)[0]) && <Delegates standing={(slide.party ? standings[slide.party] : Object.values(standings)[0])!} party={slide.party}/>}
      {contest && <Race game={game} contest={contest} winner={slide.kind === 'winner'}/>}
    </div>
    <div className="obr-clock">
      {next ? <><b>NEXT POLLS CLOSE</b><span><i>{next.stateName}</i><em>{untilClose(game, next.closeT)}</em></span></>
        : <><b>RACES CALLED</b><span><i>{game.calls.size}</i><em>OF {game.contests.length}</em></span></>}
    </div>
  </section>;
}
