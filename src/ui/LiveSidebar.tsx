import { ratingLabel } from './format';
import { useEffect, useMemo, useState } from 'react';
import { usePersistedState } from './persisted-state';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { activeCall, IconButton, pLabel, PctBar, rivalCalledCount } from './common';
import { fmtCloseHour, fmtPct, kindLabel, leaderIdx, leadMargin, partyColor } from './format';
import { gameRaceDeskStatus } from './election-bulletins';
import { useGameVersion, useUi } from './store';
import { requestBoardKind, requestHouseDistrictZoom, requestMapZoom } from './live-zoom';
import { hasNewVotes, isUnread, markSeen, useReadTurns } from './race-seen';
import { MARKS, useRaceNotes, type MarkKind } from './race-notes';
import { MarkChips } from './RaceNotes';
import { RaceStatusAction, RaceStatusBadge, type RaceStatusFor } from './RaceListStatus';
import { raceReads, type RaceRead } from './race-read';
import { RaceReadChips } from './RaceReadChips';
import { DESK_MARK_THRESHOLDS } from './desk-marks';

/** Lab prototype: a race list docked beside the live board. Clicking a race puts it on the board. */
export type SidebarSide = 'left' | 'right' | 'off';
const SIDE_KEY = 'lab.liveSidebar';
type SortKey = 'p' | 'margin' | 'pct' | 'weight' | 'close' | 'gap';
type Status = 'live' | 'new' | 'open' | 'all' | 'closed' | 'called' | 'deskCalled' | 'rival' | 'star' | 'desk' | 'marked' | 'changes' | MarkKind;
export type FullRaceListStatus = Status;
type KindFilter = 'ALL' | 'PRES' | 'SEN' | 'HOU' | 'GOV';
const STEP = 40;

export function matchesFullRaceListStatus(game: Game, contest: Contest, status: FullRaceListStatus, marks: Record<string, Partial<Record<MarkKind, number>>>, deskWatch?: ReadonlySet<string>, statusFor?: RaceStatusFor): boolean {
  const call = activeCall(game, contest);
  if (status === 'new') return !call && hasNewVotes(game, contest);
  if (status === 'live') return !call && game.t >= contest.closeT;
  if (status === 'open') return !call;
  if (status === 'all') return true;
  if (status === 'closed') return game.t >= contest.closeT;
  if (status === 'called') return !!call;
  if (status === 'deskCalled') {
    const supplied = statusFor?.(contest);
    return supplied?.key !== undefined ? supplied.key === 'deskCalled' : !!supplied && !call && !!game.deskCallFor(contest.id);
  }
  if (status === 'rival') return !call && rivalCalledCount(contest) > 0;
  if (status === 'star') return game.starred.has(contest.id) || !!deskWatch?.has(contest.id);
  if (status === 'desk') return !!deskWatch?.has(contest.id);
  if (status === 'marked') return game.starred.has(contest.id) || Object.keys(marks[contest.id] ?? {}).length > 0;
  // Changes come from the race reads, which the list applies itself (see rows).
  if (status === 'changes') return false;
  return marks[contest.id]?.[status] !== undefined;
}

export function readSidebarSide(): SidebarSide {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(SIDE_KEY);
    return value === 'left' || value === 'off' ? value : 'right';
  } catch { return 'right'; }
}
export function saveSidebarSide(side: SidebarSide) {
  try { localStorage.setItem(SIDE_KEY, side); } catch { /* the choice just will not persist */ }
}

export interface LiveSidebarProps {
  /** Remember filters, sort and search under this key (session) so they survive unmounting. */
  persistKey?: string;
  game: Game;
  side: Exclude<SidebarSide, 'off'>;
  onSide?: (side: SidebarSide) => void;
  marks?: Record<string, Partial<Record<MarkKind, number>>>;
  deskWatch?: ReadonlySet<string>;
  onHideDeskRace?: (id: string) => void;
  markReason?: (contestId: string, mark: MarkKind) => string;
  labels?: { called?: string; marksGroup?: string };
  defaultStatus?: 'live' | 'all';
  search?: string;
  renderRowAction?: (contest: Contest) => React.ReactNode;
  statusFor?: RaceStatusFor;
  /** Also show each race's plain-fact reads (margin, pre-night expectation, pace, changes). */
  reads?: boolean;
}

