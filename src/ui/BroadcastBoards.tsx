import type { CSSProperties, ReactNode } from 'react';
import type { BoardData, Chamber, ChamberStanding, ComingUpData, JustClosedData, DelegateCountData, Party, PickupRow, PrimaryNightData, PrimaryNightState, RaceRow } from './broadcast-graphics-types';
import { boardLabel } from './broadcast-graphics-types';
import { BOARD_PAGE_SIZE, NEXT_PAGE_SIZE, RACE_PAGE_SIZE, boardPageCount, clampPage, hourRows, paginate } from './broadcast-board-pages';
import { useBoardPageClock } from './use-board-page-clock';
import { BALANCE_LAYOUTS, useBalanceLayout, type BalanceLayout } from './balance-layout';
import { clockParts, fmtCompact, fmtPct, kindLabel, partyColor } from './format';

type Station = { name: string; color: string; accent?: string };
type BoardProps = { board: BoardData; station: Station; year: number; page?: number; /** Overrides the saved As we stand layout (the preview uses this). */ layout?: BalanceLayout; /** The lower scroll bar is on air under this board. It names the station, so the board drops its footer. */ bars?: boolean };

const chamberName: Record<Chamber, string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };
const pct = (n: number) => fmtPct(Math.max(0, Math.min(1, n)));
const pctPoints = (n: number) => fmtPct(Math.max(0, Math.min(100, n)) / 100);
const time = (t: number, year: number) => clockParts(t, year).time;
const marginText = (n: number) => `${Math.abs(n).toFixed(1)} PT`;
const largeVotes = (n: number) => Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : fmtCompact(n);
const partyStyle = (party: Party): CSSProperties => ({ '--party': partyColor(party) } as CSSProperties);

/** What is on the ballot, without empty tiles. In a primary season the office tiles add up to the number of primaries. */
function stakes(data: NonNullable<ComingUpData | JustClosedData>, extra: [string, number][] = []) {
  const offices: [string, number][] = data.day
    ? [['PRESIDENTIAL PRIMARIES', data.presidentRaces], ['SENATE PRIMARIES', data.senateSeats], ['GOVERNOR PRIMARIES', data.governorRaces], ['HOUSE PRIMARIES', data.houseSeats]]
    : [['ELECTORAL VOTES', data.totalEv], ['SENATE SEATS', data.senateSeats], ['GOVERNOR RACES', data.governorRaces], ['HOUSE SEATS', data.houseSeats]];
  return [...offices, ...extra].filter(([, value]) => value > 0).map(([label, value]) => <Panel key={label}><b>{value}</b><span>{value === 1 ? label.replace(/PRIMARIES$/, 'PRIMARY').replace(/(VOTE|SEAT|RACE)S$/, '$1') : label}</span></Panel>);
}

/** Races and names shown on each state card, by how many states share the page. */
const NEXT_FIT = [{ races: 6, names: 5 }, { races: 6, names: 5 }, { races: 3, names: 4 }, { races: 3, names: 3 }, { races: 2, names: 3 }, { races: 2, names: 3 }, { races: 2, names: 3 }];

function ComingUpBoard({ data, year, page }: { data: NonNullable<ComingUpData>; year: number; page: number }) {
  const states = paginate(data.states, NEXT_PAGE_SIZE)[page] ?? [];
  const fit = NEXT_FIT[states.length] ?? NEXT_FIT[6]!;
  const total = data.states.reduce((sum, state) => sum + state.races.length, 0);
  const noun = data.day ? (total === 1 ? 'PRIMARY' : 'PRIMARIES') : (total === 1 ? 'RACE' : 'RACES');
  return <main className="bb-content bb-upnext">
    <div className="bb-upnext-top">
      <Panel className="bb-next-close"><span>NEXT POLLS CLOSE</span><b>{data.day ?? time(data.closeT, year)}</b></Panel>
      <div className="bb-at-stake">{stakes(data)}</div>
    </div>
    <h2>{total} {noun} IN {data.states.length === 1 ? '1 STATE' : `${data.states.length} STATES`}</h2>
    <div className="bb-upnext-states" data-count={states.length}>{states.map(state => {
      // A lone state also lists its House races; shared pages lead with the statewide ones.
      const shown = state.races.slice(0, fit.races), rest = state.races.slice(fit.races);
      const restHouse = rest.every(race => race.kind === 'HOU');
      return <Panel key={state.state} className={states.length === 1 && shown.length <= 2 ? 'bb-upnext-few' : undefined}>
        <header><strong title={state.stateName}>{state.stateName}</strong>{rest.length > 0 && <p>+ {rest.length} MORE{states.length > 2 ? '' : ` ${restHouse ? 'HOUSE ' : ''}${rest.length === 1 ? 'RACE' : 'RACES'}`}</p>}{!data.day && state.ev > 0 && <b>{state.ev} EV</b>}</header>
        <div className="bb-upnext-races">{shown.map(race => <article key={race.contestId}>
          <h3>{race.label}</h3>
          <ul>{race.candidates.slice(0, fit.names).map(candidate => <li key={candidate.name} style={partyStyle(candidate.party)}>{states.length > 2 ? candidate.last : candidate.name}{candidate.incumbent && <small> (inc.)</small>}</li>)}
            {race.candidates.length > fit.names && <li className="bb-upnext-more">+{race.candidates.length - fit.names}</li>}</ul>
        </article>)}</div>
        
      </Panel>;
    })}</div>
  </main>;
}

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

