import { CallEntrance } from './CallEntrance';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import { Portrait } from './Broadcast';
import type { PresidentialAnnouncement } from './presidential-projection';
import { loadPortraitSource } from './portrait-store';
import { CueMuteButton } from './CueMuteButton';
import { playCue, stopCue } from './audio-cues';
import { fitNameCqw } from './name-fit';

// Studio Command presidential projection: an original announcement card built from
// live game names, portraits, party color and called electoral votes.
/** How long the card stays on air before an automatic desk moves on. */
const PRESIDENTIAL_ADVANCE_MS = 14_500;
const COLORS: Record<string, string> = { D: '#3694db', R: '#e53239', I: '#a77619', L: '#8060b0', G: '#19844d', O: '#566575' };

let sharedAssetsReady: Promise<void> | undefined;
function decodeImage(source: string): Promise<void> {
  const image = new Image();
  image.src = source;
  // A missing optional image must not trap the player in a loading screen.
  return image.decode().catch(() => {});
}
function prepareSharedAssets(): Promise<void> {
  return sharedAssetsReady ??= Promise.allSettled([
    ...[300, 750, 900].map(weight => document.fonts.load(`${weight} 96px PresidentialCondensed`, 'PRESIDENT ELECT UNITED STATES')),
    decodeImage('/broadcast/decision-desk-mark.svg'),
  ]).then(() => {});
}

type PresidentialProjectionProps = {
  /** Play inside the broadcast stage instead of as a full-screen cutscene: no controls, no focus trap. */
  embedded?: boolean;
  network?: string; artworkNetwork?: string; autoAdvance?: boolean; continueLabel?: string;
  game: Game; announcement: PresidentialAnnouncement; remaining?: number; finishOnClose?: boolean; onContinue: () => void;
};

export function PresidentialProjection(props: PresidentialProjectionProps) {
  return <CallEntrance embedded={props.embedded} station={props.artworkNetwork ?? props.network ?? props.game.scenario.network}><PresidentialProjectionDialog {...props} /></CallEntrance>;
}

