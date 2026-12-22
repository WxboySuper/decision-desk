import type { CSSProperties, ReactNode } from 'react';
import type { BoardData, Chamber, ChamberStanding, Party, PickupRow, RaceRow } from './broadcast-graphics-types';
import { boardLabel } from './broadcast-graphics-types';
import { BOARD_PAGE_SIZE, boardPageCount, clampPage, hourRows, paginate } from './broadcast-board-pages';
import { useBoardPageClock } from './use-board-page-clock';
import { clockParts, fmtCompact, fmtPct, kindLabel, partyColor } from './format';

type Station = { name: string; color: string; accent?: string };
type BoardProps = { board: BoardData; station: Station; year: number; page?: number };

const chamberName: Record<Chamber, string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };
const pct = (n: number) => fmtPct(Math.max(0, Math.min(1, n)));
const pctPoints = (n: number) => fmtPct(Math.max(0, Math.min(100, n)) / 100);
const time = (t: number, year: number) => clockParts(t, year).time;
const marginText = (n: number) => `${Math.abs(n).toFixed(1)} PT`;
const largeVotes = (n: number) => Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : fmtCompact(n);
const partyStyle = (party: Party): CSSProperties => ({ '--party': partyColor(party) } as CSSProperties);

function Header({ year, title, kicker }: { year: number; title: string; kicker: string }) {
  return <header className="bb-header">
    <div className="bb-year" aria-label={String(year)}><span>{String(year).slice(0, 2)}</span>{String(year).slice(-2)}</div>
    <i aria-hidden="true" />
    <h1>{title}</h1>
    {kicker && <span className="bb-kicker">{kicker}</span>}
  </header>;
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`bb-panel ${className}`}>{children}</section>;
}

function Bar({ value, label }: { value: number; label: string }) {
  const width = Math.max(0, Math.min(100, value * 100));
  return <div className="bb-meter" role="img" aria-label={`${label}: ${pct(value)}`}><i style={{ width: `${width}%` }} /><span /></div>;
}

const rowsOnPage = <T,>(rows: readonly T[], page: number) => paginate(rows, BOARD_PAGE_SIZE)[page] ?? [];

function RaceTable({ rows, empty }: { rows: RaceRow[]; empty: string }) {
  if (!rows.length) return <div className="bb-empty">{empty}</div>;
  return <div className="bb-race-list bb-list">
    {rows.map(row => <article className="bb-race-row" key={row.contestId}>
      <div className="bb-race-title">
        <b title={row.title}>{row.title}</b>
        {row.deskMark && <span className="bb-watch-tag" title={row.deskMark}>{row.deskMark}</span>}
      </div>
      <div className="bb-race-meta">
        {row.flaggedBy?.map(source => <span className="bb-watch-tag" key={source}>{source === 'you' ? 'YOU' : 'DESK'}</span>)}
      </div>
      {row.leader.votes > 0 ? <div className="bb-candidates">
        <div className="bb-candidate" data-party={row.leader.party} style={partyStyle(row.leader.party)}><b title={row.leader.name}>{row.leader.name}</b><span>{pctPoints(row.leader.pct)}</span><Bar value={row.leader.pct / 100} label={`${row.leader.name} vote share`} /></div>
        {row.runnerUp ? <div className="bb-candidate" data-party={row.runnerUp.party} style={partyStyle(row.runnerUp.party)}><b title={row.runnerUp.name}>{row.runnerUp.name}</b><span>{pctPoints(row.runnerUp.pct)}</span><Bar value={row.runnerUp.pct / 100} label={`${row.runnerUp.name} vote share`} /></div> : <div className="bb-runner-placeholder">AWAITING RUNNER-UP</div>}
      </div> : <span className="bb-runner-placeholder">AWAITING RETURNS</span>}
      <div className="bb-counted">
        <b>{fmtPct(row.pctIn, 0)} IN</b>
        {row.leader.votes > 0 && row.runnerUp && <span>{marginText(row.marginPct)} GAP</span>}
      </div>
      {row.deskStatus
        ? <span className="bb-status bb-desk-status" title={row.deskReason ?? row.deskStatus.detail} style={{ backgroundColor: row.deskStatus.tone }}>{row.deskStatus.label}</span>
        : <span className={`bb-status${row.called ? ' bb-called' : ''}`}>{row.called ? 'CALLED' : 'UNDECIDED'}</span>}
    </article>)}
  </div>;
}