const racesOnPage = (rows: readonly RaceRow[], page: number) => paginate(rows, RACE_PAGE_SIZE)[page] ?? [];

/** Offices sharing a status read as one line ("President + Senate · Too early"), so a state never stacks repeats. */
function racesByStatus(races: readonly { kind: RaceRow['kind']; status: string }[]) {
  const kinds = new Map<string, Set<string>>();
  for (const race of races) kinds.set(race.status, (kinds.get(race.status) ?? new Set()).add(kindLabel(race.kind)));
  return [...kinds].map(([status, names]) => [status, [...names].join(' + ')] as const);
}

function RaceTable({ rows, empty }: { rows: RaceRow[]; empty: string }) {
  if (!rows.length) return <div className="bb-empty">{empty}</div>;
  return <div className="bb-race-list bb-list" data-count={rows.length}>
    {rows.map(row => <article className="bb-race-row" key={row.contestId}>
      <div className="bb-race-title">
        <b title={row.title}>{row.title}</b>
      </div>
      {row.leader.votes > 0 ? <div className="bb-candidates">
        <div className="bb-candidate" data-party={row.leader.party} style={partyStyle(row.leader.party)}><b title={row.leader.name}>{row.leader.name}</b><span>{pctPoints(row.leader.pct)}</span><Bar value={row.leader.pct / 100} label={`${row.leader.name} vote share`} /></div>
        {row.runnerUp ? <div className="bb-candidate" data-party={row.runnerUp.party} style={partyStyle(row.runnerUp.party)}><b title={row.runnerUp.name}>{row.runnerUp.name}</b><span>{pctPoints(row.runnerUp.pct)}</span><Bar value={row.runnerUp.pct / 100} label={`${row.runnerUp.name} vote share`} /></div> : <div className="bb-runner-placeholder">AWAITING RUNNER-UP</div>}
      </div> : <span className="bb-runner-placeholder">AWAITING RETURNS</span>}
      <div className="bb-counted">
        <b>{fmtPct(row.pctIn, 0)} IN</b>
        {row.leader.votes > 0 && row.runnerUp && <span>{marginText(row.marginPct)} GAP</span>}
      </div>
      <span className={`bb-status${row.called ? ' bb-called' : ''}`}>{row.status ?? (row.called ? 'CALLED' : 'UNDECIDED')}</span>
    </article>)}
  </div>;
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
  return <div className="bb-summary-footer"><span>{callsAired} {callsAired === 1 ? 'CALL' : 'CALLS'} AIRED</span><b style={partyStyle('D')}>D PICKUPS <strong>+{pickups.D}</strong></b><b style={partyStyle('R')}>R PICKUPS <strong>+{pickups.R}</strong></b></div>;
}

/** The seat majority line. The Senate line sits at 51: 50 seats with the tiebreaker is 51 to be sure of control. */
const standMajority = (chamber: ChamberStanding) => chamber.chamber === 'SEN' ? chamber.needed + 1 : chamber.needed;
const standTotal = (chamber: ChamberStanding) => Math.max(chamber.total, chamber.d + chamber.r + chamber.other, 1);
const standUncalled = (chamber: ChamberStanding) => Math.max(0, standTotal(chamber) - chamber.d - chamber.r - chamber.other);
const standNote = (chamber: ChamberStanding) => {
  if (chamber.chamber === 'GOV') return `${chamber.total} RACES`;
  if (chamber.chamber === 'PRES') return `${chamber.needed} TO WIN`;
  if (chamber.chamber === 'SEN') return '50 WITH TIEBREAKER / 51';
  return `${standMajority(chamber)} FOR CONTROL`;
};

/** A seat meter: D from the left, other seats, the uncalled gap, R from the right. The line marks the majority. */
function StandMeter({ chamber, className = '' }: { chamber: ChamberStanding; className?: string }) {
  const total = standTotal(chamber);
  const share = (n: number) => `${n / total * 100}%`;
  return <div className={`bb-stand-meter ${className}`} role="img" aria-label={`${chamber.label}: ${chamber.d} Democratic, ${chamber.r} Republican, ${chamber.other} other, ${standUncalled(chamber)} uncalled of ${total}`}>
    <i data-party="D" style={{ width: share(chamber.d) }} />
    {chamber.other > 0 && <i data-party="I" style={{ width: share(chamber.other) }} />}
    <i className="bb-stand-gap" />
    <i data-party="R" style={{ width: share(chamber.r) }} />
    {chamber.needed > 0 && <s style={{ left: share(standMajority(chamber)) }} />}
  </div>;
}