function PresidentialProjectionDialog({ game, announcement, remaining = 1, finishOnClose = false, onContinue, network = game.scenario.network, artworkNetwork, autoAdvance = false, continueLabel, embedded = false }: PresidentialProjectionProps) {
  const { candidate, electoralVotes, decisiveContestId } = announcement;
  const [replay, setReplay] = useState(0);
  const [preparedCandidate, setPreparedCandidate] = useState<string | null>(null);
  const art = useRef<HTMLElement>(null);
  const ready = preparedCandidate === announcement.candidateKey;
  const dialog = useRef<HTMLDivElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const first = candidate.name.toLocaleLowerCase().endsWith(candidate.last.toLocaleLowerCase())
    ? candidate.name.slice(0, -candidate.last.length).trim() : candidate.name;
  const decisiveRace = game.byId.get(decisiveContestId);
  const decisiveName = decisiveRace
    ? decisiveRace.kind === 'PRES_CD'
      ? `${decisiveRace.stateName} ${Number(decisiveRace.label.split('-').at(-1)) || 'at-large'}`
      : decisiveRace.stateName
    : 'United States';
  const lastCall = game.contests.every(c => game.calls.has(c.id));
  const style = {
    '--pres-party': COLORS[candidate.party] ?? COLORS.O,
    '--pres-last-size': `${fitNameCqw(candidate.last, 11.5, 52)}cqw`,
    '--pres-first-size': `${fitNameCqw(first, 3.2, 52)}cqw`,
  } as CSSProperties;

  useEffect(() => {
    let cancelled = false;
    let firstFrame = 0, secondFrame = 0;
    const portrait = loadPortraitSource(candidate).then(source => source ? decodeImage(source) : undefined);
    Promise.allSettled([prepareSharedAssets(), portrait]).then(() => {
      if (cancelled) return;
      // Let the decoded images and loaded font settle into the initial composition before
      // releasing its paused CSS timeline. First playback and replay use the same assets.
      firstFrame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (!cancelled) setPreparedCandidate(announcement.candidateKey);
        });
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(firstFrame); cancelAnimationFrame(secondFrame); };
  }, [announcement.candidateKey, candidate.name, candidate.party]);


  useEffect(() => {
    if (!autoAdvance || !ready) return;
    const timer = window.setTimeout(onContinue, PRESIDENTIAL_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [autoAdvance, ready, onContinue, replay]);

  useEffect(() => {
    if (embedded || !ready) return;
    playCue('president-270');
    return () => stopCue(1200);
  }, [ready, replay]);

  const replayAnimation = () => {
    if (!ready) return;
    setReplay(n => n + 1);
    const start = document.timeline.currentTime;
    for (const animation of art.current?.getAnimations({ subtree: true }) ?? []) {
      animation.pause();
      animation.currentTime = 0;
      animation.play();
      // A common document-timeline start keeps every layer and its CSS delay synchronized.
      if (start !== null) animation.startTime = start;
    }
  };

  useEffect(() => {
    if (embedded) return;
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(dialog.current?.parentElement?.children ?? []).filter(el => el !== dialog.current) as HTMLElement[];
    const previousInert = siblings.map(el => el.inert);
    siblings.forEach(el => { el.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    continueButton.current?.focus({ preventScroll: true });
    return () => {
      siblings.forEach((el, i) => { el.inert = previousInert[i]; });
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onContinue(); }
      if (event.key === 'Tab') {
        const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        if (!buttons.length) return;
        event.preventDefault();
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onContinue]);

  return <div className={'call-graphic presidential-projection' + (embedded ? ' is-embedded' : '')} ref={dialog} role="dialog" aria-modal={embedded ? 'false' : 'true'} aria-labelledby="pres-projection-title" aria-describedby="pres-projection-description">
    <h2 className="call-graphic-sr" id="pres-projection-title">{network} projects {candidate.name} president-elect</h2>
    <p className="call-graphic-sr" id="pres-projection-description">{candidate.name} has reached {electoralVotes} called electoral votes, meeting the 270 needed to win. This is {network}’s projection based on that network’s calls.</p>
    <div className="pres-projection-screen">
      <section ref={art} className="pres-projection-art" style={style} data-ready={ready ? 'true' : 'false'} aria-busy={!ready} aria-label="Presidential election projection" data-party={candidate.party}>
        <div className="pres-signal-field" aria-hidden="true" />
        <header className="pres-winner-banner"><span className="pres-check" aria-hidden="true"><svg viewBox="0 0 100 100"><path d="M0 58 15 41 37 65 83 0 100 15 40 100Z" /></svg></span><div className="pres-banner-copy"><span>DECISION DESK · PROJECTION</span><h3>PRESIDENT<br/>ELECT</h3></div></header>
        <div className="pres-winner-name"><span>{first}</span><strong>{candidate.last}</strong><div className="pres-win-stat"><b>{electoralVotes}</b><span>ELECTORAL VOTES<small>{decisiveName} called</small></span></div></div>
        <div className="pres-winner-portrait"><Portrait candidate={candidate} editable={false}/></div>
        <div className="pres-reveal-lines" aria-hidden="true"><i/><i/></div>
        <div className="pres-network-bug"><div><img src="/broadcast/decision-desk-mark.svg" alt=""/><b>{artworkNetwork ?? network}</b></div><span>PROJECTION</span></div>
        <div className="pres-intro" aria-hidden="true">
          <div className="pres-intro-scene">
            <div className="pres-intro-title"><span>DECISION DESK</span><div><b>PRESIDENT</b></div><strong>OF THE UNITED STATES</strong></div>
            <div className="pres-intro-blue"/><div className="pres-intro-red"/><div className="pres-intro-bottom"/>
          </div>
          <div className="pres-intro-elect"><b>ELECT</b><i/></div>
          <div className="pres-intro-check"><svg viewBox="0 0 100 100"><path d="M9 50 38 79 90 8" fill="none" stroke="currentColor" strokeWidth="22" strokeLinejoin="miter" pathLength="1"/></svg></div>
          <div className="pres-intro-sweep"><i/><i/><i/></div>
        </div>
      </section>
    </div>
    <footer className="call-graphic-controls pres-projection-controls"><div><b>{network} · PRESIDENTIAL PROJECTION</b><span>{candidate.last} · {electoralVotes} electoral votes · {decisiveName} called</span></div><div className="pres-projection-actions"><CueMuteButton/><button className="btn" disabled={!ready} onClick={replayAnimation}>Replay animation</button><button className="btn primary" ref={continueButton} onClick={onContinue}>{continueLabel ?? (remaining > 1 ? `Next projection (${remaining - 1}) →` : lastCall && finishOnClose ? 'See final results →' : 'Return to game →')}</button></div></footer>
  </div>;
}
