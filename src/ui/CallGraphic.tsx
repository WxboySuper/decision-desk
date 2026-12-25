import { CallEntrance } from './CallEntrance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { Broadcast, type BroadcastCall } from './Broadcast';
import { Ctx, useUi } from './store';
import { CallPresentationQueue, presidentialNominee } from './presidential-projection';
import { StateCallProjection } from './StateCallProjection';
import { HouseCallProjection } from './HouseCallProjection';
import { callGraphicTiming, isPresidentialStateProjection } from './call-graphic-timing';
import { PROJECTION_BEATS, projectionBeatStyle } from './projection-beats';
import { CueMuteButton } from './CueMuteButton';
import { playCue, raceCue, stopCue } from './audio-cues';
import { captureStateCallResults, type StateCallResults } from './state-call-results';

/** Explicit successful-call events avoid replaying saves, verdict updates or retractions. */
export function useCallGraphics(game: Game, pauseClock = true) {
  const presentations = useMemo(() => new CallPresentationQueue(game), [game]);
  const [, refresh] = useState(0);
  const pending = useRef(false);
  const resume = useRef(false);
  const sync = useCallback(() => {
    pending.current = presentations.entries.length > 0;
    refresh(version => version + 1);
    if (!pending.current && resume.current) {
      resume.current = false;
      game.setPlaying(true);
    }
  }, [game, presentations]);
  const presentMany = useCallback((contestIds: readonly string[]) => {
    const wasPending = presentations.entries.length > 0;
    if (!presentations.present(contestIds)) return;
    pending.current = true;
    if (!wasPending && pauseClock) {
      resume.current = game.playing;
      if (game.playing) game.setPlaying(false);
    }
    sync();
  }, [game, pauseClock, presentations, sync]);
  const present = useCallback((contestId: string) => presentMany([contestId]), [presentMany]);
  const dismiss = useCallback(() => { presentations.dismiss(); sync(); }, [presentations, sync]);
  useEffect(() => game.subscribe(() => { if (presentations.prune()) sync(); }), [game, presentations, sync]);
  const current = presentations.entries[0];
  return {
    current: current?.contestId ?? null,
    results: current?.kind === 'race' ? current.results : undefined,
    presidential: current?.kind === 'president' ? current.announcement : null,
    nextPresidential: presentations.entries[1]?.kind === 'president',
    count: presentations.entries.length, pending, present, presentMany, dismiss,
  };
}

