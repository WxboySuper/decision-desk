import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Candidate, Contest } from '../sim/types';
import { Portrait } from './Broadcast';
import { loadDistricts } from './HouseDistrictMap';
import { preloadGeo } from './GeoMap';
import { loadCountyGeometry, type CountyGeometry } from './mapGeometry';
import { primaryProjectionFacts } from './primary-projection';
import { fitNameCqw } from './name-fit';
import { PresidentialStateResults } from './PresidentialStateResults';
import { loadPortraitSource } from './portrait-store';
import type { StateCallResults } from './state-call-results';

const COLORS: Record<string, string> = { D: '#3694db', R: '#e53239', I: '#a77619', L: '#8060b0', G: '#19844d', O: '#566575' };
const PARTIES: Record<string, string> = { D: 'Democrat', R: 'Republican', I: 'Independent', L: 'Libertarian', G: 'Green', O: 'Other' };
type StateShape = { d: string; bbox: number[] };

let assetsReady: Promise<unknown> | undefined;
function decode(source: string) {
  const image = new Image();
  image.src = source;
  return image.decode().catch(() => {});
}
export function preloadStateCallArtwork() {
  return assetsReady ??= Promise.allSettled([
    ...[300, 750, 900].map(weight => document.fonts.load(`${weight} 96px PresidentialCondensed`, 'PROJECTED WINNER')),
    document.fonts.load('400 96px ElectionReference', 'EXPECTED VOTE'),
    document.fonts.load('700 96px StateResultCondensed', 'INDIANA 63.7'),
    decode('/broadcast/decision-desk-mark.svg'),
  ]);
}

export function preloadCallPortrait(candidate: Candidate) {
  return loadPortraitSource(candidate).then(source => source ? decode(source) : undefined);
}

function StateSilhouette({ shape, state }: { shape: StateShape | null; state: string }) {
  if (!shape) return <span className="state-call-map-fallback">{state}</span>;
  const [x0, y0, x1, y1] = shape.bbox;
  const pad = Math.max(x1 - x0, y1 - y0) * .035;
  return <svg viewBox={`${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`} aria-hidden="true"><path d={shape.d}/></svg>;
}

/** The build-up's map: the state's counties, all blank, so nothing shows a party before the reveal. */
export function BlankCountyMap({ geometry, state }: { geometry: CountyGeometry; state: string }) {
  const shape = geometry.states[state];
  if (!shape) return null;
  const [x0, y0, x1, y1] = shape.bbox;
  const pad = Math.max(x1 - x0, y1 - y0) * .035;
  return <svg className="state-call-intro-counties" viewBox={`${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`} aria-hidden="true">
    {(geometry.counties[state] ?? []).map(county => <path key={county.id} d={county.d}/>)}
  </svg>;
}