function StandingTile({ chamber }: { chamber: ChamberStanding }) {
  const sum = Math.max(chamber.total, chamber.d + chamber.r + chamber.other, 1);
  const hasMajority = chamber.chamber !== 'GOV' && chamber.needed > 0 && chamber.total >= chamber.needed;
  const target = chamber.needed / sum * 100;
  return <Panel className="bb-standing">
    <div className="bb-standing-title"><h2>{chamber.label}</h2>{hasMajority && chamber.clinched && <strong className="bb-clinched">CLINCHED · {chamber.clinched}</strong>}</div>
    <div className="bb-standing-counts">
      <div data-party="D" style={partyStyle('D')}><b>{chamber.d}</b><span>DEMOCRATS</span></div>
      <div data-party="R" style={partyStyle('R')}><b>{chamber.r}</b><span>REPUBLICANS</span></div>
      {chamber.other > 0 && <div data-party="I" style={partyStyle('I')}><b>{chamber.other}</b><span>OTHER</span></div>}
    </div>
    <div className="bb-balance" aria-hidden="true">
      {(['D', 'I', 'R'] as const).map(p => <i key={p} style={{ ...partyStyle(p), width: `${(p === 'D' ? chamber.d : p === 'R' ? chamber.r : chamber.other) / sum * 100}%` }} />)}
      {hasMajority && <span className="bb-majority-marker" style={{ left: `${target}%` }} />}
    </div>
    <div className="bb-standing-foot">
      {hasMajority && (chamber.chamber === 'SEN'
        ? <b>50 WITH TIEBREAKER · 51 FOR MAJORITY</b>
        : <><b>{Math.max(0, chamber.needed - chamber.d)} D NEEDED</b><b>{Math.max(0, chamber.needed - chamber.r)} R NEEDED</b></>)}
      <span>{chamber.uncalled} UNCALLED</span>
    </div>
  </Panel>;
}

function PickupList({ rows, year }: { rows: PickupRow[]; year: number }) {
  if (!rows.length) return <div className="bb-empty">NO SEATS HAVE CHANGED HANDS YET</div>;
  return <div className="bb-pickup-list bb-list">{rows.map(row => <article key={row.contestId}>
    <span className="bb-party-chip" data-party={row.from} style={partyStyle(row.from)}>{row.from}</span><b className="bb-arrow">→</b><span className="bb-party-chip" data-party={row.to} style={partyStyle(row.to)}>{row.to}</span>
    <span className="bb-pickup-result"><strong title={row.winner}>{row.winner}</strong><small title={row.title}>{row.title}</small></span>
    <time>{time(row.t, year)}</time>
  </article>)}</div>;
}

function BalanceFooter({ callsAired, pickups }: { callsAired: number; pickups: { D: number; R: number } }) {
  return <div className="bb-summary-footer"><span>{callsAired} CALLS AIRED</span><b style={partyStyle('D')}>D PICKUPS <strong>+{pickups.D}</strong></b><b style={partyStyle('R')}>R PICKUPS <strong>+{pickups.R}</strong></b></div>;
}