export function LiveSidebar({ game, side, onSide, marks, markReason, deskWatch, onHideDeskRace, labels, persistKey, defaultStatus = 'live', search = '', renderRowAction, statusFor, reads = false }: LiveSidebarProps) {
  const version = useGameVersion(game);
  const notes = useRaceNotes(game);
  const rowMarks = marks ?? notes.marks;
  // The game mutates in place, so the version is the real dependency.
  const readMap = useMemo(() => reads ? raceReads(game.contests, game.t, {
    settled: c => !!activeCall(game, c) || !!game.deskCallFor(c.id),
    marks: c => Object.keys(rowMarks[c.id] ?? {}) as MarkKind[],
    callThreshold: game.deskCallThreshold ?? DESK_MARK_THRESHOLDS.callThreshold,
  }) : null, [version, reads, rowMarks]);
  const readTurns = useReadTurns(game);
  const turnMode = game.scenario.playMode === 'turn';
  const { selected, select, inspectRace } = useUi();
  // Whatever is on the board right now counts as looked at.
  useEffect(() => {
    const watched = selected ? game.byId.get(selected) : undefined;
    if (watched) markSeen(game, watched);
  }, [game, selected, version]);
  const [kind, setKind] = usePersistedState<KindFilter>(persistKey && `${persistKey}:kind`, 'ALL');
  const [status, setStatus] = usePersistedState<Status>(persistKey && `${persistKey}:status`, defaultStatus);
  const [sort, setSort] = usePersistedState<SortKey>(persistKey && `${persistKey}:sort`, 'p');
  const [q, setQ] = usePersistedState(persistKey && `${persistKey}:q`, '');
  const [limit, setLimit] = useState(STEP);
  const [labelling, setLabelling] = useState<string | null>(null);
  const showModel = game.scenario.assist !== 'veteran';
  const primaries = game.contests.some(c => c.primary);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = game.contests.filter(c => {
      if (kind === 'PRES' && c.kind !== 'PRES' && c.kind !== 'PRES_CD') return false;
      if (kind !== 'ALL' && kind !== 'PRES' && c.kind !== kind) return false;
      if (status === 'changes') { if (!readMap?.get(c.id)?.changed) return false; }
      else if (!matchesFullRaceListStatus(game, c, status, rowMarks, deskWatch, statusFor)) return false;
      if (needle && !(c.title.toLowerCase().includes(needle) || c.state.toLowerCase() === needle)) return false;
      if (search && !`${c.title} ${c.state} ${c.id}`.toLowerCase().includes(search)) return false;
      return true;
    });
    const modelScore = (c: Contest) => (c.total > 0 ? c.model?.p ?? 0 : -1);
    const gapOf = (c: Contest) => readMap?.get(c.id)?.gapPts ?? -1;
    const compare: Record<SortKey, (a: Contest, b: Contest) => number> = {
      p: (a, b) => modelScore(b) - modelScore(a) || b.weight - a.weight,
      margin: (a, b) => (a.total > 0 ? leadMargin(a) : 9) - (b.total > 0 ? leadMargin(b) : 9),
      pct: (a, b) => b.pctIn - a.pctIn,
      weight: (a, b) => b.weight - a.weight || a.closeT - b.closeT,
      close: (a, b) => a.closeT - b.closeT || b.weight - a.weight,
      gap: (a, b) => gapOf(b) - gapOf(a) || b.weight - a.weight,
    };
    return [...list].sort(compare[sort]);
    // The game mutates in place, so the version is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, kind, status, sort, q, rowMarks, search, deskWatch, statusFor, readMap]);

  const shown = rows.slice(0, limit);
  // Primaries list only the offices that are holding one; the general follows the chosen modes.
  const kinds = (['ALL', 'PRES', 'SEN', 'GOV', 'HOU'] as const).filter(k => primaries ? k === 'ALL' || game.contests.some(c => c.kind === k) : k !== 'GOV' || game.scenario.modes.gov);

  return (
    <aside className={'live-sidebar side-' + side} aria-label="Race list">
      <header className="live-sidebar-head">
        <b>RACES</b>
        <span className="live-sidebar-count">{rows.length}</span>
        {onSide && <div className="live-sidebar-side" role="group" aria-label="Sidebar position">
          <IconButton className={side === 'left' ? 'on' : ''} label="Dock race list left" title="Dock left" icon="◧" pressed={side === 'left'} onClick={() => onSide('left')} />
          <IconButton className={side === 'right' ? 'on' : ''} label="Dock race list right" title="Dock right" icon="◨" pressed={side === 'right'} onClick={() => onSide('right')} />
          <IconButton label="Hide race list" title="Hide race list" icon="×" onClick={() => onSide('off')} />
        </div>}
      </header>
      <div className="live-sidebar-filters">
        <div className="live-sidebar-chips">
          {kinds.map(k => <button key={k} type="button" className={'chip' + (kind === k ? ' on' : '')} onClick={() => { setKind(k); setLimit(STEP); if (onSide && k !== 'ALL') requestBoardKind(k); }}>{k === 'ALL' ? 'All' : kindLabel(k)}</button>)}
        </div>
        <div className="live-sidebar-selects">
          <select aria-label="Race status" value={status} onChange={e => { setStatus(e.target.value as Status); setLimit(STEP); }}>
            <option value="live">Polls closed, uncalled</option>{turnMode && <option value="new">New votes this turn</option>}<option value="open">Uncalled</option><option value="all">All races</option><option value="closed">Polls closed</option><option value="called">{labels?.called ?? 'Your calls'}</option>{!game.scenario.observer && <option value="rival">Rivals ahead</option>}<option value="star">Watching</option>{deskWatch && <option value="desk">Desk</option>}<option value="marked">Anything marked</option>{reads && <option value="changes">Lead changed, flip, upset or near call</option>}{MARKS.map(mark => <option key={mark.kind} value={mark.kind}>{labels?.marksGroup ? `${labels.marksGroup}: ${mark.label}` : mark.label}</option>)}
            {statusFor && <option value="deskCalled">Desk called, not aired</option>}
          </select>
          <select aria-label="Sort races" value={sort} onChange={e => setSort(e.target.value as SortKey)}>
            {showModel && <option value="p">Model confidence</option>}
            <option value="margin">Closest</option><option value="pct">% in</option><option value="weight">Importance</option><option value="close">Poll close</option>{reads && <option value="gap">Biggest gap from expected</option>}
          </select>
        </div>
        <input aria-label="Search races" placeholder="Search race / state…" value={q} onChange={e => { setQ(e.target.value); setLimit(STEP); }} />
      </div>
      <ul className="live-sidebar-list">
        {shown.map(c => {
          const li = leaderIdx(c);
          const call = activeCall(game, c);
          const rival = rivalCalledCount(c);
          const raw = gameRaceDeskStatus(game, c, !!call);
          const label = raw.key === 'ready' && !showModel ? 'TOO EARLY TO CALL' : raw.label;
          const closed = game.t >= c.closeT;
          const supplied = statusFor?.(c);
          const read: RaceRead | undefined = readMap?.get(c.id);
          return (
            <li key={c.id} className={'live-row' + (selected === c.id ? ' sel' : '')}>
              <button type="button" className="live-row-main" onClick={() => { select(c.id); if (c.kind !== 'HOU') requestMapZoom(c.state); }} onDoubleClick={() => { if (c.kind === 'HOU') { select(c.id); requestHouseDistrictZoom(c.state, c.id); } else inspectRace?.(c.id); }} onKeyDown={event => { if (c.kind === 'HOU' && event.key === 'Enter' && event.altKey) { event.preventDefault(); select(c.id); requestHouseDistrictZoom(c.state, c.id); } }} title={c.kind === 'HOU' ? 'Double-click or Alt+Enter to see counties within this district' : undefined} aria-current={selected === c.id ? 'true' : undefined}>
                <span className="live-row-title">{c.title}{c.primary ? (c.primary.downBallot ? null : <small> {c.primary.delegates} del.</small>) : c.kind === 'PRES' || c.kind === 'PRES_CD' ? <small> {c.ev} EV</small> : null}</span>
                {!call && hasNewVotes(game, c) && <span className={'live-new ' + (isUnread(game, c, readTurns) ? 'unread' : 'read')} title="This race got votes this turn">New Votes</span>}
                {Object.keys(rowMarks[c.id] ?? {}).length > 0 && <span className="live-row-marks">{MARKS.filter(mark => rowMarks[c.id]?.[mark.kind] !== undefined).map(mark => <i key={mark.kind} className={`mark-dot ${mark.kind}`} title={markReason?.(c.id, mark.kind) ?? mark.label}>{mark.label}</i>)}</span>}
                {deskWatch && (deskWatch.has(c.id) || game.starred.has(c.id)) && <span className="live-row-marks">
                  {game.starred.has(c.id) && <i>You</i>}
                  {deskWatch.has(c.id) && <i>{c.total ? 'Desk' : `Desk · Pre-election: ${ratingLabel(c)}`}</i>}
                </span>}
                <span className="live-row-line">
                  {li >= 0
                    ? <span style={{ color: partyColor(c.cands[li].party) }}>{c.cands[li].last} ({c.cands[li].party}) <span aria-label={`Margin ${fmtPct(leadMargin(c))}`} title="Margin">{fmtPct(leadMargin(c))}</span></span>
                    : <span className="muted">{closed ? 'awaiting votes' : 'polls open'}</span>}
                  <span className="live-row-model">{showModel && c.model && c.total > 0 ? pLabel(c.model.p) : ''}</span>
                </span>
                <span className="live-row-line">
                  <PctBar pct={c.pctIn} />
                  <small>{c.total > 0 ? fmtPct(c.pctIn, 0) + ' in' : ''}</small>
                  {!supplied && (call
                    ? <span className="badge called" style={{ background: partyColor(c.cands[call.cand].party) }} data-party={c.cands[call.cand].party}>CALLED {c.cands[call.cand].last}</span>
                    : rival > 0 && !game.scenario.observer ? <span className="badge rival">{rival} rival call{rival > 1 ? 's' : ''}</span>
                    : <span className={`badge race-desk-status ${raw.key}`}>{label}</span>)}
                </span>
                {read && !call && <span className="live-row-line race-read-line"><RaceReadChips chips={read.chips} /></span>}
                {supplied && <RaceStatusBadge status={supplied} />}
              </button>
              {supplied?.action && <RaceStatusAction action={supplied.action} />}
              <button type="button" className={'star' + (game.starred.has(c.id) ? ' on' : '')} aria-label={game.starred.has(c.id) ? `Stop watching ${c.title}` : `Watch ${c.title}`} onClick={() => game.toggleStar(c.id)}>★</button>
              {/* A supplied `marks` map is the broadcast desk's automatic labels, which are not the player's to edit. */}
              {!marks && <button type="button" className={'live-row-label' + (labelling === c.id ? ' on' : '')} aria-expanded={labelling === c.id} aria-label={`Labels for ${c.title}`} title="Add or remove labels" onClick={() => setLabelling(labelling === c.id ? null : c.id)}>Label</button>}
              {deskWatch?.has(c.id) && onHideDeskRace && <button type="button" className="bsb-pin" aria-label={`Hide ${c.title} from desk watchlist`} onClick={() => onHideDeskRace(c.id)}>×</button>}
              {renderRowAction?.(c)}
              {!marks && labelling === c.id && <div className="live-row-labels" role="group" aria-label={`Labels for ${c.title}`} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setLabelling(null); } }}><MarkChips game={game} c={c} /></div>}
            </li>
          );
        })}
        {rows.length === 0 && <li className="muted live-empty">{status === 'live' && !game.contests.some(c => game.t >= c.closeT) ? primaries ? 'No polls have closed yet.' : `No polls have closed yet. The first close is ${fmtCloseHour(Math.min(...game.contests.map(c => c.closeT)))} ET.` : 'No races match.'}</li>}
      </ul>
      {rows.length > shown.length && <button type="button" className="btn live-more" onClick={() => setLimit(limit + STEP)}>Show more ({rows.length - shown.length})</button>}
    </aside>
  );
}
