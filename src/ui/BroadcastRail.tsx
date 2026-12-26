import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { cyclePartyStandings, primaryStandings } from '../sim/primary';
import { tonightIds } from '../shared/primary-schedule';
import { Ticker, type Line } from './BroadcasterParts';
import { balanceShares, RAIL_MAX_CANDIDATES, railCandidates, raceMeter, railFitRem, railNameSize, rollValue } from './broadcast-rail';
import type { LowerThird } from './broadcaster-program';
import type { Shot } from './broadcaster-types';
import { gameRaceDeskStatus } from './election-bulletins';
import { fmtPct, kindLabel, partyColor } from './format';
import { nextClosing, rundownSlides } from './observer-rundown-slides';
import { slidesFor, untilClose } from './ObserverPrimaryRundown';
import { primaryClock, primaryColor, raceOffice } from './PrimaryBroadcast';
import { partyOf, type PrimaryParty } from './primary-party';
import { useGameVersion } from './store';

/** The broadcast rail: the slim lower third (one main row) above the ticker, on the broadcaster program output only.
 *  The main row shows one slide at a time: a chamber balance, a race (open, called or corrected) or a primary's
 *  delegates and races. The ticker row pins a balance meter for the chamber on screen, beside the crawl. */

type Chamber = 'PRES' | 'SEN' | 'HOU' | 'GOV';
const CHAMBERS: readonly Chamber[] = ['PRES', 'SEN', 'HOU', 'GOV'];
const CHAMBER_TITLE: Record<Chamber, string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };
const CHAMBER_SHORT: Record<Chamber, string> = { PRES: 'PRES', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOV' };

const SLIDE_MS = 7_000;
const REFRESH_MS = 10_000;
const ROLL_MS = 650;

export type RailSlide =
  | { id: string; kind: 'balance'; chamber: Chamber }
  | { id: string; kind: 'race' | 'winner'; contestId: string }
  | { id: string; kind: 'delegates'; party?: PrimaryParty };

export type BroadcastRailProps = {
  game: Game; lt: LowerThird; shot: Shot; primarySeason: boolean;
  station: string; headline: Line | null; crawlAuto: boolean; crawlLines: Line[]; still?: boolean;
};

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** A figure that rolls to its new value when the value changes. A re-render with the same value starts nothing, and a
 *  figure mounted fresh (a new slide) shows its value at once. Reduced motion sets the value without a roll. */
export function useRolled(target: number, ms = ROLL_MS): number {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (current.current === target) return;
    if (reducedMotion()) { current.current = target; setShown(target); return; }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = (now - start) / ms;
      current.current = p >= 1 ? target : rollValue(from, target, p);
      setShown(current.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return shown;
}

/** The slides the rail cycles through. `lt` decides what is pinned to the rail; primary seasons always cycle. */
function railSlides(game: Game, lt: LowerThird, shot: Shot, primarySeason: boolean): RailSlide[] {
  const featured = shot.kind === 'race' ? shot.contestId : null;
  if (lt.kind === 'off') return [];
  if (primarySeason) return slidesFor(game, featured);
  if (lt.kind === 'balance') return [{ id: `balance:${lt.chamber}`, kind: 'balance', chamber: lt.chamber }];
  if (lt.kind === 'race') {
    const contest = game.byId.get(lt.contestId);
    // A retracted call is not a projected winner: the race goes back to its live status (the correction).
    const won = !!game.calls.get(lt.contestId) && game.calls.get(lt.contestId)!.verdict !== 'retracted';
    return contest ? [{ id: `race:${contest.id}`, kind: won ? 'winner' : 'race', contestId: contest.id }] : [];
  }
  return rundownSlides(game, new Set(featured ? [featured] : []));
}

function useRailSlides(game: Game, lt: LowerThird, shot: Shot, primarySeason: boolean, still: boolean): RailSlide | null {
  const ltKey = lt.kind === 'balance' ? `balance:${lt.chamber}` : lt.kind === 'race' ? `race:${lt.contestId}` : lt.kind;
  const featured = shot.kind === 'race' ? shot.contestId : '';
  const [slides, setSlides] = useState<RailSlide[]>(() => railSlides(game, lt, shot, primarySeason));
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setSlides(railSlides(game, lt, shot, primarySeason));
    const refresh = window.setInterval(() => setSlides(railSlides(game, lt, shot, primarySeason)), REFRESH_MS);
    return () => window.clearInterval(refresh);
    // The slides depend on the lower third's choice and the featured race, so the keys stand in for the objects.
  }, [game, featured, primarySeason, ltKey]);
  useEffect(() => {
    if (still || slides.length < 2) return;
    const advance = window.setInterval(() => setIndex(i => i + 1), SLIDE_MS);
    return () => window.clearInterval(advance);
  }, [still, slides.length]);
  return slides.length ? slides[index % slides.length] ?? null : null;
}

function chamberShares(game: Game, chamber: Chamber) {
  const tally = game.tally(chamber);
  const uncalled = game.contests.filter(c => (chamber === 'PRES' ? c.kind === 'PRES' : c.kind === chamber) && !game.calls.has(c.id)).length;
  return { ...balanceShares(tally.called[0], tally.called[1], tally.total || tally.called[0] + tally.called[1] + uncalled), uncalled };
}

