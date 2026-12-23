import { useEffect, useState } from 'react';
import { usePortraitSource } from './portrait-store';
import type { Game } from '../sim/engine';
import type { Candidate, Contest } from '../sim/types';
import { activeCall } from './common';
import { presidentialNominee } from './presidential-projection';

/** Read-only attribution for a public multiplayer call; never writes a player's calls. */
export type BroadcastCall = { candidateIndex: number; network: string; artworkNetwork?: string; incorrect?: boolean };
import { clockParts, kindLabel, priorWinnerParty, ranked } from './format';
import { GeoMap } from './GeoMap';
import { HouseGrid } from './HouseGrid';
import { HouseDistrictMap } from './HouseDistrictMap';
import { setHouseResultsView, useHouseResultsView } from './house-results-view';
import { ChamberGraphic } from './ChamberGraphic';
import { PresidentialTotals } from './PresidentialTotals';
import { GovernorGraphic } from './GovernorGraphic';
import { gameRaceDeskStatus } from './election-bulletins';
import { useGameVersion, useUi } from './store';
import { useBoardKindRequest, ZOOM_REQUEST_MAX_AGE_MS, requestHouseDistrictZoom, useMapZoomRequest } from './live-zoom';
import { MapResults } from './MapResults';
import { LazyBoundary, LazyPortraitEditor } from './lazy-screens';

export function Portrait({ candidate, editable }: { candidate: Candidate; editable: boolean }) {
  const photo = usePortraitSource(candidate);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  return <div className="bc-portrait">
    {photo ? <img src={photo} alt={candidate.name} /> : <>
      <svg className="bc-silhouette" viewBox="0 0 220 240" aria-hidden="true"><defs><linearGradient id={`portrait-${candidate.party}`} x2="0" y2="1"><stop stopColor="#77818a"/><stop offset="1" stopColor="#33424f"/></linearGradient></defs><path d="M51 89C51 21 166 19 169 89L164 130C160 150 144 164 133 168V184C180 192 210 203 220 240H0C10 203 40 192 87 184V168C70 158 59 146 56 129Z" fill={`url(#portrait-${candidate.party})`} /></svg>
      <span className="bc-initials">{candidate.name.split(/\s+/).map(n => n[0]).slice(0, 2).join('')}</span>
    </>}
    {editable && <button type="button" className="bc-photo-upload" aria-label={`Edit portrait for ${candidate.name}`} onClick={() => setEditing(true)}>{photo ? 'Edit portrait' : 'Add portrait'}</button>}
    {editing && <LazyBoundary label="Loading portrait editor…"><LazyPortraitEditor key={`${candidate.party}:${candidate.name}`} candidate={candidate} onClose={() => setEditing(false)} onSaved={persistent => setError(persistent ? '' : 'Portrait kept for this session. Browser storage is unavailable.')}/></LazyBoundary>}
    {error && <span className="bc-photo-message">{error}</span>}
  </div>;
}

