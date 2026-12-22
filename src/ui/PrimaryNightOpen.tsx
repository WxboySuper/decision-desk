import { useEffect, type CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { AccessibleDialog } from './AccessibleDialog';
import { primaryClock, primaryDate, raceOffice } from './PrimaryBroadcast';
import { partyOf, type PrimaryParty } from './primary-party';

/** How long the night's opening card stays on air. */
export const PRIMARY_NIGHT_OPEN_MS = 10_000;

type StateRow = { state: string; stateName: string; closeT: number; races: { key: string; office: string; short: string; detail?: string }[] };

function stateRows(contests: Contest[]): StateRow[] {
  const byState = new Map<string, Contest[]>();
  for (const contest of contests) byState.set(contest.state, [...(byState.get(contest.state) ?? []), contest]);
  const order = { PRES: 0, PRES_CD: 0, SEN: 1, GOV: 2, HOU: 3 } as Record<string, number>;
  return [...byState.entries()].map(([state, list]) => {
    const races: StateRow['races'] = [];
    for (const contest of [...list].sort((a, b) => (order[a.kind] ?? 4) - (order[b.kind] ?? 4))) {
      if (contest.kind === 'HOU') continue;
      const caucus = contest.primary?.cycle?.format === 'caucus';
      const pres = contest.kind === 'PRES' || contest.kind === 'PRES_CD';
      races.push({ key: contest.id, office: pres ? (caucus ? 'PRESIDENTIAL CAUCUS' : 'PRESIDENT') : raceOffice(contest), short: pres ? (caucus ? 'CAUCUS' : 'PRES') : contest.kind === 'SEN' ? 'SEN' : 'GOV', detail: contest.primary && !contest.primary.downBallot ? `${contest.primary.delegates} DEL.` : undefined });
    }
    const house = list.filter(contest => contest.kind === 'HOU').length;
    if (house) races.push({ key: `${state}:HOU`, office: 'HOUSE', short: 'HOUSE', detail: `${house} SEAT${house === 1 ? '' : 'S'}` });
    return { state, stateName: list[0].stateName, closeT: Math.min(...list.map(contest => contest.closeT)), races };
  }).sort((a, b) => a.closeT - b.closeT || a.stateName.localeCompare(b.stateName));
}

/** The opening card of a primary night: every state voting tonight, by party, with its races and poll-closing time. */
export function PrimaryNightOpen({ game, date, onClose, embedded = false }: { game: Game; date: string; onClose: () => void; embedded?: boolean }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, PRIMARY_NIGHT_OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [onClose]);
  const contests = game.contests.filter(contest => contest.primary?.date === date);
  const year = String(game.scenario.env.year);
  const parties: (PrimaryParty | undefined)[] = game.scenario.cycleSeason?.parties ?? [undefined];
  const columns = parties.map(party => ({ party, rows: stateRows(contests.filter(contest => !party || partyOf(contest) === party)) })).filter(column => column.rows.length);
  const first = contests.length ? Math.min(...contests.map(contest => contest.closeT)) : game.t;
  const most = Math.max(1, ...columns.map(column => column.rows.length));
  // Two sub-columns once a party has more states than fit one list (Super Tuesday).
  const split = most > 7 ? 2 : 1;
  const perColumn = Math.ceil(most / split);
  const raceCount = contests.length;
  return <AccessibleDialog className="primary-night-open-layer" modal={!embedded} ariaLabel={`Tonight's primaries, ${primaryDate(date)}`} onClose={embedded ? undefined : onClose} onClick={embedded ? undefined : onClose}>
    {!embedded && <button type="button" className="pno-close" aria-label="Close" onClick={e => { e.stopPropagation(); onClose(); }}>Close ×</button>}
    <section className={'bc-stage primary-night-open' + (split > 1 ? ' is-dense' : '')} style={{ '--night-rows': perColumn, '--night-split': split, '--pno-scale': perColumn <= 2 ? 1.75 : perColumn <= 4 ? 1.4 : perColumn <= 6 ? 1.15 : 1 } as CSSProperties}>
      <header className="bc-header"><div className="bc-mark">{year.slice(0, 2)}<span>{year.slice(2)}</span></div><i/><h1>TONIGHT</h1><span className="bc-kicker">{primaryDate(date).toUpperCase()} · PRIMARY NIGHT</span></header>
      <div className="pno-body">
        <div className="pno-band"><b>{raceCount} RACE{raceCount === 1 ? '' : 'S'} IN {new Set(contests.map(contest => contest.state)).size} STATE{new Set(contests.map(contest => contest.state)).size === 1 ? '' : 'S'}</b><span>FIRST POLLS CLOSE {primaryClock(game, first).time} ET</span></div>
        <div className="pno-columns" style={{ '--night-parties': columns.length } as CSSProperties}>{columns.map(column => <section key={column.party ?? 'all'} className={'pno-party' + (column.party ? ` is-${column.party}` : '')}>
          <h2>{column.party === 'D' ? 'DEMOCRATS' : column.party === 'R' ? 'REPUBLICANS' : 'PRIMARIES'}</h2>
          <ol>{column.rows.map((row, i) => <li key={row.state} style={{ '--i': i } as CSSProperties}>
            <div className="pno-state"><b>{row.stateName}</b><time>{primaryClock(game, row.closeT).time}</time></div>
            <div className="pno-races">{row.races.map(race => <span key={race.key} title={race.office}>{split > 1 ? race.short : race.office}{race.detail && <small>{race.detail}</small>}</span>)}</div>
          </li>)}</ol>
        </section>)}</div>
      </div>
    </section>
  </AccessibleDialog>;
}