/** A presentation layer; the player's selected race and workspace stay intact underneath. */
type CallGraphicProps = {
  results?: StateCallResults;
  displayCall?: BroadcastCall; autoAdvance?: boolean; continueLabel?: string;
  game: Game; contestId: string; remaining?: number; nextPresidential?: boolean; finishOnClose?: boolean; onContinue: () => void;
  /** Play inside the broadcast stage instead of as a full-screen cutscene: no controls, no focus trap. */
  embedded?: boolean;
};
export function CallGraphic(props: CallGraphicProps) {
  // Consecutive calls share the same modal slot; each race needs its own prepared timeline.
  return <CallEntrance key={`${props.contestId}:${props.displayCall?.candidateIndex ?? ''}:${props.displayCall?.network ?? ''}`} embedded={props.embedded} station={props.displayCall?.artworkNetwork ?? props.displayCall?.network ?? props.game.scenario.network}><CallGraphicDialog {...props} /></CallEntrance>;
}
function CallGraphicDialog({ game, contestId, results, remaining = 1, nextPresidential = false, finishOnClose = false, onContinue, displayCall, autoAdvance = false, continueLabel, embedded = false }: CallGraphicProps) {
  const parent = useUi();
  const ctx = useMemo(() => ({ ...parent, selected: contestId, view: 'broadcast' as const, select: () => {}, setView: () => {} }), [parent, contestId]);
  const button = useRef<HTMLButtonElement>(null);
  const replayButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLElement>(null);
  const reel = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [landed, setLanded] = useState(false);
  const [replay, setReplay] = useState(0);
  const onReady = useCallback(() => setReady(true), []);
  const contest = game.byId.get(contestId)!;
  // Replaying an animation must retain its original returns even if the live game advances.
  const [callResults] = useState(() => results ?? captureStateCallResults(contest));
  const call = displayCall ? { cand: displayCall.candidateIndex, verdict: displayCall.incorrect ? 'miscall' : 'pending' } : game.calls.get(contestId)!;
  const network = displayCall?.network ?? game.scenario.network;
  const candidate = presidentialNominee(game, contest, contest.cands[call.cand]);
  const correction = call.verdict === 'miscall';
  const animated = !correction;
  const presidentialState = isPresidentialStateProjection(contest);
  const timing = callGraphicTiming(contest);
  const projectionProps = { contest, candidate, candidateIndex: call.cand, results: callResults, network: displayCall?.artworkNetwork ?? network, year: game.scenario.env.year, onReady };
  const candidates = presidentialState ? contest.cands.map(person => presidentialNominee(game, contest, person)) : contest.cands;
  const lastCall = game.contests.every(c => game.calls.has(c.id));

  const replayAnimation = () => {
    if (!ready) return;
    const start = document.timeline.currentTime;
    for (const animation of reel.current?.getAnimations({ subtree: true }) ?? []) {
      animation.pause(); animation.currentTime = 0; animation.play();
      if (start !== null) animation.startTime = start;
    }
    setLanded(false);
    setReplay(value => value + 1);
  };

  // The beats run from the moment the projection goes on air, the same moment the sound cue starts. Readiness only
  // gates the buttons, so a slow asset load cannot move the picture off the sound. It counts as landed once the
  // hand-off fade has finished.
  useEffect(() => {
    const timer = window.setTimeout(() => setLanded(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : timing.resultsMs + PROJECTION_BEATS.resultsFadeMs);
    return () => window.clearTimeout(timer);
  }, [replay, timing.resultsMs]);

  // The broadcast and watch-only desks play their own cue when the graphic goes on air.
  useEffect(() => {
    if (embedded || !animated) return;
    playCue(raceCue(contest));
    return () => stopCue(1200);
  }, [replay]);
  useEffect(() => {
    if (embedded) return;
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(dialog.current?.parentElement?.children ?? []).filter(el => el !== dialog.current) as HTMLElement[];
    const priorInert = siblings.map(el => el.inert);
    siblings.forEach(el => { el.inert = true; });
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus({ preventScroll: true });
    return () => {
      siblings.forEach((el, i) => { el.inert = priorInert[i]; });
      document.body.style.overflow = priorOverflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (embedded) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onContinue(); }
      else if (event.key === 'Tab') {
        const buttons = Array.from(dialog.current?.querySelectorAll<HTMLElement>('.mr-candidates[tabindex="0"], .call-graphic-controls button:not(:disabled)') ?? []).filter(element => !element.closest('[inert],[aria-hidden="true"]'));
        if (!buttons.length) return;
        event.preventDefault();
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onContinue, ready, animated]);
  useEffect(() => {
    if (!(nextPresidential || autoAdvance)) return;
    // The projection settles, then ends. The queue stays occupied until then, so a queued projection runs in full.
    const timer = window.setTimeout(onContinue, timing.autoAdvanceMs);
    return () => window.clearTimeout(timer);
  }, [contestId, nextPresidential, autoAdvance, onContinue, replay, timing.autoAdvanceMs]);

  return <div className={'call-graphic state-call-dialog' + (embedded ? ' is-embedded' : '')} ref={dialog} role="dialog" aria-modal={embedded ? 'false' : 'true'} aria-labelledby="call-graphic-title" aria-describedby="call-graphic-description">
    <h2 className="call-graphic-sr" id="call-graphic-title">{correction ? 'Call correction' : `${network} projects ${candidate.name}`}: {contest.title}</h2>
    <p className="call-graphic-sr" id="call-graphic-description">{correction ? (displayCall ? `${network} has withdrawn its earlier projection. Review the current results.` : 'Your earlier call was incorrect. Review the corrected results.') : displayCall ? `${network} made this projection. Each network keeps its own calls and score.` : 'Your call has been recorded. This is your network’s projection. The final count determines your score.'}</p>
    <div className="call-graphic-screen" style={projectionBeatStyle()}>
      <div className="call-graphic-art" aria-hidden={animated && !landed} inert={animated && !landed}><Ctx.Provider value={ctx}><Broadcast key={contestId} game={game} clean projection displayCall={displayCall} /></Ctx.Provider></div>
      {animated && <div ref={reel} className="state-call-animation-layer" data-ready={ready ? 'true' : 'false'} data-landed={landed ? 'true' : 'false'} aria-hidden={landed}>
        {contest.kind === 'HOU' ? <HouseCallProjection {...projectionProps}/> : <StateCallProjection {...projectionProps} candidates={candidates} artRef={art}/>}
      </div>}
    </div>
    <footer className="call-graphic-controls state-call-controls"><div><b>{correction ? 'CALL CORRECTION' : displayCall ? `${network} · PROJECTION` : '✓ CALL RECORDED'}</b><span>{contest.title} · {candidate.name}</span></div><div className="state-call-actions"><CueMuteButton/>{animated && presidentialState && <button className="btn" disabled={!ready || landed} onClick={() => setLanded(true)}>Show results</button>}{animated && <button className="btn" ref={replayButton} disabled={!ready} onClick={replayAnimation}>Replay animation</button>}<button className="btn primary" ref={button} onClick={onContinue}>{continueLabel ?? (nextPresidential ? 'Presidential projection →' : remaining > 1 ? `Next projection (${remaining - 1}) →` : lastCall && finishOnClose ? 'See final results →' : 'Return to game →')}</button></div></footer>
  </div>;
}