/** Live broadcast surface for the original simulator. All results come from Game. */
export function Broadcast({ game, clean = false, className = '', projection = false, displayCall }: { game: Game; clean?: boolean; className?: string; projection?: boolean; displayCall?: BroadcastCall }) {
  useGameVersion(game);
  const { selected, select, view } = useUi();
  const zoomRequest = useMapZoomRequest();
  const [kindOverride, setKindOverride] = useState<'PRES' | 'SEN' | 'HOU' | 'GOV' | null>(null);
  const [presidentialView, setPresidentialView] = useState<'map' | 'totals'>('map');
  const [nationalLabels, setNationalLabels] = useState(false);
  const [nationalCallsOnly, setNationalCallsOnly] = useState(!game.scenario.observer);
  const [nationalDetail, setNationalDetail] = useState<'states' | 'counties'>('states');
  const houseResultsView = useHouseResultsView();
  const boardKindRequest = useBoardKindRequest();
  useEffect(() => {
    if (!boardKindRequest || Date.now() - boardKindRequest.at > ZOOM_REQUEST_MAX_AGE_MS) return;
    setKindOverride(boardKindRequest.kind); select(null);
  }, [boardKindRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedContest = selected ? game.byId.get(selected) : undefined;
  const kind: 'PRES' | 'SEN' | 'HOU' | 'GOV' = selectedContest ? selectedContest.kind === 'PRES_CD' ? 'PRES' : selectedContest.kind : kindOverride ?? (view === 'senate' ? 'SEN' : view === 'house' ? 'HOU' : view === 'governors' ? 'GOV' : game.scenario.modes.pres ? 'PRES' : game.scenario.modes.sen ? 'SEN' : game.scenario.modes.hou ? 'HOU' : 'GOV');
  const contest: Contest | undefined = selectedContest;
  const contests = game.contests.filter(c => c.kind === kind);
  const tally = game.tally(kind);
  const call = contest ? displayCall ? { cand: displayCall.candidateIndex, verdict: displayCall.incorrect ? 'miscall' : 'pending' } : activeCall(game, contest) : undefined;
  const network = displayCall?.artworkNetwork ?? displayCall?.network ?? game.scenario.network;
  const year = String(game.scenario.env.year);
  const time = clockParts(game.t, game.scenario.env.year);
  const nationalCandidates: Candidate[] = kind === 'PRES' ? (contests[0]?.cands.filter(c => c.party === 'D' || c.party === 'R') ?? []) : [{ name: 'Democratic candidates', last: 'DEMOCRATS', party: 'D' }, { name: 'Republican candidates', last: 'REPUBLICANS', party: 'R' }];
  const order = contest ? call ? [call.cand, ...ranked(contest).filter(i => i !== call.cand)].slice(0, 2) : ranked(contest).slice(0, 2) : [0, 1];
  const candidates = contest ? order.map(i => presidentialNominee(game, contest, contest.cands[i])) : nationalCandidates;
  const total = contests.reduce((n, c) => n + c.total, 0);
  const counted = contest ? contest.pctIn : total / Math.max(1, contests.reduce((n, c) => n + c.units.reduce((v, u) => v + Math.max(u.expected, u.total), 0), 0));
  const leader = contest && contest.total > 0 ? contest.cands[ranked(contest)[0]] : undefined;
  const calledWinner = call && contest ? presidentialNominee(game, contest, contest.cands[call.cand]) : undefined;
  const incumbentParty = contest?.cands.find(candidate => candidate.incumbent)?.party ?? contest?.incumbentParty;
  const deskStatus = contest ? gameRaceDeskStatus(game, contest, !!call) : undefined;
  const statusLabel = deskStatus?.key === 'ready' && game.scenario.assist === 'veteran' ? 'TOO EARLY TO CALL' : deskStatus?.label;
  const band = contest ? call ? call.verdict === 'miscall' ? 'CALL CORRECTION' : projection ? 'PROJECTED WINNER' : 'PROJECTION' : statusLabel : 'ELECTION NIGHT';
  const caption = contest ? call?.verdict === 'miscall' ? `Correction: ${contest.cands[contest.winner].name} wins in ${contest.stateName}. ${network}’s earlier call for ${calledWinner!.last} was incorrect.` : calledWinner ? `${network} projects ${calledWinner.name} in ${contest.stateName}.` : leader ? `${leader.name} leads in the ${kindLabel(contest.kind).toLowerCase()} race in ${contest.stateName}.` : `Awaiting returns in the ${kindLabel(contest.kind).toLowerCase()} race in ${contest.stateName}.` : `${tally.needed} ${kind === 'PRES' ? 'electoral votes' : 'seats'} needed for ${kind === 'PRES' ? 'the presidency' : 'a majority'}. Projections from your decision desk.`;

  const modeSwitcher = <nav className="bc-mode-switcher" aria-label="Broadcast election type">{([['PRES', 'President', game.scenario.modes.pres], ['SEN', 'Senate', game.scenario.modes.sen], ['HOU', 'House', game.scenario.modes.hou], ['GOV', 'Governors', game.scenario.modes.gov]] as const).filter(([, , enabled]) => enabled).map(([mode, label]) => <button key={mode} type="button" aria-pressed={kind === mode} onClick={() => { setKindOverride(mode); select(null); }}>{label}</button>)}</nav>;
  const presidentialSwitcher = <nav className="chamber-view-switch" aria-label="President display"><button type="button" aria-pressed={presidentialView === 'map'} onClick={() => setPresidentialView('map')}>Map</button><button type="button" aria-pressed={presidentialView === 'totals'} onClick={() => setPresidentialView('totals')}>Totals</button></nav>;
  if (!contest && kind === 'PRES' && presidentialView === 'totals') return <section className={`bc-stage bc-stage-chamber ${clean ? 'bc-clean' : ''} ${className}`} aria-label="Live presidential totals broadcast">
    <header className="bc-header"><div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/><h1>PRESIDENT</h1><span className="bc-kicker">ROAD TO 270</span></header>
    <div className="bc-chamber-body"><PresidentialTotals game={game} clean={clean} viewSwitch={clean ? null : presidentialSwitcher}/>{!clean && modeSwitcher}</div>
  </section>;
  if (!contest && kind === 'GOV') return <section className={`bc-stage bc-stage-chamber ${clean ? 'bc-clean' : ''} ${className}`} aria-label="Live governor results broadcast">
    <header className="bc-header"><div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/><h1>GOVERNORS</h1><span className="bc-kicker">STATE BY STATE</span></header>
    <div className="bc-chamber-body"><GovernorGraphic game={game} clean={clean}/>{!clean && modeSwitcher}</div>
  </section>;
  if (!contest && (kind === 'SEN' || kind === 'HOU')) return <section className={`bc-stage bc-stage-chamber ${clean ? 'bc-clean' : ''} ${className}`} aria-label="Live chamber balance of power">
    <header className="bc-header"><div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/><h1>{kind === 'SEN' ? 'SENATE' : 'HOUSE'}</h1><span className="bc-kicker">BALANCE OF POWER</span></header>
    <div className="bc-chamber-body"><ChamberGraphic game={game} kind={kind} clean={clean}/>{!clean && modeSwitcher}</div>
  </section>;
  // Live boards and post-animation results share one layout. The animation
  // itself lives in StateCallProjection and remains a separate layer.
  const landing = projection || !!displayCall;
  const liveOrder = contest ? call ? [call.cand, ...ranked(contest).filter(i => i !== call.cand)] : ranked(contest) : order;
  const liveCandidates = contest ? liveOrder.map(i => presidentialNominee(game, contest, contest.cands[i])) : candidates;
  const houseSwitcher = <nav className="chamber-view-switch" aria-label="House results display"><button type="button" aria-pressed={houseResultsView === 'map'} onClick={() => setHouseResultsView('map')}>Map</button><button type="button" aria-pressed={houseResultsView === 'tiles'} onClick={() => setHouseResultsView('tiles')}>Tiles</button></nav>;
  const labelSwitcher = <button type="button" aria-pressed={nationalLabels} onClick={() => setNationalLabels(v => !v)}>Labels</button>;
  const nationalSwitcher = <><nav className="chamber-view-switch" aria-label="National map detail"><button type="button" aria-pressed={nationalDetail === 'states'} onClick={() => setNationalDetail('states')}>States</button><button type="button" aria-pressed={nationalDetail === 'counties'} onClick={() => setNationalDetail('counties')}>Counties</button>{nationalDetail === 'states' && <button type="button" aria-pressed={nationalCallsOnly} onClick={() => setNationalCallsOnly(v => !v)}>{nationalCallsOnly ? 'Calls' : 'Live leads'}</button>}{labelSwitcher}</nav>{presidentialSwitcher}</>;
  return <MapResults contest={contest} kind={kind} year={year} time={time.time} clean={clean} className={className} detailView={kind === 'HOU' ? houseResultsView : 'map'} showFooter={landing}
    counted={counted} total={contest?.total ?? total} band={band ?? 'ELECTION NIGHT'} caption={caption} needed={tally.needed} otherTally={tally.called[2]} onNational={() => select(null)}
    candidates={liveCandidates.map((candidate, row) => {
      const index = liveOrder[row];
      const partyIdx = candidate.party === 'D' ? 0 : candidate.party === 'R' ? 1 : 2;
      return { candidate, value: contest ? contest.total > 0 ? (contest.votes[index] / contest.total * 100).toFixed(1) : '0.0' : String(tally.called[partyIdx]),
        votes: contest?.votes[index], portrait: <Portrait candidate={candidate} editable={!clean}/>,
        called: !!call && call.cand === index && call.verdict !== 'miscall', hold: candidate.party === incumbentParty,
        lastWon: !!contest && candidate.party === priorWinnerParty(contest) };
    })}
    map={kind === 'HOU' && contest ? houseResultsView === 'tiles' ? <HouseGrid game={game} redesigned clean={clean} onZoomDistrict={race => { select(race.id); setHouseResultsView('map'); requestHouseDistrictZoom(race.state, race.id); }}/> : <HouseDistrictMap game={game} state={contest.state} stateName={contest.stateName} races={contests.filter(race => race.state === contest.state)} selectedDistrictId={contest.id} onSelect={select} onBack={() => select(null)} externalZoom={landing ? null : zoomRequest} zoomSelected={!!game.scenario.observer} clean={clean}/> : <GeoMap game={game} kind={kind as 'PRES' | 'SEN' | 'GOV'} layer="results" broadcast fillContainer hideControls={clean} reportedOnly={!!displayCall} initialZoomState={contest?.state} isolatedState={!!contest} externalZoom={landing ? null : zoomRequest} nationalArtwork={!contest} showLabels={nationalLabels} callsOnly={!contest && nationalCallsOnly} nationalDetail={nationalDetail}/>}
    modes={clean ? null : modeSwitcher} displaySwitch={kind === 'HOU' ? houseSwitcher : !contest && kind === 'PRES' ? nationalSwitcher : labelSwitcher}/>;
}
