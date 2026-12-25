import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { railNameSize } from './broadcast-rail';
import { FRAME_H, FRAME_W, fitFrame } from './fit-frame';
import { crawlItems } from './observer-ticker';
import { raceTag } from './observer-rundown-slides';
import { Ctx, type View } from './store';
import type { BroadcastRecap, Shot, TransitionKind } from './broadcaster-types';

/** Building blocks shared by the three control-room layouts. */

export { FRAME_W, FRAME_H };

/** Scales a fixed 1600×900 broadcast frame to fit its box, so every monitor shows exactly what a viewer would. */
export function Fit({ children, className = '', fill = false }: { children: ReactNode; className?: string; fill?: boolean }) {
  const outer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState([0, 0]);
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => setBox([el.clientWidth, el.clientHeight]);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { scale, width, height } = fitFrame(box[0]!, box[1]!, fill);
  return <div className={'bcr-fit ' + className} ref={outer}>
    <div className="bcr-fit-inner" style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}>{children}</div>
  </div>;
}

/** Gives a subtree its own UI context: which race or chamber is "selected" there, and what selecting does.
 *  Monitors use it to show different shots; the race board and sidebar use it to pick shots. */
export function ShotContext({ game, shot, onSelect, children }: { game: Game; shot: Shot | null; onSelect?: (contestId: string) => void; children: ReactNode }) {
  const ctx = useMemo(() => ({
    mp: null, game, selected: shot?.kind === 'race' ? shot.contestId : null, select: (id: string | null) => { if (id) onSelect?.(id); },
    view: (shot?.kind === 'chamber' ? shot.view : 'broadcast') as View, setView: () => {}, openReport: () => {}, openSaves: () => {},
  }), [game, shot, onSelect]);
  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}

export type Line = { id: string; text: string };

/** The ticker, drawn as the observer draws it, with a crawl the producer can write. */
/** The on-air ticker. `pinned` is an optional fixed element beside the crawl (the broadcast rail's balance meter). */
export function Ticker({ game, station, headline, auto, lines, still = false, pinned = null }: { game: Game; station: string; headline: Line | null; auto: boolean; lines: Line[]; still?: boolean; pinned?: ReactNode }) {
  const [autoLines, setAutoLines] = useState<string[]>(() => crawlItems(game, station).map(i => i.text));
  useEffect(() => {
    if (!auto || still) return;
    const refresh = () => setAutoLines(crawlItems(game, station).map(i => i.text));
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => window.clearInterval(timer);
  }, [game, station, auto, still]);
  const text = (auto ? autoLines : lines.map(l => l.text)).join('   ●   ');
  const seconds = Math.max(30, Math.round(text.length / 6));
  const crawlBody = useRef<HTMLDivElement>(null);
  const crawlSpan = useRef<HTMLSpanElement>(null);
  const [loop, setLoop] = useState(false);
  useEffect(() => {
    if (!text) { setLoop(false); return; }
    const body = crawlBody.current, span = crawlSpan.current;
    if (!body || !span) return;
    const measure = () => setLoop(span.getBoundingClientRect().width > body.clientWidth + 1);
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(body);
    return () => observer?.disconnect();
  }, [text]);
  return <footer className="observer-ticker" aria-label="Ticker">
    <div className="observer-ticker-tag"><b>{station}</b><small>DECISION DESK</small></div>
    {pinned}
    <div className="observer-ticker-body">
      {headline && <div className="observer-ticker-headline" key={headline.id}><span style={{ fontSize: railNameSize(headline.text, 1.05, 0) }}>{headline.text}</span></div>}
      {text && <div ref={crawlBody} className="observer-ticker-crawl" aria-hidden="true"><div className={`observer-ticker-track${loop ? '' : ' is-static'}`} style={{ animationDuration: `${seconds}s` }}><span ref={crawlSpan}>{text}</span>{loop && <span>{text}</span>}</div></div>}
    </div>
  </footer>;
}

// ── Transitions ──────────────────────────────────────────────────────────────────────────────────────────────

