import { Fit, StationStinger } from './BroadcasterParts';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Game, SLOW_SPEEDS, SPEEDS } from '../sim/engine';
import { speedLabel } from './format';
import type { TickerItem } from './observer-broadcast-types';
import { ObserverChyron, type ChyronBanner } from './ObserverChyron';
import { ObserverCredits } from './ObserverCredits';
import type { PartyControls } from './observer-party';
import type { WipePhase } from './observer-stage';
import { ObserverTicker } from './ObserverTicker';
import { ThemeToggle } from './ThemeToggle';
import { readableInk } from './station-color';
import { modeShortcuts, ShortcutHelp } from './ShortcutHelp';

export interface ObserverShellProps {
  /** False where Ctrl/Cmd+S is not handled. */
  quickSave?: boolean;
  /** False on browsing views (Explore, Delegates), which are pages rather than the broadcast picture. */
  onAir?: boolean;
  game: Game;
  onNew: () => void;
  party?: PartyControls;
  className?: string;
  brandSubtitle: string;
  clock: { time: string; day: string };
  finished: boolean;
  finishedLabel: string;
  busy: boolean;
  wipePhase: WipePhase;
  stinger?: boolean;
  musicMuted: boolean;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
  banners: ChyronBanner[];
  recent: TickerItem[];
  headerControls?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  stageAfterWipe?: ReactNode;
  rundown: ReactNode;
  finale?: ReactNode;
  dialogs?: ReactNode;
}

/** Where the broadcast output starts: under the app header. Animations and transitions fill from here down. */
export function useOutputTop(app: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const root = app.current;
    const header = root?.querySelector<HTMLElement>(':scope > header');
    if (!root || !header || typeof ResizeObserver === 'undefined') return;
    const measure = () => root.style.setProperty('--obs-top', `${header.getBoundingClientRect().bottom}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [app]);
}

/** Shared broadcast chrome for general and primary observer desks: station theme, header bar, stage wipe, chyron, and ticker. */
export function ObserverShell({ quickSave = true, onAir = true,
  game,
  onNew,
  party,
  className,
  brandSubtitle,
  clock,
  finished,
  finishedLabel,
  busy,
  wipePhase, stinger,
  musicMuted,
  sfxMuted,
  onToggleMusic,
  onToggleSfx,
  banners,
  recent,
  headerControls,
  headerActions,
  children,
  stageAfterWipe,
  rundown,
  finale,
  dialogs,
}: ObserverShellProps) {
  const station = game.scenario.observer!.station;
  const appRef = useRef<HTMLDivElement>(null);
  useOutputTop(appRef);
  const playing = party ? party.playing : game.playing;
  const speedIdx = party ? party.speedIdx : game.speedIdx;
  const togglePlaying = () => (party ? party.setPlaying(!party.playing) : game.setPlaying(!game.playing));
  const setSpeed = (idx: number) => (party ? party.setSpeed(idx) : game.setSpeed(idx));
  const fullscreen = async () => { try { await appRef.current?.requestFullscreen(); } catch { /* the layout works without it */ } };
  const style = { '--station': station.color, '--station-accent': station.accent ?? station.color, '--station-ink': readableInk(station.color) } as CSSProperties;

  // On air the picture is a fixed 16:9 canvas, letterboxed like the producer's. Browsing views fill the window.
  const picture = <>
      <main className="main broadcast-main observer-main">
        {children}
        <div className={'observer-wipe is-' + (stinger ? 'idle' : wipePhase)} aria-hidden="true"><i /></div>
        {stageAfterWipe}
      </main>
      {!busy && <ObserverChyron banners={banners} />}
      {rundown}
      <ObserverTicker game={game} station={station.name} recent={recent} />
      {stinger && <StationStinger phase={wipePhase} station={station.name} />}
  </>;

  return (
    <div className={'app studio-app observer-app' + (className ? ' ' + className : '')} ref={appRef} style={style}>
      <header className="top desk-top observer-bar">
        <div className="brand" aria-label={`${station.name}, election ${game.scenario.env.year}`}>
          <span className="observer-bug-mark" aria-hidden="true" />
          <div><b>{station.name}</b><small>{brandSubtitle}</small></div>
        </div>
        <div className="desk-timeline">
          <div className="clock"><b>{clock.time}</b><small>{finished ? finishedLabel : `${clock.day} · ET`}</small></div>
          <div className="controls observer-controls">
            <button
              type="button"
              className={'btn primary play' + (playing ? ' on' : '')}
              onClick={togglePlaying}
              disabled={finished || (!party && busy)}
              title={party && !party.isHost ? 'Vote to pause or resume for the room (Space)' : 'Play or pause (Space)'}
            >
              {party && !party.isHost ? (playing ? 'Ⅱ Vote to pause' : '▶ Vote to resume') : playing ? 'Ⅱ Pause' : '▶ Play'}
            </button>
            {party?.votes && <span className="observer-votes" role="status">{party.votes.count}/{party.votes.needed} voted to {party.votes.playing ? 'resume' : 'pause'}</span>}
            {party && <span className="observer-viewers" title="Viewers watching">👥 {party.viewers}</span>}
            <select
              aria-label="Playback speed"
              className="desk-speed"
              value={speedIdx}
              disabled={!!party && !party.isHost}
              title={party && !party.isHost ? 'Only the host sets the speed' : undefined}
              onChange={e => setSpeed(Number(e.target.value))}
            >
              {Array.from({ length: SLOW_SPEEDS.length + SPEEDS.length }, (_, k) => k - SLOW_SPEEDS.length).map(i => (
                <option key={i} value={i}>{speedLabel(i)} speed</option>
              ))}
            </select>
            {headerControls}
            <button type="button" className="btn ghost" aria-pressed={!musicMuted} onClick={onToggleMusic} aria-label={musicMuted ? 'Turn music on' : 'Mute music'} title={musicMuted ? 'Music off' : 'Music on'}>{musicMuted ? '♪̸' : '♪'}</button>
            <button type="button" className="btn ghost" aria-pressed={!sfxMuted} onClick={onToggleSfx} aria-label={sfxMuted ? 'Turn sound effects on' : 'Mute sound effects'} title={sfxMuted ? 'Sound effects off' : 'Sound effects on (calls, projections, poll closings)'}>{sfxMuted ? '🔕' : '🔔'}</button>
            {headerActions}
            <button type="button" className="btn ghost" onClick={fullscreen} aria-label="Full screen">⛶</button>
            <button type="button" className="btn ghost" onClick={() => { if (confirm('Leave this broadcast?')) onNew(); }}>Leave</button>
            <ShortcutHelp rows={modeShortcuts('viewer', !quickSave)} />
            <ObserverCredits />
            <ThemeToggle />
          </div>
        </div>
      </header>
      {!onAir ? picture : <Fit className="observer-screen">
        <div className="observer-app bcr-frame observer-canvas" style={style}>{picture}</div>
      </Fit>}
      {finale}
      {dialogs}
    </div>
  );
}