function StandClinched({ chamber }: { chamber: ChamberStanding }) {
  return chamber.clinched ? <strong className="bb-stand-clinched" data-party={chamber.clinched}>CLINCHED · {chamber.clinched}</strong> : null;
}

/** Layout A, race bars: one equal row per chamber. */
function StandBars({ chambers, summary }: { chambers: ChamberStanding[]; summary: ReactNode }) {
  return <main className="bb-content bb-stand-body bb-stand-bars">{chambers.map(chamber => <div className="bb-stand-row" data-chamber={chamber.chamber} key={chamber.chamber}>
    <div className="bb-stand-name"><b>{chamber.label}</b><small>{standNote(chamber)}</small><StandClinched chamber={chamber} /></div>
    <div className="bb-stand-block" data-party="D"><b>{chamber.d}</b></div>
    <div className="bb-stand-track"><StandMeter chamber={chamber} /><small>{standUncalled(chamber)} UNCALLED{chamber.other > 0 ? ` · ${chamber.other} OTHER` : ''}</small></div>
    <div className="bb-stand-block" data-party="R"><b>{chamber.r}</b></div>
  </div>)}{summary}</main>;
}

/** Layout B, President first: the presidency large in the middle, the other chambers as cards below. */
function StandPresident({ chambers, summary }: { chambers: ChamberStanding[]; summary: ReactNode }) {
  const pres = chambers.find(chamber => chamber.chamber === 'PRES');
  const others = chambers.filter(chamber => chamber.chamber !== 'PRES');
  if (!pres) return <main className="bb-content bb-stand-body"><div className="bb-empty">NO PRESIDENTIAL RESULTS REPORTED</div></main>;
  const toWin = (votes: number) => Math.max(0, pres.needed - votes);
  return <main className="bb-content bb-stand-body bb-stand-president">
    <section className="bb-stand-hero">
      <div className="bb-stand-side" data-party="D"><span>DEMOCRATS</span><b>{pres.d}</b><em>{toWin(pres.d)} to win</em><StandClinched chamber={pres} /></div>
      <div className="bb-stand-centre">
        <small>PRESIDENT · {pres.needed} TO WIN</small>
        <StandMeter chamber={pres} className="bb-stand-meter-big" />
        <small>{standUncalled(pres)} ELECTORAL VOTES UNCALLED{pres.other > 0 ? ` · ${pres.other} OTHER` : ''}</small>
      </div>
      <div className="bb-stand-side bb-stand-side-r" data-party="R"><span>REPUBLICANS</span><b>{pres.r}</b><em>{toWin(pres.r)} to win</em><StandClinched chamber={pres} /></div>
    </section>
    <section className="bb-stand-cards">{others.map(chamber => <article className="bb-stand-card" data-chamber={chamber.chamber} key={chamber.chamber}>
      <h4><span>{chamber.label}</span><small>{standNote(chamber)}</small></h4>
      <div className="bb-stand-card-counts"><b data-party="D">{chamber.d}</b><b data-party="R">{chamber.r}</b></div>
      <StandMeter chamber={chamber} />
      <small>{standUncalled(chamber)} UNCALLED</small>
      <StandClinched chamber={chamber} />
    </article>)}</section>{summary}
  </main>;
}