export const TRANSITIONS: { kind: TransitionKind; label: string; hint: string }[] = [
  { kind: 'cut', label: 'Cut', hint: 'Instant' },
  { kind: 'wipe', label: 'Wipe', hint: 'Station-colour sweep' },
  { kind: 'push', label: 'Push', hint: 'The new shot pushes the old one off' },
  { kind: 'dissolve', label: 'Dissolve', hint: 'Soft fade through black' },
  { kind: 'stinger', label: 'Stinger', hint: 'Station logo burst, for big moments' },
];
export function StationStinger({ phase, station }: { phase: TransitionPhase; station: string }) {
  return <div className={'bcr-stinger is-' + phase} aria-hidden="true"><i /><b>{station}</b></div>;
}

export const COVER_MS: Record<TransitionKind, number> = { cut: 0, wipe: 420, push: 380, dissolve: 360, stinger: 1100 };
export const REVEAL_MS: Record<TransitionKind, number> = { cut: 0, wipe: 420, push: 380, dissolve: 360, stinger: 900 };
export type TransitionPhase = 'idle' | 'cover' | 'reveal';

/** Like the observer's stage wipe, but any transition: cover the picture, swap it while hidden, reveal.
 *  Only one runs at a time; a request made during one is declined so the caller can retry. */
export function useStageTransition() {
  const [state, setState] = useState<{ phase: TransitionPhase; kind: TransitionKind }>({ phase: 'idle', kind: 'wipe' });
  const active = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach(window.clearTimeout); }, []);
  const run = useCallback((kind: TransitionKind, swap: () => void, after?: () => void): boolean => {
    if (active.current) return false;
    if (kind === 'cut' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { swap(); after?.(); return true; }
    active.current = true;
    setState({ phase: 'cover', kind });
    timers.current.push(window.setTimeout(() => {
      swap();
      setState({ phase: 'reveal', kind });
      timers.current.push(window.setTimeout(() => { setState({ phase: 'idle', kind }); active.current = false; after?.(); }, REVEAL_MS[kind]));
    }, COVER_MS[kind]));
    return true;
  }, []);
  const isBusy = useCallback(() => active.current, []);
  return { ...state, run, isBusy };
}

/** The overlays that sit above the picture during a transition (push and dissolve move the picture itself). */
export function TransitionOverlays({ phase, kind, station }: { phase: TransitionPhase; kind: TransitionKind; station: string }) {
  return <>
    <div className={'observer-wipe is-' + (kind === 'wipe' ? phase : 'idle')} aria-hidden="true"><i /></div>
    <StationStinger phase={kind === 'stinger' ? phase : 'idle'} station={station} />
  </>;
}

/** A monitor picture that changes shots the way the program does: with the given transition instead of a jump. */
export function TransitionedPicture({ shot, how, station, children }: { shot: Shot; how: TransitionKind; station: string; children: (shot: Shot) => ReactNode }) {
  const { phase, kind, run } = useStageTransition();
  const [shown, setShown] = useState(shot);
  const next = useRef(shot);
  next.current = shot;
  const changed = JSON.stringify(shot) !== JSON.stringify(shown);
  // A transition already running declines a new one; its phase changes bring us back here to try again.
  useEffect(() => { if (changed) run(how, () => setShown(next.current)); }, [changed, how, phase, run]);
  return <div className={`bcr-stage bcr-monitor-stage tx-${kind} is-${phase}`}>
    <div className="bcr-layer" inert><Fragment key={JSON.stringify(shown)}>{children(shown)}</Fragment></div>
    <TransitionOverlays phase={phase} kind={kind} station={station} />
  </div>;
}

