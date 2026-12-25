import type { CSSProperties, ReactNode } from 'react';
import type { Candidate, Contest } from '../sim/types';
import { fmtVotes, kindLabel } from './format';
import { fitNameCqw } from './name-fit';
import { RoadTo270Mark } from './RoadTo270Mark';
import { BatchFreshness } from './BatchFreshness';

export interface MapResultCandidate {
  candidate: Candidate;
  value: string;
  votes?: number;
  portrait: ReactNode;
  called: boolean;
  hold: boolean;
  lastWon: boolean;
  color?: string;
}

const COLORS: Record<string, [string, string]> = {
  D: ['#0878c8', '#24488c'], R: ['#df252a', '#870d22'],
  I: ['#9b875a', '#625435'], L: ['#827146', '#55472c'],
  G: ['#39866b', '#235741'], O: ['#66717e', '#39424e'],
};

/** Shared live and post-projection results artwork; animation reels stay separate. */
export function MapResults({ contest, kind, year, time, simT = 0, candidates, counted, total, band, caption, map, modes, displaySwitch, clean, className, needed, otherTally = 0, onNational, detailView = 'map', officeLabel, showFooter = false, footerLabel }: {
  contest?: Contest;
  kind: 'PRES' | 'SEN' | 'HOU' | 'GOV';
  year: string;
  time: string;
  simT?: number;
  candidates: MapResultCandidate[];
  counted: number;
  total: number;
  band: string;
  caption: string;
  map: ReactNode;
  modes: ReactNode;
  displaySwitch?: ReactNode;
  clean: boolean;
  className: string;
  needed: number;
  otherTally?: number;
  onNational: () => void;
  detailView?: 'map' | 'tiles';
  officeLabel?: string;
  showFooter?: boolean;
  footerLabel?: string;
}) {
  const national = !contest;
  const percentIn = Math.min(100, Math.max(0, counted * 100));
  const orderedVotes = [...(contest?.votes ?? [])].sort((a, b) => b - a);
  const difference = (orderedVotes[0] ?? 0) - (orderedVotes[1] ?? 0);
  const called = candidates.some(c => c.called);
  const winner = candidates.find(c => c.called);
  const headerColor = winner ? winner.color ?? COLORS[winner.candidate.party]?.[0] ?? '#465873' : '#243d61';
  const primaryOffice = !!contest?.primary || !!officeLabel?.includes('PRIMARY');
  return <section className={`bc-stage bc-map-results ${national ? 'mr-national' : 'mr-race'} ${detailView === 'tiles' ? 'mr-tiles' : ''} ${clean ? 'bc-clean' : ''} ${showFooter ? 'mr-show-footer' : ''} ${className}`} style={{ '--mr-header-color': headerColor } as CSSProperties} aria-label={primaryOffice ? 'Primary election broadcast' : 'Live election broadcast'}>
    <header className="mr-header">
      {national ? <><div className="mr-national-brand"><img src="/broadcast/decision-desk-mark.svg" alt=""/><div><b>DECISION DESK</b><span>ELECTION NIGHT {year}</span></div></div><RoadTo270Mark needed={needed} year={year}/><div className="mr-national-target"><span>TO WIN</span><b>{needed}</b></div></> : <>
        {called && <span className="mr-header-check" aria-label="Projected winner">✓</span>}
        <div className="mr-location"><h2>{officeLabel ?? kindLabel(kind)}</h2><h1 style={{ '--mr-title-size': `${Math.min(6.4, 90 / contest.stateName.length)}cqw` } as CSSProperties}>{contest.stateName}</h1>{(contest.kind === 'HOU' || contest.kind === 'PRES_CD') && <b className="mr-district">CD{Number(contest.label.split('-').at(-1)) || 'AL'}</b>}</div>
        <div className="mr-reporting"><b>{percentIn.toFixed(1)}<small>% IN</small></b><span><i style={{ width: `${percentIn}%` }}/></span></div>
      </>}
    </header>
    <aside className="mr-scoreboard" aria-label={national ? 'Electoral vote totals' : 'Current race results'}>
      {!national && <>
        <div className="mr-statewide">{contest.kind === 'HOU' ? 'DISTRICTWIDE' : 'STATEWIDE'}</div>
        {!called && <div className="mr-status">{band}</div>}
      </>}
      <div className={`mr-candidates ${candidates.length > 2 ? 'mr-has-others' : ''}`} tabIndex={!national && candidates.length > 2 ? 0 : undefined} aria-label={!national ? 'Candidate results' : undefined}>
        {candidates.map((result, row) => {
          const { candidate } = result;
          const color = result.color ? [result.color, result.color] : COLORS[candidate.party] ?? COLORS.O;
          const first = candidate.name.toLowerCase().endsWith(candidate.last.toLowerCase()) ? candidate.name.slice(0, -candidate.last.length).trim() : candidate.name;
          const wins = national ? Number(result.value) >= needed : result.called;
          const nameSize = fitNameCqw(candidate.last, national ? 2.7 : 2.4, national ? 8.4 : 20.5);
          return <article key={`${candidate.party}:${candidate.name}`} className={`mr-candidate mr-party-${candidate.party} ${wins ? 'mr-winner' : ''}`} style={{ '--mr-party': color[0], '--mr-dark': color[1], '--mr-name-size': `${nameSize}cqw` } as CSSProperties} aria-label={`${candidate.name}, ${result.value}${national ? ' electoral votes' : `% · ${fmtVotes(result.votes ?? 0)} votes`}`}>
            <div className="mr-portrait">{result.portrait}</div>
            <div className="mr-person">
              {!national && <small className="mr-first-name">{first}</small>}<strong>{candidate.last}</strong>
              {!national && <><span className="mr-votes">{fmtVotes(result.votes ?? 0)}</span><div className="mr-badges">{candidate.incumbent ? <span>INCUMBENT</span> : result.called && !result.hold ? <span className="mr-gain">+ GAIN</span> : result.lastWon ? <span>2024 WIN</span> : null}</div></>}
            </div>
            <div className="mr-numbers">{national && wins && <span className="mr-win-check" aria-label="Projected winner">✓</span>}<b style={!national && result.value.length > 4 ? { fontSize: '4.5cqw' } : undefined}>{result.value}{!national && <small>%</small>}</b></div>
            {!national && wins && <div className="mr-projected-banner"><span aria-hidden="true">✓</span> PROJECTED WINNER</div>}
            {!national && row === 1 && contest.total > 0 && <div className="mr-difference">DIFFERENCE: <b>{fmtVotes(difference)}</b></div>}
          </article>;
        })}
      </div>
      {!national && <p className="mr-caption">{caption}</p>}
    </aside>
    <section className="mr-map" aria-label={primaryOffice ? 'Primary state and county map' : kind === 'HOU' ? 'House races' : 'Interactive state and county map'}>
      {!national && <h3 className="mr-map-heading">{detailView === 'tiles' ? 'HOUSE DISTRICTS' : kind === 'HOU' ? 'LEADING IN DISTRICT' : 'LEADING IN COUNTY'}</h3>}
      {map}
      <BatchFreshness contest={contest} now={simT}/>
      {clean ? null : <div className="mr-map-tools">{!national && <button type="button" onClick={onNational}>← National results</button>}{displaySwitch}</div>}
      {modes}
    </section>
    <footer className="mr-footer"><span>{footerLabel ?? (national ? `${needed} TO WIN${otherTally ? ` · OTHER ${otherTally}` : ''}` : contest.ev ? `${contest.ev} ELECTORAL VOTES` : contest.title)}</span><span>{national ? `${percentIn.toFixed(1)}% COUNTED · ` : ''}{fmtVotes(total)} VOTES REPORTED</span><time>{time} ET</time></footer>
  </section>;
}