/** Primary night: each party's delegates against the number to win, then tonight's states. */
function PrimaryNightBody({ data }: { data: PrimaryNightData }) {
  const stateStatus = (state: PrimaryNightState) => state.status === 'called' ? `CALLED · ${state.leader}`
    : state.status === 'leading' && state.leader ? `${state.leader} LEADS`
      : state.status === 'toClose' ? 'TO CLOSE' : 'COUNTING';
  // A count of zero next to a called state needs saying why.
  const awarded = data.parties.some(party => party.allocated > 0);
  return <main className="bb-content bb-primary-night">
    {!awarded && <p className="bb-dc-banner"><b>NO DELEGATES AWARDED YET</b><span>Delegates are awarded when a state's count is complete.</span></p>}
    <div className="bb-pn-parties">{data.parties.map(party => <section className="bb-pn-party" data-party={party.party} key={party.party}>
      <header className="bb-pn-head"><h2>{party.party === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN'} DELEGATES</h2>{party.hidden > 0 && <small className="bb-pn-more">+{party.hidden} MORE</small>}<b>{party.needed.toLocaleString()}<small> TO WIN</small></b></header>
      <div className="bb-pn-rows" style={{ '--rows': party.rows.length } as CSSProperties}>{party.rows.map(row => {
        const won = Math.min(100, row.delegates / Math.max(1, party.needed) * 100);
        return <div className="bb-pn-row" key={row.index}>
          <span className="bb-pn-name" title={row.name}>{row.last}</span>
          <b className="bb-pn-count" data-party={party.party}>{row.delegates.toLocaleString()}</b>
          <div className="bb-pn-track"><i style={{ width: `${won}%` }} /><s /></div>
        </div>;
      })}</div>
    </section>)}</div>
    <section className="bb-pn-states">
      <h2>TONIGHT'S STATES{' '}{data.statesHidden > 0 && <small className="bb-pn-more">+{data.statesHidden} MORE</small>}</h2>
      <div className="bb-pn-chips">{data.states.map(state => <article className="bb-pn-chip" data-status={state.status} data-party={state.party ?? undefined} key={state.contestId}>
        <b>{state.state}</b>{state.party && <em>{state.party}</em>}<small title={state.stateName}>{stateStatus(state)}</small>
      </article>)}</div>
    </section>
  </main>;
}

/** The on-air delegate count: both parties on one fitted board. Solid is awarded; striped is an estimate from
 *  unfinished states, labelled on the row and named in the legend. Nothing scrolls. */
function DelegateCountBody({ data }: { data: DelegateCountData }) {
  const awarded = data.parties.some(party => party.allocated > 0);
  const estimated = data.parties.some(party => party.estimated > 0);
  return <main className="bb-content bb-primary-night bb-delegate-count">
    {!awarded && <p className="bb-dc-banner"><b>NO DELEGATES AWARDED YET</b><span>Delegates are awarded when a state's count is complete.</span></p>}
    <div className="bb-pn-parties">{data.parties.map(party => <section className="bb-pn-party" data-party={party.party} key={party.party}>
      <header className="bb-pn-head"><h2>{party.party === 'D' ? 'DEMOCRATIC' : 'REPUBLICAN'} DELEGATES</h2>{party.hidden > 0 && <small className="bb-pn-more">+{party.hidden} MORE</small>}<b>{party.needed.toLocaleString()}<small> TO WIN</small></b></header>
      <div className="bb-pn-rows" style={{ '--rows': party.rows.length } as CSSProperties}>{party.rows.map(row => {
        const won = Math.min(100, row.delegates / Math.max(1, party.needed) * 100);
        const est = Math.min(100 - won, row.estimated / Math.max(1, party.needed) * 100);
        return <div className="bb-pn-row bb-dc-row" key={row.index}>
          <span className="bb-pn-name" title={row.name}>{row.last}</span>
          <b className="bb-pn-count" data-party={party.party}>{row.delegates.toLocaleString()}</b>
          <div className="bb-pn-track"><i style={{ width: `${won}%` }} />{row.estimated > 0 && <em className="bb-dc-est" style={{ left: `${won}%`, width: `${est}%` }} />}<s /></div>
          <span className="bb-dc-est-label">{row.estimated > 0 ? `+${row.estimated.toLocaleString()} EST` : ''}</span>
        </div>;
      })}</div>
    </section>)}</div>
    {estimated && <p className="bb-dc-legend"><span>SOLID = AWARDED</span><span>STRIPED = ESTIMATED FROM UNFINISHED STATES</span></p>}
  </main>;
}

function BoardBody({ board, year, page, layout }: { board: BoardData; year: number; page: number; layout: BalanceLayout }) {
  switch (board.kind) {
    case 'presPath': case 'housePath': {
      const data = board.data, c = data.standing, majority = c.needed, total = c.total;
      const available = Math.max(0, total - c.d - c.r - c.other);
      const partyStatus = (party: 'D' | 'R', called: number) => {
        if (c.clinched === party) return `${party === 'D' ? 'DEMOCRATS' : 'REPUBLICANS'} CLINCHED`;
        if (called + available < majority) return `${party === 'D' ? 'DEMOCRATS' : 'REPUBLICANS'} CANNOT REACH ${majority}`;
        return `NEEDS ${Math.max(0, majority - called)} OF ${available} UNDECIDED`;
      };
      const house = board.kind === 'housePath';
      return <main className={`bb-content bb-path${house ? ' bb-house-path' : ' bb-pres-path'}`}>
        <h2>{c.label} · {majority} TO CONTROL</h2>
        <div className="bb-path-sides">
          <section data-party="D"><b>DEMOCRATS</b><strong>{c.d}</strong><span>{partyStatus('D', c.d)}</span></section>
          <div className="bb-path-remaining"><b>{available}</b><span>UNDECIDED</span></div>
          <section data-party="R"><b>REPUBLICANS</b><strong>{c.r}</strong><span>{partyStatus('R', c.r)}</span></section>
        </div>
        {house ? <section className="bb-path-house-detail" aria-label="Undecided House seat vote leaders">
          <b data-party="D">{data.houseLeads.D} D LEADS</b><b data-party="R">{data.houseLeads.R} R LEADS</b>
          <b>{data.houseLeads.noVotes} NO VOTES YET</b>{data.houseLeads.tied > 0 && <b>{data.houseLeads.tied} TIED</b>}
        </section> : <section className="bb-path-state-list" aria-label="Largest undecided states">
          {data.races.map(race => <span className="bb-path-state" data-party={race.pollsClosed && race.votes > 0 ? race.leader ?? 'I' : 'I'} key={race.contestId} title={race.stateName}>
            <b>{race.state}</b><small>{race.seats} EV</small>
          </span>)}
          {data.hidden > 0 && <span className="bb-path-more">+{data.hidden} MORE</span>}
          {!data.races.length && <span className="bb-path-none">ALL STATES CALLED</span>}
        </section>}
        <p>CALLED RESULTS ON AIR · {total} TOTAL</p>
      </main>;
    }
    case 'asWeStand': {
      const summary = <BalanceFooter callsAired={board.data.callsAired} pickups={board.data.pickups} />;
      if (!board.data.chambers.length) return <main className="bb-content bb-stand-body"><div className="bb-empty">NO CHAMBER RESULTS REPORTED</div>{summary}</main>;
      return layout === 'president' ? <StandPresident chambers={board.data.chambers} summary={summary} /> : <StandBars chambers={board.data.chambers} summary={summary} />;
    }
    case 'primaryNight':
      return <PrimaryNightBody data={board.data} />;
    case 'delegateCount':
      return <DelegateCountBody data={board.data} />;
    case 'pickups': {
      const chambers = (['SEN', 'HOU', 'GOV'] as const).filter(chamber => !board.office || chamber === board.office);
      return <main className={`bb-content bb-pickups${chambers.length ? ' bb-with-net' : ''}${board.data.rows.length ? '' : ' bb-pickups-quiet'}`}>{chambers.length > 0 && <div className="bb-net-grid">{chambers.map(chamber => {
        const dNet = board.data.net[chamber]?.D ?? 0;
        const rNet = board.data.net[chamber]?.R ?? 0;
        return <Panel key={chamber} className="bb-net"><h2>{chamberName[chamber]}</h2><div><b style={partyStyle('D')}>D <strong>{dNet > 0 ? '+' : ''}{dNet}</strong></b><b style={partyStyle('R')}>R <strong>{rNet > 0 ? '+' : ''}{rNet}</strong></b></div><span>NET CHANGE</span></Panel>;
      })}</div>}<Panel className="bb-flips"><h2>{board.office === 'PRES' ? 'RACES FLIPPED' : 'SEATS FLIPPED'}</h2><PickupList rows={rowsOnPage(board.data.rows, page)} year={year} /></Panel></main>;
    }
    case 'closest':
      return <main className="bb-content"><RaceTable rows={racesOnPage(board.data.rows, page)} empty="NO ACTIVE RACES TO SHOW" /></main>;
    case 'watchlist':
      return <main className="bb-content"><RaceTable rows={racesOnPage(board.data.rows, page)} empty="NO RACES ON THE WATCHLIST" /></main>;
    case 'stillCounting':
      return <main className="bb-content bb-counting">
        <Panel className="bb-national-meter"><span>{board.data.tonight ? 'VOTE COUNTED TONIGHT' : board.data.primary ? 'VOTE COUNTED IN CLOSED PRIMARIES' : 'NATIONAL VOTE COUNTED'}</span><b>{pct(board.data.nationalPctIn)}</b><Bar value={board.data.nationalPctIn} label="National vote counted" /></Panel>
        {board.data.rows.length ? <div className="bb-counting-grid bb-list" data-count={rowsOnPage(board.data.rows, page).length}>{rowsOnPage(board.data.rows, page).map(row => <Panel className="bb-counting-row" key={row.contestId}>
          <h2 title={row.title}>{row.title}</h2><b>{pct(row.pctIn)} IN · {largeVotes(row.remainingVotes)} EST. LEFT</b>
          <span className="bb-counting-leader" title={row.leader.name}>{row.marginPct === 0 ? 'TIED' : `${row.leader.name.split(' ').pop()} +${marginText(row.marginPct)}`}</span>
          <small className="bb-counting-need">{row.requiredShare == null ? 'NEEDED SHARE UNKNOWN' : row.requiredShare > 1 ? 'CANNOT CATCH UP' : `${row.runnerUp?.name.split(' ').pop()} NEEDS ${pct(row.requiredShare)} OF REST`}</small>
        </Panel>)}</div> : <div className="bb-empty">{board.data.nationalPctIn > 0 ? 'NOTHING LEFT THAT COULD CHANGE THE PICTURE' : 'NO VOTES COUNTED YET'}</div>}
      </main>;
    case 'comingUp':
      if (!board.data) return <main className="bb-content bb-closed"><b>ALL POLLS HAVE CLOSED</b></main>;
      return <ComingUpBoard data={board.data} year={year} page={page} />;
    case 'justClosed': {
      const data = board.data;
      if (!data) return <main className="bb-content bb-closed"><b>NO POLLS HAVE CLOSED YET</b></main>;
      return <main className="bb-content bb-coming">
        <Panel className="bb-next-close"><span>POLLS CLOSED AT</span><b>{data.day ?? time(data.closeT, year)}</b></Panel>
        <div className="bb-at-stake">{[data.day ? ['PRIMARIES', data.primaries] : ['ELECTORAL VOTES', data.totalEv], [data.day ? 'SENATE RACES' : 'SENATE SEATS', data.senateSeats], ['GOVERNOR RACES', data.governorRaces], ['PROJECTED AT CLOSE', data.projectedAtClose]].map(([label, value]) =>
          <Panel key={label}><b>{value}</b><span>{label}</span></Panel>)}</div>
        <Panel className="bb-closing-states"><h2>STATES CLOSED</h2><div className="bb-closing-list bb-just-closed bb-list" data-count={rowsOnPage(data.states, page).length}>
          {rowsOnPage(data.states, page).map(state => <article key={state.state}>
            <strong title={state.stateName}>{state.stateName}</strong>{state.ev > 0 && <b>{state.ev} EV</b>}
            <div className="bb-closing-races">
              {racesByStatus(state.races).map(([status, kinds]) => <small key={status} title={status}>{kinds} · {status}</small>)}
              {state.houseSeats > 0 && <small>{state.houseSeats} House {state.houseSeats === 1 ? 'race' : 'races'}</small>}
            </div>
          </article>)}
        </div></Panel>
      </main>;
    }
    case 'topOfHour': {
      const data = board.data;
      const calls = rowsOnPage(hourRows(data), page);
      return <main className={`bb-content bb-hour${calls.length ? '' : ' bb-hour-quiet'}`}>
        <Panel className="bb-hour-calls"><h2>CALLS AND PICKUPS</h2>{calls.length ? <div className="bb-hour-call-list bb-list" data-count={calls.length}>{calls.map(call => <article key={call.contestId}>
          <div className="bb-hour-parties">
            {call.from && <><b className="bb-party-chip" data-party={call.from} style={partyStyle(call.from)}>{call.from}</b><b className="bb-arrow">→</b></>}
            <b className="bb-party-chip" data-party={call.party} style={partyStyle(call.party)}>{call.party}</b>
          </div>
          <span><strong title={call.title}>{call.title}</strong><small title={call.winner}>{call.winner}</small></span><time>{time(call.t, year)}</time>
        </article>)}</div> : <div className="bb-empty">NO CALLS IN THIS HOUR</div>}</Panel>
        {(!data.primary || data.calls.length > 0) && <Panel className="bb-hour-balance">{data.primary ? <><h2>PRIMARY CALLS THIS HOUR</h2><b>{data.calls.length}</b></> : <><h2>CHAMBERS NOW</h2>{data.chambers.length ? data.chambers.map(c => <div key={c.chamber}><span>{c.label}</span><b style={partyStyle('D')}>D {c.d}</b><b style={partyStyle('R')}>R {c.r}</b>{c.clinched && <strong className="bb-clinched">{c.clinched} CLINCHED</strong>}</div>) : <div className="bb-empty">NO CHAMBER CALLS YET</div>}</>}</Panel>}
        <Panel className="bb-hour-next"><span>NEXT CLOSING</span><b>{data.next ? data.next.day ?? time(data.next.closeT, year) : 'ALL POLLS CLOSED'}</b></Panel>
      </main>;
    }
    case 'turnout': {
      const { rows } = board.data;
      return <main className="bb-content bb-turnout">
        <Panel className="bb-turnout-list">{!rows.length ? <div className="bb-empty">NO POLLS HAVE CLOSED YET</div> :
          <table><thead><tr><th>State</th><th>Reported</th><th>Votes in</th><th>Expected</th><th>Finished areas</th></tr></thead>
            <tbody>{rowsOnPage(rows, page).map(row => <tr key={row.state}>
              <th scope="row">{row.stateName}</th><td>{pct(row.pctIn)}</td>
              <td>{row.reported.toLocaleString('en-US')}</td><td>{Math.round(row.expected).toLocaleString('en-US')}</td>
              <td>{row.pace === null ? '—' : Math.abs(row.pace) < .005 ? 'AS EXPECTED' : `${Math.round(Math.abs(row.pace) * 100)}% ${row.pace > 0 ? 'ABOVE' : 'BELOW'}`}</td>
            </tr>)}</tbody>
          </table>}
        </Panel>
      </main>;
    }
    case 'countyVote':
      return <main className="bb-content"><Panel className="bb-counties">
        {!board.data.rows.length ? <div className="bb-empty">No votes estimated left</div> :
          <table><thead><tr><th>County</th><th>Reported</th><th>Est. left</th>
            <th>Early</th><th>Election Day</th><th>Late</th><th>Expected margin</th></tr></thead>
            <tbody>{board.data.rows.map((row, index) => <tr key={index}>
              <th scope="row">{row.name}</th><td>{row.reported.toLocaleString('en-US')}</td>
              <td><strong>{row.remaining.toLocaleString('en-US')}</strong></td>
              {row.mix.map((share, i) => <td key={i}>{Math.round(share * 100)}%</td>)}
              <td>{Math.abs(row.margin) < .0005 ? 'Even' : (row.margin > 0 ? 'D' : 'R') + ' +' + (100 * Math.abs(row.margin)).toFixed(1)}</td>
            </tr>)}</tbody>
          </table>}
      </Panel></main>;
    case 'voteType': {
      const { rows, names, note } = board.data;
      const share = (value: number | null) => value === null ? '—' : `${Math.round(value * 100)}%`;
      return <main className="bb-content"><Panel className="bb-counties bb-types">
        {!rows.length ? <div className="bb-empty">Select a race</div> :
          <table><thead><tr><th>How they voted</th><th>Counted</th><th>Share of count</th><th>Expected share</th>
            {names.map((c, i) => <th key={i}>{c.name}</th>)}<th>Est. left</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.type}>
              <th scope="row">{row.type}</th><td>{row.counted.toLocaleString('en-US')}</td>
              <td>{share(row.share)}</td><td>{share(row.expected)}</td>
              {names.map((_, i) => <td key={i}><strong>{share(row.splits[i] ?? null)}</strong></td>)}
              <td>{row.left.toLocaleString('en-US')}</td>
            </tr>)}</tbody>
          </table>}
        {note && <p>{note}</p>}
      </Panel></main>;
    }
    case 'swingCounties':
    case 'swingStates': {
      const { total } = board.data;
      const rows = [...(total ? [total] : []), ...rowsOnPage(board.data.rows, page)];
      const margin = (value: number | null) => value === null ? '—' : Math.abs(value) < .05 ? 'Even' : (value > 0 ? 'D' : 'R') + ' +' + Math.abs(value).toFixed(1);
      return <main className="bb-content"><Panel className="bb-counties bb-swing">
        {!rows.length ? <div className="bb-empty">No counted results to compare yet</div> :
          <table><thead><tr><th>{board.kind === 'swingStates' ? 'State' : 'County'}</th><th>Counted</th><th>2020</th><th>2024</th><th>Tonight</th><th>Swing</th></tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index} className={row === total ? 'bb-swing-total' : undefined}>
              <th scope="row">{row.name}{row.bellwether && <small> Bellwether</small>}</th><td>{pct(row.pctIn)}</td>
              <td>{margin(row.before)}</td><td>{margin(row.was)}</td><td><strong>{margin(row.now)}</strong></td><td><strong>{margin(row.swing)}</strong></td>
            </tr>)}</tbody>
          </table>}
      </Panel></main>;
    }
    case 'polls': {
      const { rows, names } = board.data;
      return <main className="bb-content"><Panel className="bb-counties bb-types">
        {!rows.length ? <div className="bb-empty">Select a race</div> :
          <table><thead><tr><th>Source</th>{names.map((c, i) => <th key={i}>{c.name}</th>)}<th>Margin</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.source}>
              <th scope="row">{row.source}{row.detail && <small className="bb-source">{row.detail}</small>}</th>
              {row.shares ? <>{row.shares.map((share, i) => <td key={i}><strong>{(share * 100).toFixed(1)}%</strong></td>)}
                <td><strong>{Math.abs(row.margin!) < .05 ? 'Even' : `${names[row.margin! > 0 ? 0 : 1].name} +${Math.abs(row.margin!).toFixed(1)}`}</strong></td></>
                : <td colSpan={names.length + 1}>{row.note}</td>}
            </tr>)}</tbody>
          </table>}
      </Panel></main>;
    }
    case 'voterMood': {
      const { party, approval, issues } = board.data;
      return <main className="bb-content"><Panel className="bb-counties bb-types bb-mood">
        <p>{party === 'D' ? 'Democratic' : 'Republican'} president&rsquo;s approval: {approval.toFixed(0)}%</p>
        <table><thead><tr><th>Top issue</th><th>Voters naming it</th></tr></thead>
          <tbody>{issues.map(issue => <tr key={issue.name}><th scope="row">{issue.name}</th><td><strong>{issue.pct.toFixed(0)}%</strong></td></tr>)}</tbody>
        </table>
        <small className="bb-source">National pre-election polling. No breakdown by age, race or education is available.</small>
      </Panel></main>;
    }
    case 'stateRoundup':
      return <main className="bb-content bb-roundup"><Panel className="bb-state-total"><span title={board.data.stateName}>{board.data.stateName || 'STATE RESULTS'}</span><b>{pct(board.data.pctIn)}</b><small>VOTE COUNTED</small><Bar value={board.data.pctIn} label={`${board.data.stateName} vote counted`} /><small>{board.data.turnout == null || board.data.expectedTurnout == null ? 'TURNOUT ESTIMATE UNAVAILABLE' : `${fmtCompact(board.data.turnout)} REPORTED / ${fmtCompact(board.data.expectedTurnout)} EXPECTED`}</small></Panel><RaceTable rows={racesOnPage(board.data.rows, page).map(row => ({ ...row, title: row.title.replace(`${board.data.stateName} — `, '') }))} empty="NO RACES REPORTED FOR THIS STATE" /></main>;
  }
}

