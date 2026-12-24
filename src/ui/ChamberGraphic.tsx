import { useMemo, useState, type KeyboardEvent } from 'react';
import type { Game } from '../sim/engine';
import type { Candidate, Contest, Party } from '../sim/types';
import { activeCall } from './common';
import { fmtPct, fmtVotes } from './format';
import { GeoMap } from './GeoMap';
import { HouseSeatsMap } from './HouseSeatsMap';
import { Ctx, useGameVersion, useUi } from './store';

// Studio Command chamber balance: live semicircle seating built from the simulator's own
// calls and held seats. Every block and total comes from the game.

type Group = 'D' | 'R' | 'O' | 'U';
interface Seat { key: string; contestId?: string; group: Group; party?: Party; held?: boolean; independent?: boolean; label: string }
interface Position { x: number; y: number; angle: number; radius: number }
function caucus(candidate: Candidate, kind: 'SEN' | 'HOU'): Group {
  const party = kind === 'SEN' && candidate.party === 'I' && candidate.caucus ? candidate.caucus : candidate.party;
  return party === 'D' || party === 'R' ? party : 'O';
}

/** All seats are current user calls or held seats. Uncalled races stay neutral. */
export function chamberSeats(game: Game, kind: 'SEN' | 'HOU'): Seat[] {
  const seats: Seat[] = [];
  if (kind === 'SEN') {
    const base = game.scenario.senBase;
    for (const [party, count, independent] of [['D', base.dHold, false], ['D', base.iHoldD, true], ['R', base.rHold, false], ['R', base.iHoldR, true]] as const) {
      for (let i = 0; i < count; i++) seats.push({ key: `held-${party}-${independent}-${i}`, group: party, party: independent ? 'I' : party, held: true, independent, label: independent ? `Independent held seat · caucuses with ${party === 'D' ? 'Democrats' : 'Republicans'}` : `${party === 'D' ? 'Democratic' : 'Republican'} held seat · not up for election` });
    }
  }
  for (const contest of game.contests.filter(c => c.kind === kind)) {
    const call = activeCall(game, contest);
    const candidate = call ? contest.cands[call.cand] : undefined;
    seats.push({ key: contest.id, contestId: contest.id, group: candidate ? caucus(candidate, kind) : 'U', party: candidate?.party, independent: candidate?.party === 'I', label: `${contest.title} · ${candidate ? `${candidate.name} (${candidate.party}) · ${call!.verdict === 'miscall' ? 'incorrect call' : 'your projection'}` : 'not called'}` });
  }
  const total = kind === 'SEN' ? 100 : 435;
  while (seats.length < total) seats.push({ key: `unavailable-${seats.length}`, group: 'U', label: 'Seat not included in this scenario' });
  const order = { D: 0, O: 1, U: 2, R: 3 };
  return seats.sort((a, b) => order[a.group] - order[b.group] || Number(!!b.held) - Number(!!a.held) || a.key.localeCompare(b.key));
}

function positions(kind: 'SEN' | 'HOU', countTotal: number): Position[] {
  // Counts total exactly 100 / 435, in concentric rows with room for the center label.
  const counts = kind === 'SEN' ? [19, 23, 27, 31] : [31, 35, 39, 43, 47, 51, 55, 59, 75];
  counts[counts.length - 1] += countTotal - (kind === 'SEN' ? 100 : 435);
  const inner = kind === 'SEN' ? 322 : 252;
  const step = kind === 'SEN' ? 49 : 28;
  const out: Position[] = [];
  counts.forEach((count, row) => {
    const radius = inner + row * step;
    for (let column = 0; column < count; column++) {
      const angle = Math.PI - column / (count - 1) * Math.PI;
      out.push({ x: 640 + Math.cos(angle) * radius, y: 500 - Math.sin(angle) * radius * .73, angle, radius });
    }
  });
  // Fill from the left edge across every row; neutral seats form the middle wedge.
  return out.sort((a, b) => b.angle - a.angle || a.radius - b.radius);
}

