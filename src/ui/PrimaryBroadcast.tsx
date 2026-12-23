import { useMemo, type CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { PRIMARY_COLORS } from '../sim/primary-colors';
import { Portrait } from './Broadcast';
import { GeoMap } from './GeoMap';
import { HouseDistrictMap } from './HouseDistrictMap';
import type { MapZoomRequest } from './live-zoom';
import { useUi } from './store';
import { currentPrimaryNight, primaryNights, type PrimaryNight } from './primary-schedule';
import { MapResults } from './MapResults';
import { fmtVotes, ranked } from './format';
import { delegateRaceSummary } from './primary-guidance';
import { contestParty, partyLabel, partyOf, usePrimaryParty, type PrimaryParty } from './primary-party';
import { primaryStandingsCached } from './primary-standings';
import { fitNameCqw } from './name-fit';

export function primaryClock(game: Game, t = game.t) {
  const date = new Date(Date.parse(game.scenario.primary!.startDate) + t * 60_000);
  return { day: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }), time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) };
}
export const primaryDate = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** A candidate's colour; fields saved before every primary had colours fall back to the palette by position. */
export const primaryColor = (color?: string, index?: number) => color || (index === undefined ? '#299fe0' : PRIMARY_COLORS[index % PRIMARY_COLORS.length]);
type MapKind = 'PRES' | 'SEN' | 'GOV';
/** Which race is on air, said the way election night says it: PRESIDENT, SENATE, GOVERNOR or HOUSE. */
export const raceOffice = (contest: Contest) => contest.kind === 'SEN' ? 'SENATE' : contest.kind === 'GOV' ? 'GOVERNOR' : contest.kind === 'HOU' ? 'HOUSE' : 'PRESIDENT';
const raceKicker = (contest?: Contest) => !contest || contest.kind === 'PRES' || contest.kind === 'PRES_CD' ? (contest?.primary?.cycle?.format === 'caucus' ? 'PRESIDENTIAL CAUCUS' : 'PRESIDENTIAL PRIMARY') : `${raceOffice(contest)} PRIMARY`;
const mapKind = (contest?: Contest): MapKind => contest?.kind === 'SEN' || contest?.kind === 'GOV' ? contest.kind : 'PRES';

/** House primaries are one district: its reporting units and how much of each has counted. */
function DistrictResults({ contest }: { contest: Contest }) {
  return <div className="primary-district-card" aria-label={`${contest.label} reporting`}>
    <b>{contest.label}</b><small>{contest.stateName}</small>
    <ul>{contest.units.slice(0, 8).map((unit, index) => { const pct = Math.min(1, unit.repT.flat().reduce((a, b) => a + b, 0) / Math.max(1, unit.expected)); return <li key={index}><span>{unit.name}</span><i style={{ width: `${Math.round(pct * 100)}%` }}/><em>{Math.round(pct * 100)}%</em></li>; })}</ul>
  </div>;
}

export function primaryRule(contest: Contest) {
  const rule = contest.primary!;
  if (rule.downBallot) return `Plurality winner becomes the ${rule.downBallotParty === 'R' ? 'Republican' : 'Democratic'} nominee`;
  const cycle = rule.cycle;
  if (cycle) {
    const pct = Math.round(cycle.rule.threshold * 100);
    const text = cycle.rule.allocation === 'winner-take-all' ? 'Winner takes all delegates'
      : cycle.rule.allocation === 'winner-take-all-if-majority' ? 'Winner takes all with a majority, otherwise proportional'
      : cycle.rule.allocation === 'hybrid' ? 'Statewide winner-take-all plus district winners'
      : `Proportional · ${pct}% threshold`;
    return cycle.format === 'caucus' ? `Caucus · ${text}` : text;
  }
  return rule.allocation === 'winner-take-all' ? 'Winner takes all delegates' : `Proportional · ${Math.round(rule.threshold * 100)}% threshold`;
}