function BoardBody({ board, year, page }: { board: BoardData; year: number; page: number }) {
  switch (board.kind) {
    case 'asWeStand':
      return <><main className="bb-content bb-standing-grid">{board.data.chambers.length ? board.data.chambers.map(chamber => <StandingTile key={chamber.chamber} chamber={chamber} />) : <div className="bb-empty">NO CHAMBER RESULTS REPORTED</div>}</main><BalanceFooter callsAired={board.data.callsAired} pickups={board.data.pickups} /></>;
    case 'pickups': {
      const chambers = (['SEN', 'HOU', 'GOV'] as const).filter(chamber => !board.office || chamber === board.office);
      return <main className={`bb-content bb-pickups${chambers.length ? ' bb-with-net' : ''}`}>{chambers.length > 0 && <div className="bb-net-grid">{chambers.map(chamber => {
        const dNet = board.data.net[chamber]?.D ?? 0;
        const rNet = board.data.net[chamber]?.R ?? 0;
        return <Panel key={chamber} className="bb-net"><h2>{chamberName[chamber]}</h2><div><b style={partyStyle('D')}>D <strong>{dNet > 0 ? '+' : ''}{dNet}</strong></b><b style={partyStyle('R')}>R <strong>{rNet > 0 ? '+' : ''}{rNet}</strong></b></div><span>NET CHANGE</span></Panel>;
      })}</div>}<Panel className="bb-flips"><h2>{board.office === 'PRES' ? 'RACES FLIPPED' : 'SEATS FLIPPED'}</h2><PickupList rows={rowsOnPage(board.data.rows, page)} year={year} /></Panel></main>;
    }
    case 'closest':
      return <main className="bb-content"><RaceTable rows={rowsOnPage(board.data.rows, page)} empty="NO ACTIVE RACES TO SHOW" /></main>;
    case 'watchlist':
      return <main className="bb-content"><RaceTable rows={rowsOnPage(board.data.rows, page)} empty="NO RACES ON THE WATCHLIST" /></main>;
    case 'stillCounting':
      return <main className="bb-content bb-counting">
        <Panel className="bb-national-meter"><span>NATIONAL VOTE COUNTED</span><b>{pct(board.data.nationalPctIn)}</b><Bar value={board.data.nationalPctIn} label="National vote counted" /></Panel>
        {board.data.rows.length ? <div className="bb-counting-grid bb-list">{rowsOnPage(board.data.rows, page).map(row => <Panel className="bb-counting-row" key={row.contestId}>
          <h2 title={row.title}>{row.title}</h2><b>{pct(row.pctIn)} IN</b>
          <span className="bb-counting-leader" title={row.leader.name}>{row.marginPct === 0 ? 'TIED' : `${row.leader.name} LEADS · ${marginText(row.marginPct)}`}</span>
          <small>{largeVotes(row.remainingVotes)} VOTES REMAINING</small>
        </Panel>)}</div> : <div className="bb-empty">NOTHING LEFT THAT COULD CHANGE THE PICTURE</div>}
      </main>;
    case 'comingUp':
      if (!board.data) return <main className="bb-content bb-closed"><b>ALL POLLS HAVE CLOSED</b></main>;
      return <main className="bb-content bb-coming">
        <Panel className="bb-next-close"><span>NEXT POLLS CLOSE</span><b>{time(board.data.closeT, year)}</b></Panel>
        <div className="bb-at-stake">{[['ELECTORAL VOTES', board.data.totalEv], ['SENATE SEATS', board.data.senateSeats], ['GOVERNOR RACES', board.data.governorRaces], ['HOUSE SEATS', board.data.houseSeats]].map(([label, value]) => <Panel key={label}><b>{value}</b><span>{label}</span></Panel>)}</div>
        <Panel className="bb-closing-states"><h2>STATES CLOSING</h2>{board.data.states.length ? <div className="bb-closing-list bb-list">{rowsOnPage(board.data.states, page).map(state => {
          const offices = [...new Set(state.races.map(race => kindLabel(race.kind)))].join(' · ');
          return <article key={state.state}><strong title={state.stateName}>{state.stateName}</strong>{state.ev > 0 && <b>{state.ev} EV</b>}<small title={offices}>{offices}</small></article>;
        })}</div> : <div className="bb-empty">NO STATES IN THE NEXT CLOSING GROUP</div>}</Panel>
      </main>;
    case 'justClosed': {
      const data = board.data;
      if (!data) return <main className="bb-content bb-closed"><b>NO POLLS HAVE CLOSED YET</b></main>;
      return <main className="bb-content bb-coming">
        <Panel className="bb-next-close"><span>POLLS CLOSED AT</span><b>{time(data.closeT, year)}</b></Panel>
        <div className="bb-at-stake">{[['ELECTORAL VOTES', data.totalEv], ['SENATE SEATS', data.senateSeats], ['GOVERNOR RACES', data.governorRaces], ['PROJECTED AT CLOSE', data.projectedAtClose]].map(([label, value]) =>
          <Panel key={label}><b>{value}</b><span>{label}</span></Panel>)}</div>
        <Panel className="bb-closing-states"><h2>STATES CLOSED</h2><div className="bb-closing-list bb-just-closed bb-list">
          {rowsOnPage(data.states, page).map(state => <article key={state.state}>
            <strong title={state.stateName}>{state.stateName}</strong>{state.ev > 0 && <b>{state.ev} EV</b>}
            <div className="bb-closing-races">
              {state.races.map(race => <small key={race.contestId} title={race.status}>{kindLabel(race.kind)} · {race.status}</small>)}
              {state.houseSeats > 0 && <small>{state.houseSeats} House {state.houseSeats === 1 ? 'race' : 'races'}</small>}
            </div>
          </article>)}
        </div></Panel>
      </main>;
    }
    case 'topOfHour': {
      const data = board.data;
      const calls = rowsOnPage(hourRows(data), page);
      return <main className="bb-content bb-hour">
        <Panel className="bb-hour-calls"><h2>CALLS AND PICKUPS</h2>{calls.length ? <div className="bb-hour-call-list bb-list">{calls.map(call => <article key={call.contestId}>
          <div className="bb-hour-parties">
            {call.from && <><b className="bb-party-chip" data-party={call.from} style={partyStyle(call.from)}>{call.from}</b><b className="bb-arrow">→</b></>}
            <b className="bb-party-chip" data-party={call.party} style={partyStyle(call.party)}>{call.party}</b>
          </div>
          <span><strong title={call.title}>{call.title}</strong><small title={call.winner}>{call.winner}</small></span><time>{time(call.t, year)}</time>
        </article>)}</div> : <div className="bb-empty">NO CALLS IN THIS HOUR</div>}</Panel>
        <Panel className="bb-hour-balance"><h2>CHAMBERS NOW</h2>{data.chambers.length ? data.chambers.map(c => <div key={c.chamber}><span>{c.label}</span><b style={partyStyle('D')}>D {c.d}</b><b style={partyStyle('R')}>R {c.r}</b>{c.clinched && <strong className="bb-clinched">{c.clinched} CLINCHED</strong>}</div>) : <div className="bb-empty">NO CHAMBER CALLS YET</div>}</Panel>
        <Panel className="bb-hour-next"><span>NEXT CLOSING</span><b>{data.next ? time(data.next.closeT, year) : 'ALL POLLS CLOSED'}</b></Panel>
      </main>;
    }
    case 'stateRoundup':
      return <main className="bb-content bb-roundup"><Panel className="bb-state-total"><span title={board.data.stateName}>{board.data.stateName || 'STATE RESULTS'}</span><b>{pct(board.data.pctIn)}</b><small>VOTE COUNTED</small><Bar value={board.data.pctIn} label={`${board.data.stateName} vote counted`} /></Panel><RaceTable rows={rowsOnPage(board.data.rows, page)} empty="NO RACES REPORTED FOR THIS STATE" /></main>;
  }
}