function chamberOf(game: Game, slide: RailSlide): Chamber | undefined {
  if (slide.kind === 'balance') return slide.chamber;
  if (slide.kind === 'delegates') return undefined;
  const contest = game.byId.get(slide.contestId);
  return contest && (CHAMBERS as readonly string[]).includes(contest.kind) ? contest.kind as Chamber : undefined;
}

/** One candidate (or chamber party) in the main row: a party stripe, a party-colour fade behind, the name and a big figure.
 *  `value` is a share of the vote when `count` is unset, or a seat or delegate count when it is set. */
function RailCand({ name, color, party, value, count = false, won = false }: {
  name: string; color: string; party?: string; value: number | null; count?: boolean; won?: boolean;
}): ReactNode {
  const shown = useRolled(value ?? 0);
  const text = value === null ? '—' : count ? Math.round(shown).toLocaleString('en-US') : fmtPct(shown);
  return <div className={'rail-cand' + (won ? ' is-won' : '')} style={{ '--party': color } as CSSProperties} data-party={party}>
    <i className="rail-stripe" aria-hidden="true" />
    <span className="rail-name" style={{ fontSize: railNameSize(name, 2.1, 11.3) }}>{won ? '✓ ' : ''}{name}</span>
    <b className="rail-figure">{text}</b>
  </div>;
}

/** The race block, stacked: the place on its own line, the office and the count below it, then the status. Each line
 *  shrinks to fit the block, so nothing is cut off with an ellipsis. */
const RACE_AVAIL_REM = 13.6;
function RaceHead({ place, sub, status }: { place: string; sub: string; status: string }): ReactNode {
  const fit = (text: string, maxRem: number, avail = RACE_AVAIL_REM) => ({ fontSize: `${railFitRem(text, maxRem, avail)}rem` });
  return <div className="rail-race">
    <b style={fit(place, 1.45)}>{place}</b>
    <small style={fit(sub, 0.98)}>{sub}</small>
    <em style={fit(status, 0.9, RACE_AVAIL_REM - 0.8)}>{status}</em>
  </div>;
}

function RaceSlide({ game, contest, winner, primary }: { game: Game; contest: Contest; winner: boolean; primary: boolean }): ReactNode {
  const total = contest.votes.reduce((sum, v) => sum + (v || 0), 0);
  const call = game.calls.get(contest.id);
  const lead = winner && call ? call.cand : undefined;
  const shown = railCandidates(contest, lead);
  const status = gameRaceDeskStatus(game, contest, !!call && call.verdict !== 'retracted');
  const side = primary ? partyOf(contest) : undefined;
  const place = primary ? (contest.kind === 'HOU' ? contest.label : contest.state) : (contest.kind === 'HOU' || contest.kind === 'PRES_CD' ? contest.label : contest.stateName);
  const office = primary ? `${raceOffice(contest)}${side ? ` (${side})` : ''}` : kindLabel(contest.kind);
  const counted = total > 0 ? `${Math.round(contest.pctIn * 100)}% IN` : primary && contest.closeT > game.t ? `POLLS CLOSE ${primaryClock(game, contest.closeT).time}` : 'NO VOTES YET';
  const colorOf = (i: number) => primary ? primaryColor(contest.cands[i]?.color, i) : partyColor(contest.cands[i]?.party ?? 'O');
  return <>
    <RaceHead place={place.toUpperCase()} sub={`${office} · ${counted}`.toUpperCase()} status={(winner ? 'PROJECTED WINNER' : status.label).toUpperCase()} />
    <div className="rail-cands">
      {shown.map(i => {
        const cand = contest.cands[i]!;
        return <RailCand key={`${contest.id}:${i}`} name={(cand.last || cand.name).toUpperCase()} color={colorOf(i)} party={cand.party}
          value={total > 0 ? (contest.votes[i] || 0) / total : null} won={winner && i === lead} />;
      })}
    </div>
    <div className="rail-vote" aria-hidden="true">
      {raceMeter(contest, shown).map(part => {
        const index = part.key.startsWith('cand:') ? Number(part.key.slice(5)) : -1;
        const kind = index >= 0 ? 'cand' : part.key;
        return <i key={part.key} className={`rail-vote-${kind}`} style={{ width: `${part.share * 100}%`, ...(index >= 0 ? { background: colorOf(index) } : {}) }} />;
      })}
    </div>
  </>;
}

function BalanceSlide({ game, chamber }: { game: Game; chamber: Chamber }): ReactNode {
  const shares = chamberShares(game, chamber);
  return <>
    <RaceHead place={CHAMBER_TITLE[chamber]} sub="AT THIS HOUR" status={`${shares.uncalled} UNCALLED`} />
    <div className="rail-cands">
      <RailCand name="DEMOCRATS" color={partyColor('D')} party="D" value={shares.d} count />
      <RailCand name="REPUBLICANS" color={partyColor('R')} party="R" value={shares.r} count />
    </div>
  </>;
}