function seatDetail(game: Game, seat: Seat): string {
  const contest: Contest | undefined = seat.contestId ? game.byId.get(seat.contestId) : undefined;
  if (!contest) return seat.label;
  return `${seat.label} · ${fmtVotes(contest.total)} votes · ${fmtPct(contest.pctIn, 0)} counted`;
}

/** Map is the default; a player's own switch lasts until the app is closed. */
export const sessionDisplay: Partial<Record<'SEN' | 'HOU', 'chamber' | 'map'>> = {};

export function ChamberGraphic({ game, kind, clean = false, onOpenState }: { game: Game; kind: 'SEN' | 'HOU'; clean?: boolean; onOpenState?: (state: string) => void }) {
  const version = useGameVersion(game);
  const parent = useUi();
  const { select } = parent;
  const [display, setDisplayState] = useState<'chamber' | 'map'>(() => sessionDisplay[kind] ?? 'map');
  const setDisplay = (next: 'chamber' | 'map') => { sessionDisplay[kind] = next; setDisplayState(next); };
  const [mapSelected, setMapSelected] = useState<string | null>(null);
  const mapCtx = useMemo(() => ({ ...parent, selected: mapSelected, select: setMapSelected }), [parent, mapSelected]);
  const [hovered, setHovered] = useState<Seat | null>(null);
  const seats = useMemo(() => chamberSeats(game, kind), [game, kind, version]);
  const points = useMemo(() => positions(kind, seats.length), [kind, seats.length]);
  const tally = game.tally(kind);
  const expectedTotal = kind === 'SEN' ? 100 : 435;
  const total = seats.length;
  const unknown = seats.filter(s => s.group === 'U').length;
  const independents = seats.filter(s => s.independent).length;
  const vp = game.scenario.senBase.vpParty;
  const required = kind === 'SEN' ? 51 : 218;
  const dRequired = kind === 'SEN' && vp === 'D' ? 50 : required;
  const rRequired = kind === 'SEN' && vp === 'R' ? 50 : required;
  const control = tally.called[0] >= dRequired ? 'DEMOCRATIC CONTROL' : tally.called[1] >= rRequired ? 'REPUBLICAN CONTROL' : null;
  const held = kind === 'SEN' ? seats.filter(s => s.held).length : 0;
  const blockWidth = kind === 'SEN' ? 29 : 13;
  const blockHeight = kind === 'SEN' ? 21 : 10;
  // On air the seats are not links: no click or focus can change the picture.
  const activate = (seat: Seat) => { if (!clean && seat.contestId) select(seat.contestId); };
  const keyDown = (event: KeyboardEvent<SVGGElement>, seat: Seat) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(seat); } };
  return <section className={`chamber-graphic ${clean ? 'chamber-clean' : ''}`} aria-label={`${kind === 'SEN' ? 'Senate' : 'House'} balance of power`}>
    <header className="chamber-title"><h2>{kind === 'SEN' ? 'SENATE' : 'HOUSE'} AT THIS HOUR</h2>{!clean && <nav className="chamber-view-switch" aria-label={`${kind === 'SEN' ? 'Senate' : 'House'} display`}><button type="button" aria-pressed={display === 'chamber'} onClick={() => setDisplay('chamber')}>Semicircle</button><button type="button" aria-pressed={display === 'map'} onClick={() => setDisplay('map')}>Map</button></nav>}<div><b>{unknown}</b><span>SEATS<br/>UNDECIDED</span></div></header>
    <div className="chamber-totals"><div className="chamber-party chamber-dem"><b>{tally.called[0]}</b><span>DEM<span className="chamber-caucus">{kind === 'SEN' ? 'CAUCUS' : 'SEATS'}</span></span></div><div className="chamber-party chamber-other"><b>{tally.called[2]}</b><span>OTHER<span className="chamber-caucus">SEATS</span></span></div><div className="chamber-party chamber-rep"><b>{tally.called[1]}</b><span>REP<span className="chamber-caucus">{kind === 'SEN' ? 'CAUCUS' : 'SEATS'}</span></span></div></div>
    {display === 'map' ? <div className="chamber-map-surface">{kind === 'SEN' ? <Ctx.Provider value={mapCtx}><GeoMap game={game} kind="SEN" layer="results" broadcast fillContainer hideControls={clean}/>{!clean && mapSelected && game.byId.get(mapSelected)?.kind === 'SEN' && <button type="button" className="chamber-map-inspect" onClick={() => select(mapSelected)}>Review {game.byId.get(mapSelected)!.stateName} race →</button>}</Ctx.Provider> : <HouseSeatsMap game={game} clean={clean} onOpenState={onOpenState}/>}</div> : <div className="chamber-arch"><svg viewBox="0 100 1280 465" preserveAspectRatio="xMidYMid meet" role="group" aria-label={`${total} seats: ${tally.called[0]} Democratic, ${tally.called[1]} Republican, ${tally.called[2]} other, ${unknown} undecided`}>
      {seats.map((seat, index) => {
        const point = points[index];
        const rotate = (point.angle * 180 / Math.PI - 90) * -.27;
        const x = -blockWidth / 2, y = -blockHeight / 2;
        return <g key={seat.key} data-group={seat.group} transform={`translate(${point.x.toFixed(2)} ${point.y.toFixed(2)}) rotate(${rotate.toFixed(2)})`} className={`chamber-seat ${seat.contestId ? 'chamber-seat-link' : ''} ${seat.held ? 'chamber-held' : ''}`} onClick={() => activate(seat)} onKeyDown={event => keyDown(event, seat)} onMouseEnter={() => setHovered(seat)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(seat)} onBlur={() => setHovered(null)} tabIndex={!clean && seat.contestId ? 0 : undefined} role={!clean && seat.contestId ? 'button' : 'img'} aria-label={seatDetail(game, seat)}>
          <title>{seatDetail(game, seat)}</title>
          <rect x={x} y={y} width={blockWidth} height={blockHeight} rx={kind === 'SEN' ? 4.5 : 2.5} className="chamber-seat-block" strokeWidth="1.2"/>
          {seat.independent && <path d={`M${x + 2} ${y + 2}h${blockWidth - 4}`} className="chamber-seat-independent" strokeWidth="2.3"/>}
        </g>;
      })}
      <g className="chamber-center-plate">
        <rect x="490" y="370" width="300" height="180" rx="18" />
        <text x="640" y="416" className="chamber-majority-label" textAnchor="middle">{control || 'SEATS FOR A MAJORITY'}</text>
        <text x="640" y="490" className="chamber-majority-number" textAnchor="middle">{required}</text>
        <text x="640" y="532" className="chamber-total-label" textAnchor="middle">{total} TOTAL SEATS</text>
      </g>
    </svg></div>}
    <footer className="chamber-footer"><div className="chamber-legend"><span><i className="chamber-key-dem"/>Democratic</span><span><i className="chamber-key-rep"/>Republican</span><span><i className="chamber-key-unknown"/>Undecided</span>{independents > 0 && <span><i className="chamber-key-independent"/>{independents} independent{independents !== 1 ? 's' : ''}{kind === 'SEN' ? ' included by caucus' : ''}</span>}</div><p className="chamber-detail" aria-live="polite">{total !== expectedTotal ? `This older scenario contains ${total} seats; all races are shown. ` : ''}{display === 'map' ? clean ? kind === 'SEN' ? 'Map shows this year’s races.' : 'Tied delegations appear purple.' : kind === 'SEN' ? 'Map shows this year’s races. Double-click a state for counties; choose Review race to make your call.' : 'Double-click a state to explore its districts, then select a district to review its race. Tied delegations appear purple.' : hovered ? seatDetail(game, hovered) : kind === 'SEN' ? `${held} seats not up for election included. At 50–50, the ${vp === 'D' ? 'Democratic' : 'Republican'} vice president breaks the tie.` : clean ? 'Each block is one House district.' : 'Each block is one House district. Select a seat to inspect its race.'}</p></footer>
  </section>;
}
