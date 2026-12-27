import { memo, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { inParty, usePrimaryParty } from './primary-party';
import type { Game } from '../sim/engine';
import type { Contest, Party, Unit } from '../sim/types';
import { activeCall, activeTooClose, TOO_CLOSE_COLOR } from './common';
import { fmtMargin, fmtPct, fmtSwing, fmtVotes, partyColor, unitSwing } from './format';
import { CITY_LABELS, CODE_BY_FIPS, fitBounds, loadCountyGeometry, placeCityLabels, stateLabelAnchor, type Bounds, type CountyGeometry, type MapShape } from './mapGeometry';
import { useGameVersion, useUi } from './store';
import { CountyCard } from './CountyCard';
import { countyCard } from './county-card';
import { ZOOM_REQUEST_MAX_AGE_MS, type MapZoomRequest } from './live-zoom';

interface Geo {
  w: number; h: number; counties: Record<string, string>;
  states: Record<string, { d: string; bbox: Bounds }>; border: string;
}
let geoCache: Geo | null = null;
export const preloadGeo = () => import('./geo.json').then((m) => (geoCache = m.default as unknown as Geo));
export type MapLayer = 'results' | 'swing' | 'prior';
interface Entry { c: Contest; u: Unit | null }
export interface Tip { key: string; county: boolean; x: number; y: number; pinned?: boolean }
export interface MapTipStore {
  getTip: () => Tip | null;
  getPinnedCounty: () => string | null;
  isPinned: () => boolean;
  setTip: (next: Tip | null) => void;
  clearIfUnpinned: () => void;
  subscribeTip: (listener: () => void) => () => void;
  subscribePinned: (listener: () => void) => () => void;
}
export function createMapTipStore(): MapTipStore {
  let tip: Tip | null = null;
  const tipListeners = new Set<() => void>();
  const pinnedListeners = new Set<() => void>();
  const pinnedCountyOf = (value: Tip | null): string | null => value?.county && value.pinned ? value.key : null;
  const setTip = (next: Tip | null) => {
    const prevPinned = pinnedCountyOf(tip);
    tip = next;
    const nextPinned = pinnedCountyOf(tip);
    for (const listener of tipListeners) listener();
    if (prevPinned !== nextPinned) for (const listener of pinnedListeners) listener();
  };
  return {
    getTip: () => tip,
    getPinnedCounty: () => pinnedCountyOf(tip),
    isPinned: () => !!tip?.pinned,
    setTip,
    clearIfUnpinned: () => { if (tip && !tip.pinned) setTip(null); },
    subscribeTip: (listener) => { tipListeners.add(listener); return () => { tipListeners.delete(listener); }; },
    subscribePinned: (listener) => { pinnedListeners.add(listener); return () => { pinnedListeners.delete(listener); }; },
  };
}

const EMPTY_ANCHORS = new Map<string, [number, number]>();
const stateAnchorMapCache = new WeakMap<Geo, Map<string, [number, number]>>();
function getStateAnchors(geo: Geo | null): Map<string, [number, number]> {
  if (!geo) return EMPTY_ANCHORS;
  let anchors = stateAnchorMapCache.get(geo);
  if (!anchors) {
    anchors = new Map(Object.entries(geo.states).map(([code, shape]) => [code, stateLabelAnchor(shape.d)]));
    stateAnchorMapCache.set(geo, anchors);
  }
  return anchors;
}

interface StateCountyGroup {
  stateFips: string;
  stateCode: string | undefined;
  counties: readonly [string, string][];
}
const EMPTY_STATE_COUNTY_GROUPS: readonly StateCountyGroup[] = [];
const EMPTY_COUNTIES: readonly MapShape[] = [];
const countiesByStateCache = new WeakMap<Geo, readonly StateCountyGroup[]>();
function getNationalCountiesByState(geo: Geo | null): readonly StateCountyGroup[] {
  if (!geo) return EMPTY_STATE_COUNTY_GROUPS;
  let groups = countiesByStateCache.get(geo);
  if (!groups) {
    const byFips = new Map<string, [string, string][]>();
    for (const entry of Object.entries(geo.counties)) {
      const stateFips = entry[0].slice(0, 2);
      let list = byFips.get(stateFips);
      if (!list) { list = []; byFips.set(stateFips, list); }
      list.push(entry);
    }
    groups = [...byFips.entries()].map(([stateFips, counties]) => ({
      stateFips,
      stateCode: CODE_BY_FIPS.get(stateFips),
      counties,
    }));
    countiesByStateCache.set(geo, groups);
  }
  return groups;
}

export function nationalStateSignature(contest: Contest | undefined, game: Game, closedOnly: boolean): string {
  if (!contest) return 'none';
  const closed = !closedOnly || game.t >= contest.closeT ? 1 : 0;
  return `${contest.total}:${contest.unitsDone}:${contest.pctIn}:${closed}`;
}

interface NationalStateCountiesProps {
  counties: readonly [string, string][];
  index: Map<string, Entry>;
  game: Game;
  layer: MapLayer;
  closedOnly: boolean;
  broadcast: boolean;
  nationalArtwork: boolean;
  signature: string;
  fillFn?: typeof nationalCountyFill;
}

export const NationalStateCounties = memo(function NationalStateCounties({
  counties, index, game, layer, closedOnly, broadcast, nationalArtwork, fillFn = nationalCountyFill,
}: NationalStateCountiesProps) {
  return <>{counties.map(([fips, d]) => {
    const entry = index.get(fips);
    return <path key={fips} data-national-county={fips} data-f={fips} d={d}
      fill={fillFn(entry, game, layer, closedOnly, broadcast, nationalArtwork)} fillRule="evenodd"
      stroke="#fff" strokeWidth={.4} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
      style={{ ...NO_OUTLINE, cursor: entry ? 'pointer' : 'default' }} role="button" tabIndex={-1} aria-disabled={!entry}
      aria-label={`${entry?.u?.name ?? (entry?.c.state === 'DC' ? 'District of Columbia' : `County ${fips}`)}. ${entry ? 'Show reported county results. Double-click to open state counties.' : 'No county reporting unit in this scenario.'}`}/>;
  })}</>;
});

interface MapTooltipOverlayProps {
  tipStore: MapTipStore;
  game: Game;
  index: Map<string, Entry>;
  states: Map<string, Contest>;
  detail: CountyGeometry | null;
  zoomState: string | null;
  size: { width: number; height: number };
  countyCards: boolean;
}

function MapTooltipOverlay({ tipStore, game, index, states, detail, zoomState, size, countyCards }: MapTooltipOverlayProps) {
  const tip = useSyncExternalStore(tipStore.subscribeTip, tipStore.getTip, () => null);
  if (!tip) return null;
  const tipEntry = tip.county ? index.get(tip.key) : states.has(tip.key) ? { c: states.get(tip.key)!, u: null } : undefined;
  const lines = tipEntry ? mapTipLines(tipEntry, game) : tip.county ? [detail?.counties[zoomState ?? '']?.find((c) => c.id === tip.key)?.name ?? 'County', 'No county reporting unit in this scenario'] : [];
  if (countyCards && tip.pinned && tipEntry?.u) return <CountyCard key={tip.key} data={countyCard(tipEntry.c, tipEntry.u)} onClose={() => tipStore.setTip(null)}/>;
  if (!lines.length) return null;
  return <div className="maptip" role="status" style={{ left: tip.x, top: Math.max(8, Math.min(tip.y, size.height - (lines.length + 1) * 18 - 16)), maxWidth: 'calc(100% - 16px)', whiteSpace: 'normal', maxHeight: 'calc(100% - 16px)', overflowY: 'auto', pointerEvents: tip.pinned ? 'auto' : 'none' }}>
    {lines.map((text, i) => <div key={i} className={i === 0 ? 'b' : ''}>{text}</div>)}
    {tip.pinned && <button type="button" aria-label="Close county results" style={{ pointerEvents: 'auto', marginTop: 5, font: 'inherit', cursor: 'pointer', background: 'transparent', color: 'inherit', border: '1px solid #ffffff77' }} onClick={() => tipStore.setTip(null)}>Close</button>}
  </div>;
}

function NationalCountyHighlights({ tipStore, focus, counties, px }: { tipStore: MapTipStore; focus: string | null; counties: Record<string, string>; px: number }) {
  const pinned = useSyncExternalStore(tipStore.subscribePinned, tipStore.getPinnedCounty, () => null);
  const keys = [...new Set([focus, pinned])].filter((key): key is string => !!key && !!counties[key]);
  return <g fill="none" stroke={HIGHLIGHT} strokeWidth={px * 1.6} strokeLinejoin="round" pointerEvents="none" aria-hidden="true">
    {keys.map(key => <path key={key} data-highlight-county={key} d={counties[key]} fillRule="evenodd"/>)}
  </g>;
}

function ZoomedCountyHighlights({ tipStore, focus, counties }: { tipStore: MapTipStore; focus: string | null; counties: readonly MapShape[] }) {
  const pinned = useSyncExternalStore(tipStore.subscribePinned, tipStore.getPinnedCounty, () => null);
  return <>{counties.filter(county => focus === county.id || pinned === county.id).map(county => <path key={county.id} d={county.d} fillRule="evenodd" data-highlight-county={county.id} />)}</>;
}
interface Props {
  game: Game; kind: 'PRES' | 'SEN' | 'GOV'; layer?: MapLayer; closedOnly?: boolean; reportedOnly?: boolean;
  initialZoomState?: string;
  /** Lab sidebar: zoom into this state once, right after the request is made. */
  externalZoom?: MapZoomRequest | null;
  /** Kept for saved UI integrations; overview is statewide and zoom reveals counties. */
  detail?: 'county' | 'state';
  broadcast?: boolean; fillContainer?: boolean; onZoomChange?: (state: string | null) => void;
  /** On air: no zoom or reset buttons on the picture. */
  hideControls?: boolean;
  /** Opt-in national board artwork; ordinary county and projection maps are unchanged. */
  nationalArtwork?: boolean; showLabels?: boolean; callsOnly?: boolean;
  /** National county overview uses reported county returns, never statewide projections. */
  nationalDetail?: 'states' | 'counties';
  /** Opt-in selected-state silhouette artwork, without surrounding geography. */
  isolatedState?: boolean;
  /** National view frames only these states (a primary night's contests) instead of the whole country. */
  focusStates?: readonly string[];
  /** A pinned county opens a results card with a past-election comparison instead of the small tooltip. */
  countyCards?: boolean;
}
const NONE = '#333333', UNREPORTED = '#67717f', ARTWORK_UNREPORTED = '#bfbfbf', HIGHLIGHT = '#efdf17';
const CALLOUTS: Record<string, [number, number]> = { VT: [1027, 60], NH: [1027, 115], MA: [1027, 170], RI: [1027, 225], CT: [1027, 280], NJ: [1027, 335], DE: [1027, 390], MD: [1027, 445], DC: [1027, 500] };
let textMeasureContext: CanvasRenderingContext2D | null = null;
function measureCityText(text: string, pixels: number): number {
  if (typeof document !== 'undefined') {
    textMeasureContext ??= document.createElement('canvas').getContext('2d');
    if (textMeasureContext) {
      textMeasureContext.font = `400 ${pixels}px ElectionReference, ElectionDesk, Arial, sans-serif`;
      return textMeasureContext.measureText(text).width + 3;
    }
  }
  return text.length * pixels * .58 + 3;
}

const NO_OUTLINE: CSSProperties = { outline: 'none', WebkitTapHighlightColor: 'transparent' };

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(hex: string, t: number, pale = false): string {
  const rgb = hexRgb(hex), base = hexRgb(pale ? '#e3edf3' : '#1d2840');
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${base.map((v, i) => Math.round(v + (rgb[i] - v) * k)).join(',')})`;
}
const colorFor = (p: Party, bc: boolean) => bc && p === 'D' ? '#38a6e7' : bc && p === 'R' ? '#d43c3e' : partyColor(p);
const PRIMARY_COLORS = ['#2da5ee', '#ee8b36', '#a77be9', '#36bea3', '#e3619e', '#d4b63f'];
/** Primary contenders share a party, so map colors identify candidates rather than parties. */
export function mapCandidateColor(c: Contest, index: number, broadcast = true): string {
  const candidate = c.cands[index];
  if (!candidate) return UNREPORTED;
  return c.primary ? candidate.color ?? PRIMARY_COLORS[index % PRIMARY_COLORS.length] : colorFor(candidate.party, broadcast);
}
function fillFor(c: Contest, votes: number[], total: number, pct: number, bc: boolean): string {
  if (total <= 0) return UNREPORTED;
  const order = votes.map((_, i) => i).sort((a, b) => votes[b] - votes[a]), a = order[0];
  if (a == null || !c.cands[a]) return UNREPORTED;
  const margin = (votes[a] - (votes[order[1]] ?? 0)) / total;
  if (margin <= 0) return UNREPORTED;
  const strength = bc ? Math.min(1, .48 + margin * 1.9) : Math.min(1, .32 + margin * 1.7) * (.55 + .45 * Math.min(1, pct));
  return mix(mapCandidateColor(c, a, bc), strength, bc);
}
export function mapEntryFill(e: Entry | undefined, game: Game, layer: MapLayer, closedOnly: boolean, bc: boolean, reportedOnly = false): string {
  if (!e) return NONE;
  const { c, u } = e;
  // A primary has no D–R historical swing. Its only supported layer is current returns.
  if (c.primary) layer = 'results';
  if (closedOnly && game.t < c.closeT && layer !== 'prior') return NONE;
  if (layer === 'prior') return fillFor(c, u ? u.prior : c.priorState, 1, 1, bc);
  if (layer === 'swing') {
    const swing = unitSwing(u ?? { rep: c.votes, total: c.total, prior: c.priorState });
    return swing == null ? UNREPORTED : mix(colorFor(c.cands[swing >= 0 ? 0 : 1].party, bc), .18 + .82 * Math.min(1, Math.abs(swing) / 16), bc);
  }
  if (!u && !reportedOnly) {
    const call = activeCall(game, c);
    if (call) return mapCandidateColor(c, call.cand, bc);
    if (activeTooClose(game, c)) return TOO_CLOSE_COLOR;
  }
  const pct = u ? u.done >= u.batches.length ? 1 : Math.min(.99, u.total / Math.max(1, u.expected)) : c.pctIn;
  return fillFor(c, u ? u.rep : c.votes, u ? u.total : c.total, pct, bc);
}

/** County overview deliberately ignores statewide calls, including the one-county DC fallback. */
export function nationalCountyFill(e: Entry | undefined, game: Game, layer: MapLayer, closedOnly: boolean, broadcast: boolean, nationalArtwork: boolean): string {
  const fill = mapEntryFill(e, game, layer, closedOnly, broadcast, true);
  return fill === NONE || fill === UNREPORTED ? nationalArtwork ? ARTWORK_UNREPORTED : UNREPORTED : fill;
}

/** Flat county winner colors for the isolated state board; no statewide call inference. */
export function isolatedCountyFill(e: Entry | undefined, game: Game, layer: MapLayer, closedOnly: boolean, broadcast: boolean): string {
  if (!e || closedOnly && game.t < e.c.closeT && layer !== 'prior') return ARTWORK_UNREPORTED;
  if (layer !== 'results') return mapEntryFill(e, game, layer, closedOnly, broadcast, true);
  const votes = e.u?.rep ?? e.c.votes, total = e.u?.total ?? e.c.total;
  if (!total) return ARTWORK_UNREPORTED;
  const order = votes.map((_, i) => i).sort((a, b) => votes[b] - votes[a]);
  const winner = order[0];
  if (winner == null || votes[winner] <= (votes[order[1]] ?? 0)) return ARTWORK_UNREPORTED;
  const party = e.c.cands[winner]?.party;
  return e.c.primary ? mapCandidateColor(e.c, winner, broadcast) : party === 'D' ? '#1490dc' : party === 'R' ? '#cc1c2c' : mapCandidateColor(e.c, winner, broadcast);
}
export function mapTipLines(e: Entry, game: Game): string[] {
  const { c, u } = e, votes = u ? u.rep : c.votes, total = u ? u.total : c.total;
  const lines = [u ? `${u.name}, ${c.state}` : c.title];
  if (!u && activeTooClose(game, c)) lines.push('Too close to call');
  if (total > 0) {
    const order = c.cands.map((_, i) => i).sort((a, b) => votes[b] - votes[a]).slice(0, c.primary ? c.cands.length : 3);
    for (const i of order) lines.push(`${c.primary ? c.cands[i].name : `${c.cands[i].last} (${c.cands[i].party})`} ${fmtPct(votes[i] / total)} · ${fmtVotes(votes[i])}`);
    const complete = u ? u.done >= u.batches.length : c.pctIn >= 1;
    const pct = u ? Math.min(.99, total / Math.max(1, u.expected)) : c.pctIn;
    lines.push(complete ? 'All votes in' : `~${fmtPct(pct, 0)} in`);
    if (!c.primary) lines.push(`Swing vs 2024: ${fmtSwing(unitSwing(u ?? { rep: votes, total, prior: c.priorState }))}`);
  } else lines.push(game.t >= c.closeT ? 'No votes reported yet' : 'Polls not yet closed');
  if (c.primary) {
    if (!u) {
      const date = new Date(`${c.primary.date.slice(0, 10)}T12:00:00Z`);
      lines.push(`${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}${c.primary.downBallot ? '' : ` · ${c.primary.delegates} delegates`}`);
      if (c.primary.downBallot) lines.push('Plurality winner is the nominee');
      else lines.push(c.primary.cycle ? (c.primary.cycle.format === 'caucus' ? 'Caucus delegates' : 'Statewide and district delegates') : c.primary.allocation === 'winner-take-all' ? 'Winner-take-all delegates' : `Proportional delegates · ${Math.round(c.primary.threshold * 100)}% threshold`);
    }
    return lines;
  }
  const h = u?.history, prior = u ? u.prior : c.priorState;
  lines.push(`Previous: 2024 ${fmtMargin(h ? h[2] : (prior[0] - prior[1]) * 100)}${h ? ` · 2020 ${fmtMargin(h[1])} · 2016 ${fmtMargin(h[0])}` : ''}`);
  return lines;
}

export function GeoMap({ game, kind, layer = 'results', closedOnly = false, broadcast = true, fillContainer = false, onZoomChange, initialZoomState, hideControls = false, externalZoom, reportedOnly = false, nationalArtwork = false, showLabels = true, callsOnly = false, nationalDetail = 'states', isolatedState = false, focusStates, countyCards = false }: Props) {
  if (game.scenario.primary) layer = 'results';
  const { selected, select } = useUi();
  const reliefId = useId();
  const version = useGameVersion(game);
  const [geo, setGeo] = useState<Geo | null>(geoCache);
  const [detail, setDetail] = useState<CountyGeometry | null>(null);
  const [zoomState, setZoomState] = useState<string | null>(null);
  const tipStore = useMemo(() => createMapTipStore(), []);
  const [focus, setFocus] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [fontsReady, refreshLabels] = useState(0);
  useEffect(() => { let active = true; document.fonts?.ready.then(() => { if (active) refreshLabels(n => n + 1); }); return () => { active = false; }; }, []);
  const [size, setSize] = useState({ width: 900, height: fillContainer ? 835 : 560 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const wrap = useRef<HTMLDivElement>(null), zoomRequest = useRef(0), pendingZoom = useRef<string | null>(null), onZoom = useRef(onZoomChange);
  onZoom.current = onZoomChange;
  useEffect(() => { if (!geo) preloadGeo().then(setGeo).catch(() => setError('The map could not be loaded.')); }, [geo]);
  useEffect(() => {
    const node = wrap.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [geo]);
  useEffect(() => {
    zoomRequest.current++;
    pendingZoom.current = null;
    setZoomState(null); tipStore.setTip(null); setFocus(null); onZoom.current?.(null);
  }, [game, kind, tipStore]);
  const party = usePrimaryParty();
  const { index, states } = useMemo(() => {
    const index = new Map<string, Entry>(), states = new Map<string, Contest>();
    for (const c of game.contests) {
      if (c.kind !== kind || !inParty(c, party)) continue;
      states.set(c.state, c);
      for (const u of c.units) if (u.fips) index.set(u.fips.padStart(5, '0'), { c, u });
      if (c.state === 'DC' && !index.has('11001')) index.set('11001', { c, u: null });
    }
    return { index, states };
  }, [game, kind, party]);
  const stateAnchors = getStateAnchors(geo);
  const splitStateParties = useMemo(() => {
    const split = new Map<string, Party[]>();
    if (!nationalArtwork || !callsOnly || reportedOnly || kind !== 'PRES') return split;
    for (const code of ['ME', 'NE']) {
      const state = states.get(code), call = state ? activeCall(game, state) : undefined;
      const stateParty = call && state?.cands[call.cand]?.party;
      if (!stateParty) continue;
      const parties = new Set<Party>([stateParty]);
      for (const district of game.contests) {
        if (district.kind !== 'PRES_CD' || district.state !== code) continue;
        const districtCall = activeCall(game, district), party = districtCall && district.cands[districtCall.cand]?.party;
        if (party) parties.add(party);
      }
      if (parties.size > 1) split.set(code, [...parties]);
    }
    return split;
  }, [game, version, states, nationalArtwork, callsOnly, reportedOnly, kind]);
  const nationalCounties = nationalDetail === 'counties' && !zoomState;
  const countiesByState = getNationalCountiesByState(geo);
  const sel = selected ? game.byId.get(selected) : undefined;
  const selectedState = sel && (sel.kind === kind || kind === 'PRES' && sel.kind === 'PRES_CD') ? sel.state : null;
  const back = () => {
    zoomRequest.current++;
    pendingZoom.current = null;
    setZoomState(null); tipStore.setTip(null); setFocus(null); setError(''); onZoom.current?.(null);
  };
  const zoomTo = async (code: string) => {
    // Territories and Democrats Abroad have contests but no shape to frame.
    if (!states.has(code) || geo && !geo.states[code]) return;
    const request = ++zoomRequest.current;
    pendingZoom.current = code;
    setError(''); tipStore.setTip(null);
    try {
      const geometry = detail ?? await loadCountyGeometry();
      if (request !== zoomRequest.current) return;
      if (!geometry.states[code]) throw new Error('County boundaries are unavailable.');
      pendingZoom.current = null;
      setDetail(geometry); setZoomState(code); setFocus(null); onZoom.current?.(code);
    } catch (err) {
      if (request === zoomRequest.current) { pendingZoom.current = null; setError(err instanceof Error ? err.message : 'County boundaries are unavailable.'); }
    }
  };
  useEffect(() => {
    if (initialZoomState) void zoomTo(initialZoomState);
    // The presentation supplies a fixed state; normal map navigation remains user-controlled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, kind, initialZoomState]);
  useEffect(() => {
    if (externalZoom && Date.now() - externalZoom.at < ZOOM_REQUEST_MAX_AGE_MS) void zoomTo(externalZoom.state);
    // Only a new request (new n) should zoom; ordinary selection and navigation stay user-controlled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalZoom?.n]);
  const showTip = (key: string, county: boolean, ev?: MouseEvent<SVGElement>, pinned = false) => {
    const rect = wrap.current?.getBoundingClientRect();
    const x = ev && rect ? ev.clientX - rect.left + 14 : 14, y = ev && rect ? ev.clientY - rect.top + 14 : 64;
    const currentSize = sizeRef.current;
    tipStore.setTip({ key, county, pinned, x: Math.max(8, Math.min(x, currentSize.width - 310)), y: Math.max(8, Math.min(y, currentSize.height - 172)) });
  };
  useEffect(() => {
    // A state the presentation pins (initialZoomState) stays open when nothing is selected.
    if (!selectedState) { if (!initialZoomState) back(); }
    else if (zoomState && selectedState !== zoomState || pendingZoom.current && selectedState !== pendingZoom.current) void zoomTo(selectedState);
  }, [selectedState]);
  const stateKey = (ev: KeyboardEvent<SVGGElement>, code: string) => {
    const c = states.get(code);
    if (!c) return;
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(c.id); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); select(c.id); void zoomTo(code); }
  };
  const region = zoomState ? detail?.states[zoomState] : undefined;
  const counties = zoomState ? detail?.counties[zoomState] ?? EMPTY_COUNTIES : EMPTY_COUNTIES;
  const aspect = Math.max(.5, Math.min(2.5, size.width / size.height));
  const focusKey = focusStates?.join(',') ?? '';
  const focusBox = useMemo<Bounds | null>(() => {
    if (!geo || !focusKey) return null;
    let box: Bounds | null = null;
    for (const code of focusKey.split(',')) {
      const shape = geo.states[code];
      if (!shape) continue;
      const [x0, y0, x1, y1] = shape.bbox;
      box = box ? [Math.min(box[0], x0), Math.min(box[1], y0), Math.max(box[2], x1), Math.max(box[3], y1)] : [x0, y0, x1, y1];
    }
    if (!box) return null;
    // Fill the map with the states, with a little margin; only the tiniest states (RI, DE) are held back so they stay legible.
    const pad = 1.15, minSpan = 70, cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    const half = [Math.max(minSpan, (box[2] - box[0]) * pad) / 2, Math.max(minSpan * .7, (box[3] - box[1]) * pad) / 2];
    return [cx - half[0], cy - half[1], cx + half[0], cy + half[1]];
  }, [geo, focusKey]);
  const vb: Bounds = region ? fitBounds(region.bbox, aspect) : focusBox ? fitBounds(focusBox, aspect) : [0, 0, (geo?.w ?? 975) + (showLabels ? 85 : 0), geo?.h ?? 610];
  const [vb0, vb1, vb2, vb3] = vb;
  const px = Math.max(vb2 / size.width, vb3 / size.height), countyStroke = px * (broadcast ? 3 : 1.4);
  const cityFontPixels = Math.max(13, Math.min(24, size.width * .024));
  const cityFont = cityFontPixels * px;
  const stateFontPixels = Math.max(11, Math.min(16, size.width * .018));
  const stateFont = stateFontPixels * px;
  const calloutWidth = Math.max(40, stateFont * 2.6), calloutHeight = Math.max(26, stateFont * 1.65);
  const calloutPosition = (code: string): [number, number] => [Math.min(CALLOUTS[code][0], vb0 + vb2 - 9 * px - calloutWidth / 2), CALLOUTS[code][1]];
  const cities = useMemo(
    () => region && zoomState
      ? placeCityLabels(CITY_LABELS[zoomState] ?? [], counties as MapShape[], [vb0, vb1, vb2, vb3], px, cityFontPixels, text => measureCityText(text, cityFontPixels))
      : [],
    [region, zoomState, counties, vb0, vb1, vb2, vb3, px, cityFontPixels, fontsReady],
  );
  const controlStyle: CSSProperties = { position: 'absolute', left: 12, top: 12, zIndex: 3, color: '#fff', background: '#152131eb', border: '1px solid #ffffff77', borderRadius: broadcast ? 0 : 5, padding: '9px 12px', font: '700 12px Arial,sans-serif', cursor: 'pointer' };
  if (!geo) return <div className="geoload" role="status">{error || 'Loading map…'}</div>;
  return <div className={`geomap${broadcast ? ' geomap-broadcast' : ''}${isolatedState ? ' geomap-isolated-state' : ''}`} data-national-detail={nationalCounties ? 'counties' : 'states'} ref={wrap}
    style={{ position: 'relative', width: '100%', height: fillContainer ? '100%' : undefined, aspectRatio: fillContainer ? undefined : '1060 / 610', maxWidth: fillContainer ? 'none' : undefined, overflow: 'hidden', background: broadcast ? '#194f74' : undefined, borderRadius: broadcast ? 0 : undefined }}
    onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); if (countyCards && tipStore.getPinnedCounty()) tipStore.setTip(null); else back(); } }}>
    <svg viewBox={vb.join(' ')} preserveAspectRatio="xMidYMid meet" role="group"
      aria-label={zoomState ? `${states.get(zoomState)?.stateName ?? zoomState} county map. Escape returns to the whole US.` : nationalCounties ? 'United States reported results by county. Select a county for returns or double-click to zoom into its state. State controls support Enter and Arrow up.' : 'Election results by state. Select a state, then use Zoom, or double-click to open counties.'}
      style={{ display: 'block', width: '100%', height: '100%', outline: 'none' }}>
      <title>{zoomState ? `${states.get(zoomState)?.stateName ?? zoomState} county ${layer === 'prior' ? '2024 results' : layer === 'swing' ? 'swing versus 2024' : 'reported results'}` : 'United States election results'}</title>
      {nationalArtwork && !region && splitStateParties.size > 0 && <defs>{[...splitStateParties].map(([code, parties]) => <pattern key={code} id={`${reliefId}-split-${code}`} width={px * 20} height={px * 20} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">{parties.map((party, i) => <rect key={party} x={px * 20 * i / parties.length} y="0" width={px * 20 / parties.length + .1} height={px * 20} fill={party === 'D' ? '#1490dc' : party === 'R' ? '#cc1c2c' : partyColor(party)}/>)}</pattern>)}</defs>}
      {nationalArtwork && !region && <g aria-hidden="true" pointerEvents="none" className="map-relief"><defs><path id={reliefId} d={Object.values(geo.states).map(shape => shape.d).join(' ')}/></defs>{[12, 10, 8, 6, 4, 2].map(depth => <use key={depth} href={`#${reliefId}`} transform={`translate(${depth * .28} ${depth})`} fill={depth > 8 ? '#b7b9bb' : depth > 4 ? '#c8cacc' : '#dedfe0'}/>)}</g>}
      {nationalCounties && <g className="national-county-results"
        onClick={ev => { const key = (ev.target as SVGPathElement).dataset?.nationalCounty; const entry = key ? index.get(key) : undefined; if (key && entry) { select(entry.c.id); showTip(key, true, ev, true); } }}
        onDoubleClick={ev => { const key = (ev.target as SVGPathElement).dataset?.nationalCounty; const entry = key ? index.get(key) : undefined; if (entry) { ev.preventDefault(); select(entry.c.id); void zoomTo(entry.c.state); } }}
        onKeyDown={ev => { const key = (ev.target as SVGPathElement).dataset?.nationalCounty; const entry = key ? index.get(key) : undefined; if (!key || !entry) return; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(entry.c.id); showTip(key, true, undefined, true); } if (ev.key === 'ArrowUp') { ev.preventDefault(); select(entry.c.id); void zoomTo(entry.c.state); } }}
        onFocus={ev => { const key = (ev.target as SVGPathElement).dataset?.nationalCounty; if (key && index.has(key)) { setFocus(key); showTip(key, true); } }} onBlur={() => setFocus(null)}
        onMouseMove={ev => { const key = (ev.target as SVGPathElement).dataset?.nationalCounty; if (key && !tipStore.isPinned()) showTip(key, true, ev); }}
        onMouseLeave={() => tipStore.clearIfUnpinned()}>
        {countiesByState.map((group) => {
          const contest = group.stateCode ? states.get(group.stateCode) : undefined;
          return <NationalStateCounties key={group.stateFips} counties={group.counties} index={index} game={game} layer={layer} closedOnly={closedOnly} broadcast={broadcast} nationalArtwork={nationalArtwork} signature={nationalStateSignature(contest, game, closedOnly)} />;
        })}
      </g>}
      {!region && Object.entries(geo.states).map(([code, shape]) => {
        const c = states.get(code), chosen = selectedState === code;
        const call = c ? activeCall(game, c) : undefined;
        const rawFill = callsOnly && !reportedOnly && c && !call && !activeTooClose(game, c) ? UNREPORTED : mapEntryFill(c ? { c, u: null } : undefined, game, layer, closedOnly, broadcast, reportedOnly);
        const fill = splitStateParties.has(code) ? `url(#${reliefId}-split-${code})` : nationalArtwork ? rawFill === UNREPORTED || rawFill === NONE ? ARTWORK_UNREPORTED : call && c?.cands[call.cand].party === 'D' ? '#1490dc' : call && c?.cands[call.cand].party === 'R' ? '#cc1c2c' : rawFill : rawFill;
        const tooClose = fill === TOO_CLOSE_COLOR;
        const anchor = stateAnchors.get(code)!;
        const callout = showLabels && !focusBox && CALLOUTS[code];
        const label: [number, number] = callout ? calloutPosition(code) : anchor;
        return <g key={code} data-state={code} data-district-split={splitStateParties.has(code) ? 'true' : undefined} data-desk-status={tooClose ? 'too-close' : undefined} role="button" tabIndex={c ? 0 : -1} aria-disabled={!c} aria-pressed={chosen}
          aria-label={`${c?.stateName ?? code}${tooClose ? '. Too close to call' : ''}${c ? '. Enter to select. Arrow up to zoom.' : ': no contest'}`} style={{ ...NO_OUTLINE, cursor: c ? 'pointer' : 'default' }}
          onClick={(ev) => { if (c) { select(c.id); showTip(code, false, ev); } }} onDoubleClick={(ev) => { ev.preventDefault(); if (c) { select(c.id); void zoomTo(code); } }}
          onKeyDown={(ev) => stateKey(ev, code)} onFocus={() => { setFocus(code); if (c) showTip(code, false); }} onBlur={() => setFocus(null)}
          onMouseMove={(ev) => { if (c && !tipStore.isPinned()) showTip(code, false, ev); }} onMouseLeave={() => tipStore.clearIfUnpinned()}>
          <path d={shape.d} fill={nationalCounties ? 'none' : fill} stroke={nationalCounties ? '#5d636c' : '#fff'} strokeWidth={px * (nationalCounties ? .85 : broadcast ? 3 : 1.3)} strokeLinejoin="round" style={NO_OUTLINE} pointerEvents={nationalCounties ? 'none' : undefined}/>
          {callout && <><line x1={anchor[0]} y1={anchor[1]} x2={label[0] - calloutWidth / 2} y2={label[1]} stroke="#c8d4de" strokeWidth={px} pointerEvents="none" /><rect x={label[0] - calloutWidth / 2} y={label[1] - calloutHeight / 2} width={calloutWidth} height={calloutHeight} rx={px} fill={fill} stroke="#fff" strokeWidth={px} /></>}
          {showLabels && <text className="map-state-label" x={label[0]} y={label[1]} textAnchor="middle" dominantBaseline="central" pointerEvents="none" fill={tooClose ? '#171b20' : c && activeCall(game, c) ? '#efdf17' : '#fff'} stroke={tooClose ? TOO_CLOSE_COLOR : '#192333'} strokeWidth={px * 1.8} paintOrder="stroke" strokeLinejoin="round" style={{ fontFamily: 'ElectionReference, ElectionDesk, Arial, sans-serif', fontWeight: 400, fontSize: stateFont * 1.15, letterSpacing: '0' }}>{code}</text>}
        </g>;
      })}
      {/* Paint selection last so adjacent fills and white borders cannot cover it. */}
      {!region && <g className="map-highlights" fill="none" stroke={HIGHLIGHT} strokeLinejoin="round" pointerEvents="none" aria-hidden="true">
        {Object.entries(geo.states).filter(([code]) => code === selectedState || code === focus).map(([code, shape]) => {
          const label = showLabels && !focusBox && CALLOUTS[code] ? calloutPosition(code) : null;
          const tooClose = mapEntryFill(states.has(code) ? { c: states.get(code)!, u: null } : undefined, game, layer, closedOnly, broadcast, reportedOnly) === TOO_CLOSE_COLOR;
          return <g key={code} data-highlight-state={code} stroke={tooClose ? '#fff' : HIGHLIGHT}>
            <path d={shape.d} strokeWidth={px * 3.5} />
            {label && <rect x={label[0] - calloutWidth / 2} y={label[1] - calloutHeight / 2} width={calloutWidth} height={calloutHeight} rx={px} strokeWidth={px * 2} />}
          </g>;
        })}
      </g>}
      {nationalCounties && <NationalCountyHighlights tipStore={tipStore} focus={focus} counties={geo.counties} px={px} />}
      {region && detail && <>
        {!isolatedState && Object.entries(detail.states).filter(([code, s]) => code !== zoomState && s.bbox[2] >= vb[0] && s.bbox[0] <= vb[0] + vb[2] && s.bbox[3] >= vb[1] && s.bbox[1] <= vb[1] + vb[3]).map(([code, s]) => {
          const c = states.get(code);
          return <g key={code} data-state={code} role="button" tabIndex={c ? 0 : -1} aria-disabled={!c} aria-label={`${c?.stateName ?? code}. Enter to select. Arrow up to zoom.`} style={{ ...NO_OUTLINE, cursor: c ? 'pointer' : 'default' }}
            onClick={() => { if (c) select(c.id); }} onDoubleClick={() => { if (c) { select(c.id); void zoomTo(code); } }} onKeyDown={(ev) => stateKey(ev, code)} onFocus={() => setFocus(code)} onBlur={() => setFocus(null)}>
            <path d={s.d} fill={mapEntryFill(c ? { c, u: null } : undefined, game, layer, closedOnly, broadcast, reportedOnly)} fillOpacity={.48} stroke="#aaa" strokeWidth={px * 2} strokeLinejoin="round" style={NO_OUTLINE} />
          </g>;
        })}
        <path className={isolatedState ? 'isolated-state-relief' : undefined} d={region.d} transform={`translate(0 ${px * 7})`} fill={isolatedState ? '#b6b8bb' : '#060708'} stroke={isolatedState ? '#c9cbcd' : '#060708'} strokeWidth={px * (isolatedState ? 3 : 7)} strokeLinejoin="round" pointerEvents="none" />
        <g className="county-detail">{counties.map((county) => {
          const e = index.get(county.id);
          return <path key={county.id} data-f={county.id} d={county.d} fill={isolatedState ? isolatedCountyFill(e, game, layer, closedOnly, broadcast) : mapEntryFill(e, game, layer, closedOnly, broadcast, reportedOnly)} fillRule="evenodd"
            stroke="#fff" strokeWidth={countyStroke} strokeLinejoin="round" style={{ ...NO_OUTLINE, cursor: 'pointer' }}
            role="button" tabIndex={0} aria-label={`${e?.u?.name ?? county.name}. ${e ? e.c.primary ? 'Show reported primary county results.' : 'Show reported county results and election history.' : 'No reporting unit in this scenario.'}`}
            onClick={(ev) => { if (e) select(e.c.id); showTip(county.id, true, ev, true); }}
            onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (e) select(e.c.id); showTip(county.id, true, undefined, true); } }}
            onFocus={() => { setFocus(county.id); showTip(county.id, true); }} onBlur={() => setFocus(null)}
            onMouseMove={(ev) => { if (!tipStore.isPinned()) showTip(county.id, true, ev); }} onMouseLeave={() => tipStore.clearIfUnpinned()} />;
        })}</g>
        <path d={region.d} fill="none" stroke="#fff" strokeWidth={countyStroke} strokeLinejoin="round" pointerEvents="none" />
        <g className="map-highlights" fill="none" stroke={HIGHLIGHT} strokeWidth={px * 3.5} strokeLinejoin="round" pointerEvents="none" aria-hidden="true">
          {focus && focus !== zoomState && detail.states[focus] && <path d={detail.states[focus].d} data-highlight-state={focus} />}
          <ZoomedCountyHighlights tipStore={tipStore} focus={focus} counties={counties} />
        </g>
        {showLabels && <g className="map-cities" pointerEvents="none" aria-hidden="true">{cities.map(city => <g key={city.name}>
          {city.leader && <line x1={city.dotX} y1={city.dotY} x2={city.leader.x} y2={city.leader.y} stroke="#f2f5f8" strokeWidth={px * 1.1} opacity={.85}/>}
          <circle cx={city.dotX} cy={city.dotY} r={px * 3.5} fill="#fff" stroke="#18232d" strokeWidth={px * 1.3}/>
          <text className="map-city-label" x={city.x} y={city.y} textAnchor="start" fill="#fff" stroke="#18232d" strokeWidth={px * 1.8} paintOrder="stroke" strokeLinejoin="round" style={{ fontFamily: 'ElectionReference, ElectionDesk, Arial, sans-serif', fontWeight: 400, fontSize: cityFont, letterSpacing: '0' }}>{city.name}</text>
        </g>)}</g>}
      </>}
    </svg>
    {hideControls ? null : zoomState ? <button type="button" className="btn mapreset" style={controlStyle} onClick={back}>← Whole US</button>
      : <button type="button" className="btn mapzoom" style={{ ...controlStyle, opacity: selectedState ? 1 : .65, cursor: selectedState ? 'pointer' : 'default' }} disabled={!selectedState} onClick={() => { if (selectedState) void zoomTo(selectedState); }}>{selectedState ? `Zoom ${selectedState} counties` : 'Select a state to zoom'}</button>}
    {error && <div role="status" style={{ position: 'absolute', bottom: 12, left: 12, right: 12, padding: 10, color: '#fff', background: '#152131ee', fontSize: 13 }}>{error}</div>}
    <MapTooltipOverlay tipStore={tipStore} game={game} index={index} states={states} detail={detail} zoomState={zoomState} size={size} countyCards={countyCards} />
  </div>;
}