export function Popover({ label, trigger, placement = 'below', lazy = false, buttonRef, onOpen, disabled = false, children }: {
  label: string; trigger: ReactNode; placement?: 'below' | 'above' | 'drawer'; lazy?: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onOpen?: () => void;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(!lazy);
  const close = () => panel.current?.hidePopover();
  return <>
    <button ref={buttonRef} type="button" className="btn bcr-pop-trigger" aria-label={label} popoverTarget={id} disabled={disabled} aria-disabled={disabled || undefined}>{trigger}</button>
    <div ref={panel} id={id} popover="auto" role="region" aria-label={label} className={`bcr-popover is-${placement}`}
      onToggle={e => { if (e.currentTarget.matches(':popover-open')) { if (lazy) setOpened(true); onOpen?.(); } }}>
      {opened && children(close)}
    </div>
  </>;
}

export function TransitionSelect(props: { label: string } & (
  | { value: TransitionKind; onChange: (kind: TransitionKind) => void; defaultLabel?: undefined }
  | { value: TransitionKind | ''; onChange: (kind: TransitionKind | '') => void; defaultLabel: string }
)) {
  return <label className="bcr-inline">{props.label}
    <select value={props.value} onChange={event => {
      const kind = event.target.value as TransitionKind | '';
      if (kind) props.onChange(kind);
      else if (props.defaultLabel !== undefined) props.onChange('');
    }}>
      {props.defaultLabel !== undefined && <option value="">{props.defaultLabel}</option>}
      {TRANSITIONS.map(t => <option key={t.kind} value={t.kind}>{t.label}</option>)}
    </select>
  </label>;
}

// ── Ultrawide ────────────────────────────────────────────────────────────────────────────────────────────────

/** A 21:9 window at least 2400 px wide (a 3440×1440 monitor qualifies with the browser maximised). */
const ULTRAWIDE_QUERY = '(min-aspect-ratio: 21/10) and (min-width: 2400px)';
const ULTRAWIDE_KEY = 'decision-desk:broadcaster:ultrawide';
export type UltrawideSetting = 'auto' | 'on' | 'off';

/** Ultrawide layout: detected from the window shape, with an override that is remembered. */
export function useUltrawide(): { on: boolean; detected: boolean; setting: UltrawideSetting; set: (s: UltrawideSetting) => void } {
  const read = (): UltrawideSetting => { try { const v = localStorage.getItem(ULTRAWIDE_KEY); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; } };
  const [setting, setSetting] = useState<UltrawideSetting>(read);
  const [detected, setDetected] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(ULTRAWIDE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(ULTRAWIDE_QUERY);
    if (!mq) return;
    const update = () => setDetected(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const set = (s: UltrawideSetting) => { setSetting(s); try { localStorage.setItem(ULTRAWIDE_KEY, s); } catch { /* session only */ } };
  return { on: setting === 'on' || (setting === 'auto' && detected), detected, setting, set };
}

// ── Recap ────────────────────────────────────────────────────────────────────────────────────────────────────

export function RecapDialog({ game, report, station, finished, onClose, onNew }: { game: Game; report: BroadcastRecap; station: string; finished: boolean; onClose: () => void; onNew: () => void }) {
  return <AccessibleDialog className="bcr-recap-shade" ariaLabel="Show recap" onClose={onClose}>
    <div className="bcr-recap">
      <small>{station} · ELECTION NIGHT {game.scenario.env.year}</small>
      <h2>{finished ? 'That’s a wrap.' : 'Your show so far'}</h2>
      <div className="bcr-recap-grid">
        <div><b>{report.callsAired}</b><span>calls aired</span></div>
        <div><b>{report.firstOnAir}</b><span>first on any network</span></div>
        <div><b>{report.medianDelayMin == null ? '—' : `${Math.round(report.medianDelayMin)}m`}</b><span>typical desk-to-air time</span></div>
        <div><b>{report.countdownsRun}</b><span>countdowns run</span></div>
        <div><b>{report.bannersWritten}</b><span>banners you wrote</span></div>
        <div><b>{report.savedByWaiting}</b><span>shaky calls that never aired</span></div>
      </div>
      <p className="bcr-recap-line">Graphics {report.callsByMethod.graphic} · banners {report.callsByMethod.banner} · crawl {report.callsByMethod.crawl} · batch cards {report.callsByMethod.batch} · automation {report.callsByMethod.auto}{report.correctionsAired ? ` · corrections ${report.correctionsAired}` : ''}</p>
      {report.topRaces.length > 0 && <><h3>Most-covered races</h3><ol>{report.topRaces.map(r => { const c = game.byId.get(r.contestId); return <li key={r.contestId}>{c ? raceTag(c) : r.contestId}<span>{r.shots}×</span></li>; })}</ol></>}
      <div className="bcr-recap-actions">
        <button type="button" className="btn ghost" onClick={onClose}>{finished ? 'Back to the control room' : 'Keep going'}</button>
        {finished && <button type="button" className="btn primary" onClick={onNew}>New night</button>}
      </div>
    </div>
  </AccessibleDialog>;
}