export function BoardGraphic({ board, station, year, page, layout: layoutOverride, bars = false }: BoardProps) {
  const [savedLayout] = useBalanceLayout();
  const layout = layoutOverride ?? savedLayout;
  const count = boardPageCount(board);
  const clock = useBoardPageClock(count, { running: page === undefined, identity: board.kind });
  const index = page === undefined ? clock.index : clampPage(page, count);
  let kicker: string;
  switch (board.kind) {
    case 'presPath': kicker = 'CALLED ELECTORAL VOTES AND THE ROAD TO 270'; break;
    case 'housePath': kicker = 'CALLED SEATS AND THE ROAD TO 218'; break;
    case 'asWeStand': kicker = `BALANCE OF POWER AT ${time(board.data.t, year)}`; break;
    case 'primaryNight': kicker = 'DELEGATES TO WIN AND TONIGHT\u2019S STATES'; break;
    case 'delegateCount': kicker = 'WHO IS WINNING THE NOMINATION'; break;
    case 'pickups': kicker = 'PARTY GAINS AND LOSSES'; break;
    case 'closest': kicker = 'THE TIGHTEST RACES STILL COUNTING'; break;
    case 'watchlist': kicker = 'KEY RACES TONIGHT'; break;
    case 'stillCounting': kicker = 'WHERE THE VOTES REMAIN'; break;
    case 'justClosed': kicker = board.data ? `${time(board.data.closeT, year)} ET` : ''; break;
    case 'comingUp': kicker = board.data ? `${time(board.data.closeT, year)} ET` : ''; break;
    case 'topOfHour': kicker = `${time(board.data.fromT, year)} TO ${time(board.data.toT, year)}`; break;
    case 'turnout': kicker = 'VOTES IN AGAINST WHAT WAS EXPECTED'; break;
    case 'countyVote': kicker = board.data.title + ' | Mix and margin of votes left'; break;
    case 'voteType': kicker = board.data.title; break;
    case 'swingCounties': kicker = `${board.data.title} | Same places, counted votes`; break;
    case 'swingStates': kicker = 'PRESIDENT | SAME PLACES, COUNTED VOTES'; break;
    case 'polls': kicker = board.data.title; break;
    case 'voterMood': kicker = 'THE NATIONAL MOOD GOING IN'; break;
    case 'stateRoundup': kicker = ''; break;
  }
  const office = 'office' in board ? board.office : undefined;
  const title = board.kind === 'topOfHour' ? 'The last hour' : board.kind === 'justClosed' ? 'Polls just closed' : boardLabel(board.kind, office);
  const style = { '--station': station.color } as CSSProperties;
  return <div className="bb-stage" style={style} data-station={station.name}>
    <div className={`bb-frame bb-kind-${board.kind}${office ? ' bb-filtered' : ''}${board.kind === 'asWeStand' ? ` bb-stand-${layout}` : ''}${board.kind === 'asWeStand' || board.kind === 'primaryNight' || board.kind === 'delegateCount' ? ' bb-restyled' : ''}${bars ? ' bb-bars-on' : ''}`}>
      <div className={`bb-layout${count > 1 ? ' bb-paged' : ''}`}>
        <Header year={year} title={title} kicker={kicker} />
        <BoardBody key={index} board={board} year={year} page={index} layout={layout} />
        {bars
          ? count > 1 && <span className="bb-page-number bb-page-floating" aria-label={`Page ${index + 1} of ${count}`}>{index + 1} / {count}</span>
          : <footer className="bb-footer">
            <span>{station.name} · {board.kind === 'primaryNight' || board.kind === 'delegateCount' ? 'PRIMARY SEASON' : 'ELECTION NIGHT'} {year}</span>
            <span className="bb-credit">DECISION DESK</span>
            {count > 1 && <span className="bb-page-number" aria-label={`Page ${index + 1} of ${count}`}>{index + 1} / {count}</span>}
          </footer>}
      </div>
    </div>
  </div>;
}

/** The broadcast setting for As we stand: race bars or President first. Saved for every board in this browser. */
export function BalanceLayoutSelect({ className = 'desk-speed' }: { className?: string }) {
  const [layout, setLayout] = useBalanceLayout();
  return <select aria-label="Balance graphic" className={className} value={layout} onChange={event => setLayout(event.target.value as BalanceLayout)}>
    {BALANCE_LAYOUTS.map(option => <option key={option.value} value={option.value}>{`Balance graphic: ${option.label}`}</option>)}
  </select>;
}