/** The stage is fixed throughout: only decorative wipes, opacity, and the check stroke animate. */
export function StateCallProjection({ contest, candidate, candidates = contest.cands, candidateIndex, results, network, year, onReady, artRef }: {
  contest: Contest; candidate: Candidate; network: string; year: number; onReady: () => void;
  candidates?: Candidate[]; candidateIndex?: number;
  results?: StateCallResults;
  artRef: RefObject<HTMLElement | null>;
}) {
  const [ready, setReady] = useState(false);
  const [shape, setShape] = useState<StateShape | null>(null);
  const [counties, setCounties] = useState<CountyGeometry | null>(null);
  const readyCallback = useRef(onReady);
  readyCallback.current = onReady;
  const presidential = contest.kind === 'PRES' || contest.kind === 'PRES_CD';
  const primary = primaryProjectionFacts(contest, candidate);
  const comparison = presidential && !primary;
  const winnerIndex = candidateIndex ?? Math.max(0, candidates.findIndex(person => person.name === candidate.name && person.party === candidate.party));
  const district = contest.kind === 'PRES_CD' || contest.kind === 'HOU';
  const office = primary ? primary.downBallot ? `${primary.party} ${primary.office} PRIMARY` : `${primary.party} PRIMARY` : presidential ? 'PRESIDENT' : contest.kind === 'SEN' ? 'U.S. SENATE' : contest.kind === 'GOV' ? 'GOVERNOR' : 'U.S. HOUSE';
  const incumbentParty = contest.cands.find(person => person.incumbent)?.party ?? contest.incumbentParty;
  const seatResult = incumbentParty ? candidate.party === incumbentParty ? 'HOLD' : 'FLIP' : 'WIN';
  const first = candidate.name.toLocaleLowerCase().endsWith(candidate.last.toLocaleLowerCase())
    ? candidate.name.slice(0, -candidate.last.length).trim() : candidate.name;
  const style = {
    '--state-call-party': primary?.color ?? COLORS[candidate.party] ?? COLORS.O,
    '--state-call-title-size': `${Math.min(10.5, 122 / Math.max(7, contest.stateName.length))}cqw`,
    '--state-call-first-size': `${fitNameCqw(first, 6, 60)}cqw`,
    '--state-call-last-size': `${fitNameCqw(candidate.last, 11.5, 60)}cqw`,
  } as CSSProperties;

  useEffect(() => {
    let cancelled = false, frame = 0, secondFrame = 0;
    const portraits = (comparison ? candidates : [candidate]).map(preloadCallPortrait);
    Promise.allSettled([
      preloadStateCallArtwork(), ...portraits,
      contest.kind === 'HOU'
        ? loadDistricts().then(geo => { if (!cancelled) setShape(geo.states[contest.state]?.find(d => d.id === contest.label) ?? null); })
        : preloadGeo().then(geo => { if (!cancelled) setShape(geo.states[contest.state] ?? null); }),
      contest.kind !== 'HOU' ? loadCountyGeometry().then(geometry => { if (!cancelled) setCounties(geometry); }) : Promise.resolve(),
    ]).then(() => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (cancelled) return;
          setReady(true);
          readyCallback.current();
        });
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
  }, [contest.state, candidate.name, candidate.party]);

  return <section className="state-call-art" data-state-call-art data-ready={ready ? 'true' : 'false'} ref={artRef} style={style} aria-busy={!ready} aria-label={`${contest.stateName}: ${candidate.name}, projected winner`} data-party={primary ? undefined : candidate.party}>
    <div className="state-call-stars" aria-hidden="true"/>
    {comparison ? <PresidentialStateResults contest={contest} candidates={candidates} winner={winnerIndex} results={results}/> : <div className="state-call-winner">
      <header className="state-call-heading"><div><span>{office}{district ? ` · ${contest.label}` : ''}</span><h3>{contest.stateName}</h3></div><div className="state-call-year"><img src="/broadcast/decision-desk-mark.svg" alt=""/><span>{String(year).slice(0, 2)}<b>{String(year).slice(2)}</b></span></div></header>
      <div className="state-call-ribbon"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M9 50 38 79 90 8"/></svg><span>PROJECTED WINNER</span></div>
      <div className="state-call-name"><span>{first}</span><strong>{candidate.last}</strong></div>
      <div className="state-call-portrait"><Portrait candidate={candidate} editable={false}/></div>
      <div className="state-call-award"><div className="state-call-map"><StateSilhouette shape={shape} state={contest.state}/></div><div>{primary?.downBallot ? <><strong className="state-call-seat">NOMINEE</strong><span>{primary.party} NOMINEE{contest.kind === 'GOV' ? ' FOR GOVERNOR' : contest.kind === 'SEN' ? ' FOR U.S. SENATE' : ` · ${contest.label}`}</span></> : primary ? <><strong>{primary.delegates}</strong><span>{primary.delegateLabel}<small>OF {primary.totalDelegates}</small></span></> : presidential ? <><strong>{contest.ev}</strong><span>ELECTORAL {contest.ev === 1 ? 'VOTE' : 'VOTES'}</span></> : <><strong className="state-call-seat">{seatResult}</strong><span>{contest.kind === 'GOV' ? 'GOVERNOR' : `${office} SEAT`}</span></>}</div></div>
      <div className="state-call-rule" aria-hidden="true"><i/><i/></div>
      <footer className="state-call-footer"><span><b>{candidate.party}</b>{PARTIES[candidate.party]}</span><div><strong>{network}</strong><span>PROJECTION</span></div></footer>
    </div>}
    <div className="state-call-intro" aria-hidden="true">
      <div className={counties && contest.kind !== 'HOU' && counties.states[contest.state] ? 'state-call-intro-map has-counties' : 'state-call-intro-map'}>{counties && contest.kind !== 'HOU' && counties.states[contest.state]
        ? <BlankCountyMap geometry={counties} state={contest.state}/>
        : <StateSilhouette shape={shape} state={contest.state}/>}</div>
      <div className="state-call-intro-title"><span>{office}{district ? ` · ${contest.label}` : ''}</span><strong>{contest.stateName}</strong><p>{primary?.downBallot ? `${primary.party} NOMINATION` : primary ? `${primary.totalDelegates} DELEGATES AT STAKE` : presidential ? `${contest.ev} ELECTORAL ${contest.ev === 1 ? 'VOTE' : 'VOTES'}` : contest.kind === 'GOV' ? 'GOVERNOR PROJECTION' : 'BALANCE OF POWER'}</p></div>
      <div className="state-call-intro-network">{network}<span>PROJECTION</span></div>
      <div className="state-call-stripes"><i/><i/><i/></div>
    </div>
  </section>;
}
