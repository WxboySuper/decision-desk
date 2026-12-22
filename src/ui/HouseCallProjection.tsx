import { useEffect, useState, type CSSProperties } from 'react';
import type { Candidate, Contest } from '../sim/types';
import { Portrait } from './Broadcast';
import { fmtPct, PARTY_NAME, partyColor } from './format';
import { loadDistricts, type HouseDistrict } from './HouseDistrictMap';
import { fitBounds } from './mapGeometry';
import { preloadCallPortrait, preloadStateCallArtwork } from './StateCallProjection';
import type { StateCallResults } from './state-call-results';
import { fitNameCqw } from './name-fit';

const MAP_WIDTH = 800;
const MAP_HEIGHT = 600;

export function HouseCallDistricts({ districts, label }: { districts: HouseDistrict[]; label: string }) {
  if (!districts.length) return null;
  const called = districts.find(district => district.id === label);
  const neighbors = districts.filter(district => district !== called);
  const aspect = MAP_WIDTH / MAP_HEIGHT;
  const [x, y, width] = fitBounds([
    Math.min(...districts.map(district => district.bbox[0])),
    Math.min(...districts.map(district => district.bbox[1])),
    Math.max(...districts.map(district => district.bbox[2])),
    Math.max(...districts.map(district => district.bbox[3])),
  ], aspect);
  const scale = MAP_WIDTH / width;
  let zoom: CSSProperties | undefined;
  if (called && neighbors.length) {
    const [seatX, seatY, seatWidth] = fitBounds(called.bbox, aspect);
    const seatScale = MAP_WIDTH / seatWidth;
    zoom = {
      '--house-call-zoom-x': `${(x - seatX) * seatScale}px`,
      '--house-call-zoom-y': `${(y - seatY) * seatScale}px`,
      '--house-call-zoom-scale': seatScale / scale,
    } as CSSProperties;
  }
  return <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} aria-hidden="true">
    <g className="house-call-camera" data-house-camera={zoom ? 'zoom' : 'fixed'} style={zoom}>
      <g transform={`scale(${scale}) translate(${-x} ${-y})`}>
        {neighbors.map(district => <path key={district.id} data-house-call-district={district.id} className="house-call-neighbor" d={district.d}/>)}
        {called && <path data-house-call-district={called.id} className="house-call-seat" d={called.d}/>}
      </g>
    </g>
  </svg>;
}

export function HouseCallProjection({ contest, candidate, candidateIndex, results, network, year, onReady }: {
  contest: Contest; candidate: Candidate; candidateIndex: number; results: StateCallResults;
  network: string; year: number; onReady: () => void;
}) {
  const [districts, setDistricts] = useState<HouseDistrict[]>([]);
  const [ready, setReady] = useState(false);
  const incumbent = contest.incumbentParty;
  const seatResult = incumbent == null ? null : incumbent === candidate.party ? 'HOLD' : 'PICKUP';
  const votes = results.votes[candidateIndex] ?? 0;
  const opponentVotes = Math.max(0, ...results.votes.filter((_, index) => index !== candidateIndex));
  const share = results.total > 0 ? fmtPct(votes / results.total) : '—';
  const margin = results.total > 0 ? (votes - opponentVotes) / results.total * 100 : null;
  const marginLabel = margin == null ? '—' : `${margin > 0 ? '+' : ''}${margin.toFixed(1)} pts`;
  const hasLastName = candidate.name.toLowerCase().endsWith(candidate.last.toLowerCase());
  const first = hasLastName ? candidate.name.slice(0, -candidate.last.length).trim() : '';
  const last = hasLastName ? candidate.last : candidate.name;
  const style = {
    '--state-call-party': partyColor(candidate.party),
    '--state-call-title-size': `${Math.min(10.5, 110 / Math.max(6, contest.label.length))}cqw`,
    '--state-call-first-size': `${fitNameCqw(first, 5, 60)}cqw`,
    '--state-call-last-size': `${fitNameCqw(last, 9, 60)}cqw`,
  } as CSSProperties;

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setReady(true);
      onReady();
      return;
    }
    let cancelled = false;
    let frame = 0;
    Promise.allSettled([
      preloadStateCallArtwork(),
      preloadCallPortrait(candidate),
      loadDistricts().then(geometry => {
        if (!cancelled) setDistricts(geometry.states[contest.state] ?? []);
      }),
    ]).then(() => {
      if (cancelled) return;
      // Let the browser paint the prepared artwork before starting the reel clock.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          setReady(true);
          onReady();
        });
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [contest.state, candidate, onReady]);

  return <section className="state-call-art house-call-art" data-house-call-art data-ready={ready ? 'true' : 'false'} style={style} aria-busy={!ready} aria-label={`${contest.label}: ${candidate.name}, projected winner`} data-party={candidate.party}>
    <div className="state-call-stars" aria-hidden="true"/>
    <div className="state-call-winner">
      <header className="state-call-heading">
        <div><span>U.S. House · {contest.stateName}</span><h3>{contest.label}</h3></div>
        <div className="state-call-year"><img src="/broadcast/decision-desk-mark.svg" alt=""/><span>{String(year).slice(0, 2)}<b>{String(year).slice(2)}</b></span></div>
      </header>
      <div className="state-call-ribbon">
        <svg viewBox="0 0 100 100" aria-hidden="true"><path d="M9 50 38 79 90 8"/></svg>
        <span>Projected winner</span>
        {seatResult && <strong className="house-call-seat-result">{seatResult}</strong>}
      </div>
      <div className="state-call-name">{first && <span>{first}</span>}<strong>{last}</strong></div>
      <div className="state-call-portrait"><Portrait candidate={candidate} editable={false}/></div>
      <dl className="house-call-stats">
        <div><dt>Reported vote</dt><dd>{share}</dd></div>
        <div><dt>Reported margin</dt><dd>{marginLabel}</dd></div>
      </dl>
      <div className="state-call-rule" aria-hidden="true"><i/><i/></div>
      <footer className="state-call-footer">
        <span><b>{candidate.party}</b>{PARTY_NAME[candidate.party]}</span>
        <div><strong>{network}</strong><span>Projection</span></div>
      </footer>
    </div>
    <div className="state-call-intro house-call-intro" aria-hidden="true">
      <div className="house-call-intro-text"><span>U.S. House</span><strong>{contest.stateName}</strong><b>{contest.label}</b></div>
      <div className="house-call-intro-map">
        {districts.length ? <HouseCallDistricts districts={districts} label={contest.label}/> : <span>{contest.state}</span>}
      </div>
      <div className="state-call-intro-network">{network}<span>Projection</span></div>
      <div className="state-call-stripes"><i/><i/><i/></div>
    </div>
  </section>;
}