export function BoardGraphic({ board, station, year, page }: BoardProps) {
  const count = boardPageCount(board);
  const clock = useBoardPageClock(count, { running: page === undefined, identity: board.kind });
  const index = page === undefined ? clock.index : clampPage(page, count);
  let kicker: string;
  switch (board.kind) {
    case 'asWeStand': kicker = `BALANCE OF POWER AT ${time(board.data.t, year)}`; break;
    case 'pickups': kicker = 'PARTY GAINS AND LOSSES'; break;
    case 'closest': kicker = 'THE TIGHTEST RACES STILL COUNTING'; break;
    case 'watchlist': kicker = 'FLAGGED BY YOU AND THE DESK'; break;
    case 'stillCounting': kicker = 'WHERE THE VOTES REMAIN'; break;
    case 'justClosed': kicker = board.data ? `${time(board.data.closeT, year)} ET` : ''; break;
    case 'comingUp': kicker = 'POLL CLOSINGS'; break;
    case 'topOfHour': kicker = `${time(board.data.fromT, year)} TO ${time(board.data.toT, year)}`; break;
    case 'stateRoundup': kicker = ''; break;
  }
  const office = 'office' in board ? board.office : undefined;
  const title = board.kind === 'topOfHour' ? 'The last hour' : board.kind === 'justClosed' ? 'Polls just closed' : boardLabel(board.kind, office);
  const style = { '--station': station.color } as CSSProperties;
  return <div className="bb-stage" style={style} data-station={station.name}>
    <div className={`bb-frame bb-kind-${board.kind}${office ? ' bb-filtered' : ''}`}>
      <div className={`bb-layout${count > 1 ? ' bb-paged' : ''}`}>
        <Header year={year} title={title} kicker={kicker} />
        <BoardBody key={index} board={board} year={year} page={index} />
        <footer className="bb-footer">
          <span>{station.name} · ELECTION NIGHT {year}</span>
          <span className="bb-credit">DECISION DESK</span>
          {count > 1 && <span className="bb-page-number" aria-label={`Page ${index + 1} of ${count}`}>{index + 1} / {count}</span>}
        </footer>
      </div>
    </div>
  </div>;
}