/** A House primary is drawn the way election night draws a House race: the district map, opened on the district on air. */
function PrimaryHouseMap({ game, contest }: { game: Game; contest: Contest }) {
  const { select } = useUi();
  const races = useMemo(() => game.contests.filter(race => race.kind === 'HOU' && race.state === contest.state && partyOf(race) === partyOf(contest)), [game, contest]);
  const zoom = useMemo<MapZoomRequest>(() => ({ state: contest.state, districtId: contest.id, n: 1, at: Date.now() }), [contest]);
  return <HouseDistrictMap game={game} state={contest.state} stateName={contest.stateName} races={races} selectedDistrictId={contest.id} onSelect={select} onBack={() => undefined} externalZoom={zoom} clean/>;
}

export function PrimaryBroadcast({ game, contest, projection, zoom = false, stateZoom, onAir = false }: { game: Game; contest?: Contest; projection?: { index: number; network: string }; zoom?: boolean; /** Open the map on this state's counties, as the state view does. */ stateZoom?: string; /** On the program: fills the frame and shows no map controls. */ onAir?: boolean }) {
  const season = game.scenario.primary!;
  const contextParty = usePrimaryParty();
  const side = contestParty(contest) ?? contextParty ?? season.config.party;
  const sideWord = partyLabel(side);
  const standing = primaryStandingsCached(game, partyOf(contest) ?? contextParty);
  const year = String(game.scenario.env.year);
  const date = primaryClock(game);
  const recorded = contest && game.calls.get(contest.id);
  const call = projection ?? (recorded && recorded.verdict !== 'miscall' && recorded.verdict !== 'retracted' ? { index: recorded.cand, network: game.scenario.observer?.station.name ?? game.scenario.network } : undefined);
  const order = contest ? ranked(contest) : [...standing.rows].sort((a, b) => b.allocated - a.allocated || b.projected - a.projected || a.index - b.index).map(row => row.index);
  const cands = contest?.cands ?? standing.rows.map(row => row.candidate);
  const closed = contest ? game.t >= contest.closeT : true;
  const candidate = (index: number) => cands[index];
  const nights = primaryNights(game, partyOf(contest) ?? contextParty);
  const night = (contest && nights.find(item => item.contests.includes(contest))) ?? currentPrimaryNight(nights);
  // The vote leads; delegates are a footnote until the count is in.
  const leaderLine = (() => {
    if (!contest) return '';
    if (!contest.total) return game.t >= contest.closeT ? 'Polls closed · waiting for the first votes' : `Polls close at ${primaryClock(game, contest.closeT).time} ET`;
    const [a, b] = ranked(contest);
    const gap = b === undefined ? 100 : (contest.votes[a] - contest.votes[b]) / contest.total * 100;
    return b === undefined ? `${cands[a].last} unopposed` : `${cands[a].last} leads ${cands[b].last} by ${gap.toFixed(1)} pts`;
  })();
  const caption = contest ? call ? `${call.network} projects ${cands[call.index].name} to win the ${sideWord ? `${sideWord} ` : ''}primary. ${contest.primary!.downBallot ? 'The winner is the party’s nominee in November.' : 'Delegates follow the vote allocation.'}` : [leaderLine, contest.primary!.downBallot ? '' : `${contest.primary!.delegates} delegates at stake`].filter(Boolean).join(' · ') || primaryRule(contest) : `${standing.needed.toLocaleString()} delegates needed to win the nomination`;
  if (projection && contest) {
    const allocation = contest.primary!.downBallot ? primaryRule(contest).toUpperCase() : `${contest.primary!.delegates} DELEGATES · ${primaryRule(contest)}`;
    const primaryLabel = `${sideWord ? `${sideWord.toUpperCase()} ` : ''}${contest.kind === 'SEN' ? 'SENATE PRIMARY' : contest.kind === 'GOV' ? 'GOVERNOR PRIMARY' : contest.kind === 'HOU' ? 'HOUSE PRIMARY' : 'PRIMARY'}`;
    return <MapResults contest={contest} kind={contest.kind === 'PRES_CD' ? 'PRES' : contest.kind} officeLabel={primaryLabel} year={year} time={`${date.day.toUpperCase()} ${year} · ${date.time}`}
      clean className="primary-map-results" showFooter needed={standing.needed} counted={contest.pctIn} total={contest.total}
      band="PROJECTED WINNER" caption={`${caption} ${allocation}`} footerLabel={allocation}
      candidates={[projection.index, ...order.filter(index => index !== projection.index)].map(index => ({
        candidate: cands[index], color: primaryColor(cands[index].color, index),
        value: (contest.total ? contest.votes[index] / contest.total * 100 : 0).toFixed(1), votes: contest.votes[index] ?? 0,
        portrait: <Portrait key={cands[index].name} candidate={cands[index]} editable={false}/>,
        called: projection.index === index, hold: true, lastWon: false,
      }))}
      map={contest.kind === 'HOU' ? <DistrictResults contest={contest}/> : <GeoMap game={game} kind={mapKind(contest)} layer="results" broadcast fillContainer hideControls reportedOnly isolatedState initialZoomState={contest.state}/>}
      modes={null} onNational={() => {}}/>;
  }
  return <section className={`bc-stage primary-broadcast${onAir ? ' bc-clean' : ''}`} aria-label="Primary election broadcast">
    <header className="bc-header"><div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/><h1 style={{ fontSize: `${Math.min(5.6, 68 / (contest?.stateName.length ?? 13))}cqw` }}>{contest?.stateName ?? 'UNITED STATES'}</h1><span className="bc-kicker">{(partyOf(contest) ?? contextParty ?? season.config.party) === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN'} {raceKicker(contest)}</span></header>
    <section className="primary-bc-results">
      <div className="bc-race-title"><h2>{contest ? `${contest.kind === 'HOU' ? contest.label : contest.state} | ${raceOffice(contest)}` : 'DELEGATES'}</h2><div>{date.day.toUpperCase()} {year}<br/>{date.time} ET</div></div>
      <div className="bc-projection">{call ? 'PROJECTED WINNER' : standing.nominee !== null && !contest ? 'NOMINATION CLINCHED' : !closed ? 'POLLS NOT CLOSED' : contest?.pctIn === 1 ? 'COUNT COMPLETE' : contest ? 'TOO EARLY TO CALL' : 'RACE TO THE NOMINATION'}</div>
      <p className="bc-caption">{caption}</p>
      <div className="primary-bc-field">{order.map((index, _, all) => {
        // The field shares 60% of the stage height: shrink type so six or more candidates still fit their rows.
        const row = 33.4 / Math.max(1, all.length);
        // Capped so the name, its office line and the figure fit inside the card (the portrait stays in its frame, #94).
        const nameSize = Math.min(fitNameCqw(candidate(index).last, 2.7, 24), Math.max(1.2, (row - 3) / 1.15));
        // Capped so the figure and its vote line fit the candidate card: a taller figure pushes the portrait past its frame (#94).
        const valueSize = Math.min(2.8, Math.max(1.4, (row - (row < 6 ? 0.6 : 2.6)) / 1.2));
        const person = cands[index];
        const tally = standing.rows.find(r => r.index === index)!;
        const share = contest && contest.total ? contest.votes[index] / contest.total : 0;
        return <article className="primary-bc-candidate" key={person.id ?? index} style={{ '--contender': primaryColor(person.color, index) } as CSSProperties}>
          <Portrait key={person.name} candidate={person} editable={!projection}/>
          <div className="primary-bc-name"><small>{call?.index === index ? '✓ PROJECTED WINNER' : person.name.slice(0, -person.last.length).trim() || 'CANDIDATE'}</small><strong style={{ fontSize: `${nameSize}cqw` }}>{person.last}</strong></div>
          <div className="primary-bc-value"><b style={{ fontSize: `${valueSize}cqw` }}>{contest ? (share * 100).toFixed(1) : tally.allocated.toLocaleString()}{contest && <small>%</small>}</b>{row >= 6 && <span>{contest ? fmtVotes(contest.votes[index] ?? 0) : tally.projected ? `+${tally.projected} estimated` : 'DELEGATES'}</span>}</div>
        </article>;
      })}</div>
      <footer className="bc-footer"><span>{contest ? `${(contest.pctIn * 100).toFixed(1)}% OF EXPECTED VOTES COUNTED` : `${standing.allocated.toLocaleString()} OF ${standing.total.toLocaleString()} DELEGATES ALLOCATED`}</span><div className="bc-progress"><i style={{ width: `${100 * (contest ? contest.pctIn : standing.allocated / standing.total)}%` }}/></div><small>{contest ? `${fmtVotes(contest.total)} votes reported · ${contest.unitsDone}/${contest.units.length} counties complete` : `${standing.remaining.toLocaleString()} delegates remain · Completed counts determine allocations`}</small></footer>
    </section>
    <section className="bc-map primary-bc-map" aria-label="Primary state and county map"><div className="primary-map-frame">{contest?.kind === 'HOU' ? <PrimaryHouseMap key={contest.id} game={game} contest={contest}/> : <GeoMap key={stateZoom ? `${stateZoom}:${contest?.id ?? ''}` : zoom ? contest?.id : 'primary-map'} game={game} kind={mapKind(contest)} layer="results" broadcast fillContainer hideControls={onAir} initialZoomState={stateZoom ?? (zoom ? contest?.state : undefined)} focusStates={stateZoom || zoom ? undefined : contest ? [contest.state] : night?.states} isolatedState={!!(stateZoom || zoom)}/>}</div><PrimarySchedule nights={nights} current={night}/><div className="primary-map-legend">{cands.map((candidate, index) => <span key={index}><i style={{ background: primaryColor(candidate.color, index) }}/>{candidate.last}</span>)}</div></section>
  </section>;
}

/** The calendar line under the map: the night on air, then the next dates and the states that vote on them. */
export function PrimarySchedule({ nights, current }: { nights: PrimaryNight[]; current?: PrimaryNight }) {
  const start = Math.max(0, current ? nights.indexOf(current) : 0);
  const shown = nights.slice(start, start + 3);
  if (!shown.length) return null;
  return <ol className="primary-schedule" aria-label="Primary calendar">{shown.map(item => {
    const states = item.states.length > 6 ? `${item.states.slice(0, 5).join(' · ')} +${item.states.length - 5}` : item.states.join(' · ');
    const status = item.live ? 'COUNTING' : item.done ? 'FINAL' : item === current ? 'UP NEXT' : '';
    return <li key={item.date} className={item === current ? 'on' : undefined}><b>{primaryDate(item.date).toUpperCase()}</b>{status && <em>{status}</em>}<span>{states}</span></li>;
  })}</ol>;
}

export function PrimaryDelegates({ game, party }: { game: Game; party?: PrimaryParty }) {
  const contextParty = usePrimaryParty();
  const standing = primaryStandingsCached(game, party ?? contextParty);
  const beforeContest = !game.contests.some(contest => contest.primary && (contest.total > 0 || contest.closeT <= game.t));
  const summary = delegateRaceSummary(standing, { beforeContest });
  const rows = [...standing.rows].sort((a,b) => b.allocated-a.allocated || b.projected-a.projected || a.index-b.index);
  const projectedTotal = rows.reduce((total, row) => total + row.projected, 0);
  return <section className="primary-delegates" aria-label="Delegate standings">
    <header><small>WHO’S WINNING THE NOMINATION?</small><h1>{summary.headline}</h1><p>{summary.detail}</p></header>
    <section className="primary-delegate-board" aria-label="Broadcast delegate count">
      <div className="primary-delegate-heading"><span>{(party ?? contextParty ?? game.scenario.primary!.config.party) === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN'} DELEGATE COUNT</span><b>{standing.needed.toLocaleString()} <small>TO WIN</small></b></div>
      <div className="primary-delegate-cards" style={{'--field-count': rows.length} as CSSProperties}>{rows.map(row => <article key={row.index} style={{ '--contender': primaryColor(row.candidate.color) } as CSSProperties}>
        <div className="primary-delegate-person"><Portrait candidate={row.candidate} editable={false}/><div><small>{row.candidate.name.slice(0, -row.candidate.last.length).trim()}</small><h2>{row.candidate.last}</h2></div></div>
        <b className="primary-delegate-number">{row.allocated.toLocaleString()}</b><span className="primary-delegate-secured">DELEGATES SECURED</span>
        <div className="primary-delegate-track" aria-label={`${row.allocated} allocated delegates, ${row.projected} estimated, ${standing.needed} needed`}><i style={{ width: `${Math.min(100, row.allocated / standing.needed * 100)}%` }}/><em style={{ left: `${Math.min(100, row.allocated / standing.needed * 100)}%`, width: `${Math.min(Math.max(0, standing.needed - row.allocated), row.projected) / standing.needed * 100}%` }}/></div>
        <p><strong>{row.allocated >= standing.needed ? '✓ MAJORITY REACHED' : `${(standing.needed-row.allocated).toLocaleString()} ${standing.complete ? 'short of a majority' : 'more to win'}`}</strong><span>{row.projected > 0 ? `+${row.projected} estimated from unfinished states` : standing.complete ? 'Final allocation' : 'No additional delegates estimated yet'}</span><span>{row.wins} state win{row.wins === 1 ? '' : 's'} · {fmtVotes(row.votes)} votes</span></p>
      </article>)}</div>
      <footer>{standing.allocated > 0
        ? <><b>{standing.allocated.toLocaleString()} AWARDED</b>{projectedTotal > 0 && <b>{projectedTotal.toLocaleString()} ESTIMATED</b>}</>
        : projectedTotal > 0
          ? <b>{projectedTotal.toLocaleString()} ESTIMATED</b>
          : <b>0 AWARDED</b>}<span>{standing.remaining.toLocaleString()} STILL AVAILABLE</span><span>Solid = secured · Striped = estimated</span></footer>
    </section>
    <aside className="primary-rules"><h2>Votes win states. Delegates win the nomination.</h2><p>A delegate is a vote for a candidate at the party convention. In this game, a candidate needs <strong>{standing.needed.toLocaleString()} delegates</strong> to clinch the nomination. The national popular-vote leader and the delegate leader can be different people.</p><p>{game.scenario.cycleSeason ? ((party ?? contextParty) === 'D' ? 'Democratic delegates are divided proportionally, statewide and by congressional district, among candidates who clear the 15% threshold. Automatic (unpledged) delegates vote only if the first ballot is contested.' : 'Republican states choose their own rules: proportional, winner-take-all if a candidate wins a majority, hybrid, or winner-take-all later in the calendar.') : game.scenario.primary!.config.party === 'D' ? 'Delegates are divided proportionally among candidates who clear the 15% statewide threshold.' : 'Early contests use proportional allocation with a 20% statewide threshold. Later contests use winner-take-all allocation.'} A projected state winner does not change the count or allocate delegates. Solid bars show allocations from completed counts; striped bars are estimates from current returns.</p><details><summary>See an example and the season rules</summary><p>Example: a state has 100 delegates. Three qualifying candidates finish with 50%, 30%, and 20% of the vote. They receive 50, 30, and 20 delegates. The state winner takes the most, but the other candidates keep moving toward the nomination too.</p><p>This is a simulated 50-state and D.C. calendar with simplified statewide rules, not an official party schedule. {game.scenario.cycleSeason ? 'The calendar, caucuses and delegate pools come from the cycle seed.' : 'Unpledged delegates and convention ballots are outside this season.'}</p></details></aside>
  </section>;
}