function DelegateSlide({ game, party }: { game: Game; party?: PrimaryParty }): ReactNode {
  const standings = game.scenario.cycleSeason ? cyclePartyStandings(game) : { D: primaryStandings(game) };
  const standing = party ? standings[party] : Object.values(standings)[0];
  if (!standing) return null;
  const rows = [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.projected - a.projected).slice(0, RAIL_MAX_CANDIDATES);
  const title = party === 'D' ? 'DEMOCRATIC DELEGATES' : party === 'R' ? 'REPUBLICAN DELEGATES' : 'DELEGATES';
  return <>
    <RaceHead place={title} sub="AT THIS HOUR" status={`${standing.needed.toLocaleString('en-US')} TO WIN`} />
    <div className="rail-cands">
      {rows.map(row => <RailCand key={`${party ?? 'all'}:${row.index}`} name={row.candidate.last.toUpperCase()} color={primaryColor(row.candidate.color, row.index)}
        value={row.allocated} count won={standing.nominee === row.index} />)}
    </div>
  </>;
}

/** The state (or race) line in the closing box: sized to fit the box's width, so the name shows whole. */
function PollName({ text }: { text: string }): ReactNode {
  const name = text.toUpperCase();
  return <i style={{ fontSize: railNameSize(name, 1.5, 0) }}>{name}</i>;
}

/** The yellow box: the next poll closing and its countdown, or call progress once every poll has closed. */
function PollBox({ game, primary }: { game: Game; primary: boolean }): ReactNode {
  const called = <><b>RACES CALLED</b><span><i>{game.calls.size}</i><em>OF {game.contests.length}</em></span></>;
  if (primary) {
    // Tonight only: a later night's closing is not announced, and the call count is tonight's.
    const tonight = tonightIds(game);
    const races = game.contests.filter(c => !tonight || tonight.has(c.id));
    const next = races.filter(c => c.closeT > game.t).sort((a, b) => a.closeT - b.closeT)[0];
    return <div className="rail-poll">{next ? <><b>NEXT POLLS CLOSE</b><span><PollName text={next.stateName} /><em>{untilClose(game, next.closeT)}</em></span></>
      : <><b>RACES CALLED</b><span><i>{races.filter(c => game.calls.has(c.id)).length}</i><em>OF {races.length}</em></span></>}</div>;
  }
  const closing = nextClosing(game);
  return <div className="rail-poll">{closing ? <><b>POLL CLOSINGS</b><span><PollName text={closing.label} /><em>{closing.mmss}</em></span></> : called}</div>;
}

/** The pinned balance meter on the ticker row: D seats block, the two-sided meter with uncalled seats in the middle, R seats block. */
function BalanceBar({ game, chamber }: { game: Game; chamber: Chamber }): ReactNode {
  const shares = chamberShares(game, chamber);
  const d = Math.round(useRolled(shares.d));
  const r = Math.round(useRolled(shares.r));
  return <div className="rail-pinned" role="img" aria-label={`${CHAMBER_TITLE[chamber]}: ${shares.d} Democratic, ${shares.r} Republican, ${shares.left} still to call`}>
    <span className="rail-pinned-tag" aria-hidden="true">{CHAMBER_SHORT[chamber]}</span>
    <b className="rail-seats rail-seats-d" aria-hidden="true">{d}</b>
    <span className="rail-bar" aria-hidden="true">
      <i className="rail-bar-d" style={{ width: `${shares.dShare * 100}%` }} />
      <i className="rail-bar-left" />
      <i className="rail-bar-r" style={{ width: `${shares.rShare * 100}%` }} />
    </span>
    <b className="rail-seats rail-seats-r" aria-hidden="true">{r}</b>
  </div>;
}

/** The broadcast rail for the program output: the main row (unless the lower third is off) and the ticker row. */
export function BroadcastRail({ game, lt, shot, primarySeason, station, headline, crawlAuto, crawlLines, still = false }: BroadcastRailProps): ReactNode {
  useGameVersion(game);
  const slide = useRailSlides(game, lt, shot, primarySeason, still);
  const chamber = slide ? chamberOf(game, slide) : undefined;
  const pinnedChamber = chamber ?? (game.scenario.modes.sen ? 'SEN' : game.scenario.modes.hou ? 'HOU' : undefined);
  const pinned = slide && !primarySeason && pinnedChamber ? <BalanceBar key={pinnedChamber} game={game} chamber={pinnedChamber} /> : null;
  return <div className="lower-rail">
    {slide && <section className="rail-main" aria-label="Lower third" key={slide.id}>
      {slide.kind === 'balance' ? <BalanceSlide game={game} chamber={slide.chamber} />
        : slide.kind === 'delegates' ? <DelegateSlide game={game} party={slide.party} />
          : game.byId.get(slide.contestId) && <RaceSlide game={game} contest={game.byId.get(slide.contestId)!} winner={slide.kind === 'winner'} primary={primarySeason} />}
      <PollBox game={game} primary={primarySeason} />
    </section>}
    <Ticker game={game} station={station} headline={headline} auto={crawlAuto} lines={crawlLines} still={still} pinned={pinned} />
  </div>;
}
