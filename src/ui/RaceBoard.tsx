import { useEffect, useMemo, useState } from 'react';
import { usePersistedState } from './persisted-state';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall, IconButton, pLabel, PctBar, rivalCalledCount } from './common';
import { fmtCloseHour, fmtPct, kindLabel, leaderIdx, leadMargin, partyColor, ratingLabel } from './format';
import { useUi } from './store';
import { gameRaceDeskStatus } from './election-bulletins';
import { MARKS, useRaceNotes, type MarkKind } from './race-notes';
import { matchesFullRaceListStatus, type FullRaceListStatus } from './LiveSidebar';
import { RaceStatusAction, RaceStatusBadge, type RaceStatusFor } from './RaceListStatus';

type SortKey = 'weight' | 'pct' | 'margin' | 'close' | 'p';
const PAGE_SIZE = 25;

export interface RaceBoardProps {
  /** Remember filters, sort and search under this key (session) so they survive unmounting. */
  persistKey?: string;
  game: Game;
  fullFilters?: boolean;
  marks?: Record<string, Partial<Record<MarkKind, number>>>;
  markReason?: (contestId: string, mark: MarkKind) => string;
  labels?: { called?: string; marksGroup?: string };
  statusFor?: RaceStatusFor;
}

export function RaceBoard({ game, fullFilters, marks, markReason, labels, persistKey, statusFor }: RaceBoardProps) {
  const { selected, select } = useUi();
  const notes = useRaceNotes(game);
  const filterMarks = marks ?? notes.marks;
  const [kind, setKind] = usePersistedState<'ALL' | 'PRES' | 'SEN' | 'HOU' | 'GOV'>(persistKey && `${persistKey}:kind`, 'ALL');
  const [status, setStatus] = usePersistedState<FullRaceListStatus>(persistKey && `${persistKey}:status`, fullFilters ? 'live' : 'open');
  const [sort, setSort] = usePersistedState<SortKey>(persistKey && `${persistKey}:sort`, 'weight');
  const [q, setQ] = usePersistedState(persistKey && `${persistKey}:q`, '');
  const [page, setPage] = useState(0);
  const showModel = game.scenario.assist !== 'veteran';

  const rows = useMemo(() => {
    let r = game.contests.filter((c) => {
      if (kind === 'PRES' && c.kind !== 'PRES' && c.kind !== 'PRES_CD') return false;
      if (kind === 'SEN' && c.kind !== 'SEN') return false;
      if (kind === 'HOU' && c.kind !== 'HOU') return false;
      if (kind === 'GOV' && c.kind !== 'GOV') return false;
      if ((fullFilters || status === 'deskCalled') && !matchesFullRaceListStatus(game, c, status, filterMarks, undefined, statusFor)) return false;
      const k = activeCall(game, c);
      if (!fullFilters && status === 'open' && k) return false;
      if (!fullFilters && status === 'closed' && game.t < c.closeT) return false;
      if (!fullFilters && status === 'called' && !k) return false;
      if (!fullFilters && status === 'star' && !game.starred.has(c.id)) return false;
      if (!fullFilters && status === 'rival' && (k || rivalCalledCount(c) === 0)) return false;
      if (q && !(c.title.toLowerCase().includes(q.toLowerCase()) || c.state.toLowerCase() === q.toLowerCase())) return false;
      return true;
    });
    const cmp: Record<SortKey, (a: Contest, b: Contest) => number> = {
      weight: (a, b) => b.weight - a.weight || a.closeT - b.closeT,
      pct: (a, b) => b.pctIn - a.pctIn,
      margin: (a, b) => (a.total > 0 ? leadMargin(a) : 9) - (b.total > 0 ? leadMargin(b) : 9),
      close: (a, b) => a.closeT - b.closeT,
      p: (a, b) => (b.model?.p ?? 0) - (a.model?.p ?? 0),
    };
    r = [...r].sort(cmp[sort]);
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.getVersion(), kind, status, sort, q, fullFilters, filterMarks, statusFor]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageStart = currentPage * PAGE_SIZE;
  const shownRows = rows.slice(pageStart, pageStart + PAGE_SIZE);
  useEffect(() => setPage(0), [kind, status, sort, q]);
  useEffect(() => setPage(previous => Math.min(previous, pageCount - 1)), [pageCount]);

  return (
    <div className="board">
      <div className="chips">
        {(['ALL', 'PRES', 'SEN', 'HOU', 'GOV'] as const).filter(k => k !== 'GOV' || game.scenario.modes.gov).map((k) => (
          <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>
            {k === 'ALL' ? 'All' : kindLabel(k)}
          </button>
        ))}
      </div>
      <div className="desk-filter-row">
        <label>Show <select aria-label="Race status" value={status} onChange={e => setStatus(e.target.value as FullRaceListStatus)}>
          {fullFilters ? <>
            <option value="live">Polls closed, uncalled</option>{game.scenario.playMode === 'turn' && <option value="new">New votes this turn</option>}<option value="open">Uncalled</option><option value="all">All races</option><option value="closed">Polls closed</option><option value="called">{labels?.called ?? 'Your calls'}</option>{!game.scenario.observer && <option value="rival">Rivals ahead</option>}<option value="star">Watching</option><option value="marked">Anything marked</option>{MARKS.map(mark => <option key={mark.kind} value={mark.kind}>{labels?.marksGroup ? `${labels.marksGroup}: ${mark.label}` : mark.label}</option>)}
          </> : <>
            <option value="open">Uncalled races</option><option value="all">All races</option><option value="closed">Polls closed</option><option value="called">{labels?.called ?? 'Your calls'}</option>{!game.scenario.observer && <option value="rival">Rivals ahead</option>}<option value="star">Watching</option>
          </>}
          {statusFor && <option value="deskCalled">Desk called, not aired</option>}
        </select></label>
        <label className="muted small">
          Sort{' '}
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="weight">Importance</option>
            <option value="pct">% in</option>
            <option value="margin">Closest</option>
            <option value="close">Poll close</option>
            {showModel && <option value="p">Model confidence</option>}
          </select>
        </label>
        <input className="search" aria-label="Search races" placeholder="Search race / state…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="tablewrap">
        <table className="tbl">
          <thead>
            <tr>
              <th></th>
              <th>Race</th>
              <th>Pre-election</th>
              <th>Leader</th>
              <th className="r">Margin</th>
              <th>% in</th>
              {showModel && <th className="r">Model</th>}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((c) => {
              const li = leaderIdx(c);
              const k = activeCall(game, c);
              const closed = game.t >= c.closeT;
              const supplied = statusFor?.(c);
              const rawStatus = gameRaceDeskStatus(game, c, !!k);
              const deskStatus = rawStatus.key === 'ready' && !showModel ? { key: 'too-early', label: 'TOO EARLY TO CALL' } : rawStatus;
              return (
                <tr key={c.id} className={selected === c.id ? 'sel' : ''} onClick={() => select(c.id)}>
                  <td>
                    <IconButton
                      className={'star' + (game.starred.has(c.id) ? ' on' : '')}
                      label={`Watch ${c.title}`}
                      icon="★"
                      pressed={game.starred.has(c.id)}
                      onClick={(e) => {
                        e.stopPropagation();
                        game.toggleStar(c.id);
                      }}
                    />
                  </td>
                  <td>
                    <button className="race-title-button" onClick={event => { event.stopPropagation(); select(c.id); }}>{c.title}</button>
                    {c.kind === 'PRES' || c.kind === 'PRES_CD' ? <small className="ev"> {c.ev} EV</small> : null}
                    {marks && MARKS.some(mark => marks[c.id]?.[mark.kind] !== undefined) && <span className="live-row-marks">{MARKS.filter(mark => marks[c.id]?.[mark.kind] !== undefined).map(mark => <i key={mark.kind} className={`mark-dot ${mark.kind}`} title={markReason?.(c.id, mark.kind) ?? mark.label}>{mark.label}</i>)}</span>}
                  </td>
                  <td className="muted">{ratingLabel(c)}</td>
                  <td>
                    {li >= 0 ? (
                      <span style={{ color: partyColor(c.cands[li].party) }}>
                        {c.cands[li].last} ({c.cands[li].party})
                      </span>
                    ) : (
                      <span className="muted">{closed ? 'awaiting votes' : `closes ${fmtCloseHour(c.closeT)}`}</span>
                    )}
                  </td>
                  <td className="r" aria-label={`Margin ${c.total > 0 ? fmtPct(leadMargin(c)) : 'unavailable'}`} title="Margin">{c.total > 0 ? fmtPct(leadMargin(c)) : '—'}</td>
                  <td>
                    <PctBar pct={c.pctIn} /> <small>{c.total > 0 ? fmtPct(c.pctIn, 0) : ''}</small>
                  </td>
                  {showModel && <td className="r">{c.model && c.total > 0 ? pLabel(c.model.p) : '—'}</td>}
                  <td>
                    {supplied ? (
                      <div className="race-list-status-actions">
                        <RaceStatusBadge status={supplied} />
                        {supplied.action && <RaceStatusAction action={supplied.action} />}
                      </div>
                    ) : k ? (
                      <span className="badge called" style={{ background: partyColor(c.cands[k.cand].party) }}>
                        CALLED {c.cands[k.cand].last}
                      </span>
                    ) : rivalCalledCount(c) > 0 ? (
                      <><span className="badge rival">{rivalCalledCount(c)} rival call{rivalCalledCount(c) > 1 ? 's' : ''}</span><small className="race-desk-status">{deskStatus.label}</small></>
                    ) : (
                      <span className={`badge race-desk-status ${deskStatus.key}`}>{deskStatus.label}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted pad">No races match.</p>}
      </div>
      <footer className="desk-pagination" aria-label="Race list pages">
        <span role="status">{rows.length ? `Showing ${pageStart + 1}–${pageStart + shownRows.length} of ${rows.length} races` : '0 races'}</span>
        <div>
          <button className="btn" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>← Previous</button>
          <span>Page {currentPage + 1} of {pageCount}</span>
          <button className="btn" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next →</button>
        </div>
      </footer>
    </div>
  );
}
