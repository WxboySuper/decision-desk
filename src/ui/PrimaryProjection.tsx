import { CallEntrance } from './CallEntrance';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import type { Candidate } from '../sim/types';
import { Portrait } from './Broadcast';
import { loadPortraitSource } from './portrait-store';
import { PrimaryBroadcast, PrimaryDelegates } from './PrimaryBroadcast';
import { StateCallProjection } from './StateCallProjection';
import { Ctx, useUi } from './store';
import { PRIMARY_NOMINATION_RESULTS_MS, PRIMARY_STATE_ADVANCE_MS, PRIMARY_STATE_RESULTS_MS, replayProjection } from './primary-projection';
import { primaryStandingsCached } from './primary-standings';
import { projectionBeatStyle } from './projection-beats';
import { CueMuteButton } from './CueMuteButton';
import { playCue, raceCue, stopCue } from './audio-cues';
import { fitNameCqw } from './name-fit';
import { contestParty, partyLabel } from './primary-party';

type PrimaryCall = { id: string; index: number; network: string };
type StateProps = { game: Game; call: PrimaryCall; next: () => void; auto?: boolean; embedded?: boolean };

/** Primary call correction, using the primary state result art and explicit correction copy. */
export function PrimaryRetractionGraphic({ game, call, next }: StateProps) {
  const contest = game.byId.get(call.id)!;
  const candidate = contest.cands[call.index];
  const ctx = useUi();
  const side = contestParty(contest) ?? (candidate.party === 'D' || candidate.party === 'R' ? candidate.party : undefined);
  const sideWord = partyLabel(side);
  const scoped = useMemo(() => ({ ...ctx, selected: call.id, select: () => {}, setView: () => {} }), [ctx, call.id]);
  return <div className="call-graphic primary-retraction" role="dialog" aria-modal="true" aria-label={`Correction: ${call.network} retracts its projection for the ${contest.stateName} ${sideWord ? `${sideWord} ` : ''}primary`}>
    <div className="primary-retraction-banner">CORRECTION · PROJECTION RETRACTED</div>
    <Ctx.Provider value={scoped}><PrimaryBroadcast game={game} contest={contest} projection={{ index: call.index, network: call.network }} zoom/></Ctx.Provider>
    <p>{call.network} retracts its projection of {candidate.name} to win the {contest.stateName} {sideWord ? `${sideWord} ` : ''}primary. The count continues.</p>
    <button type="button" className="btn primary" onClick={next}>Return to desk →</button>
  </div>;
}

function useProjectionDialog(close: () => void, embedded = false) {
  const dialog = useRef<HTMLDivElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (embedded) return; // the watch-only desk keeps its header and controls usable
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(dialog.current?.parentElement?.children ?? []).filter(el => el !== dialog.current) as HTMLElement[];
    const inert = siblings.map(el => el.inert);
    siblings.forEach(el => { el.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    continueButton.current?.focus({ preventScroll: true });
    return () => {
      siblings.forEach((el, index) => { el.inert = inert[index]; });
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); }
      if (event.key !== 'Tab') return;
      const buttons = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),summary,a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') ?? []).filter(element => !element.closest('[inert],[aria-hidden="true"]') && element.getClientRects().length > 0);
      if (!buttons.length) return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLElement);
      buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);
  return { dialog, continueButton };
}

/** Uses the same stationary, prepared animation as general-election state calls. */
export function PrimaryStateProjection(props: StateProps) {
  return <CallEntrance key={`${props.call.id}:${props.call.index}:${props.call.network}`} embedded={props.embedded} station={props.call.network}><PrimaryStateProjectionDialog {...props} /></CallEntrance>;
}
function PrimaryStateProjectionDialog({ game, call, next, auto = false, embedded = false }: StateProps) {
  const parent = useUi();
  const contest = game.byId.get(call.id)!;
  const candidate = contest.cands[call.index];
  const side = contestParty(contest) ?? (candidate.party === 'D' || candidate.party === 'R' ? candidate.party : undefined);
  const sideWord = partyLabel(side);
  const ctx = useMemo(() => ({ ...parent, selected: call.id, select: () => {}, setView: () => {} }), [parent, call.id]);
  const { dialog, continueButton } = useProjectionDialog(next, embedded);
  const titleId = useId();
  const art = useRef<HTMLElement>(null);
  const reel = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [landed, setLanded] = useState(false);
  const [replay, setReplay] = useState(0);
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setLanded(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : PRIMARY_STATE_RESULTS_MS);
    const advance = auto ? window.setTimeout(next, PRIMARY_STATE_ADVANCE_MS) : undefined;
    return () => { window.clearTimeout(timer); if (advance !== undefined) window.clearTimeout(advance); };
  }, [ready, replay, next, auto]);
  useEffect(() => {
    if (embedded || !ready) return;
    playCue(raceCue(contest));
    return () => stopCue(1200);
  }, [ready, replay]);
  const replayAnimation = () => { if (ready) { replayProjection(reel.current); setLanded(false); setReplay(value => value + 1); } };
  return <div className={`call-graphic state-call-dialog primary-state-projection${embedded ? ' is-embedded' : ''}`} ref={dialog} role="dialog" aria-modal={!embedded} aria-labelledby={titleId}>
    <h2 className="call-graphic-sr" id={titleId}>{call.network} projects {candidate.name} to win the {contest.stateName} {sideWord ? `${sideWord} ` : ''}primary</h2>
    <div className="call-graphic-screen" style={projectionBeatStyle()}>
      <div className="primary-state-results" aria-hidden={!landed} inert={!landed}><Ctx.Provider value={ctx}><PrimaryBroadcast game={game} contest={contest} projection={{ index: call.index, network: call.network }} zoom/></Ctx.Provider></div>
      <div ref={reel} className="state-call-animation-layer" data-ready={ready ? 'true' : 'false'} data-landed={landed ? 'true' : 'false'} aria-hidden={landed}><StateCallProjection contest={contest} candidate={candidate} network={call.network} year={game.scenario.env.year} onReady={onReady} artRef={art}/></div>
    </div>
    <footer className="call-graphic-controls state-call-controls"><div><b>✓ {sideWord ? `${sideWord.toUpperCase()} ` : ''}PRIMARY PROJECTION</b><span>{contest.stateName} · {candidate.name}</span></div><div className="state-call-actions"><CueMuteButton/>
      {!landed && <button className="btn" onClick={() => setLanded(true)}>Show results</button>}
      <button className="btn" disabled={!ready} onClick={replayAnimation}>Replay animation</button><button className="btn primary" ref={continueButton} onClick={next}>{auto ? 'Next projection →' : 'Return to desk →'}</button>
    </div></footer>
  </div>;
}

let nominationAssets: Promise<unknown> | undefined;
function decode(source: string) { const image = new Image(); image.src = source; return image.decode().catch(() => {}); }
function prepareNominationAssets() {
  return nominationAssets ??= Promise.allSettled([
    ...[300, 750, 900].map(weight => document.fonts.load(`${weight} 96px PresidentialCondensed`, 'PRESIDENTIAL NOMINATION NOMINEE')),
    decode('/broadcast/decision-desk-mark.svg'),
  ]);
}

/** Broadcast art shares the accepted presidential timeline, with a primary-specific claim and delegate total. */
export function PrimaryNominationArt({ candidate, allocated, needed, network, ready, artRef }: {
  candidate: Candidate; allocated: number; needed: number; network: string; ready: boolean; artRef: React.RefObject<HTMLElement | null>;
}) {
  const first = candidate.name.toLocaleLowerCase().endsWith(candidate.last.toLocaleLowerCase()) ? candidate.name.slice(0, -candidate.last.length).trim() : candidate.name;
  const party = candidate.party === 'R' ? 'REPUBLICAN' : 'DEMOCRATIC';
  const style = { '--pres-party': candidate.color ?? '#3694db', '--pres-last-size': `${fitNameCqw(candidate.last, 11.5, 50)}cqw`, '--pres-first-size': `${fitNameCqw(first, 3.2, 50)}cqw` } as CSSProperties;
  return <section className="pres-projection-art primary-nomination-art" ref={artRef} style={style} data-ready={ready ? 'true' : 'false'} aria-busy={!ready} aria-label={`${candidate.name} has clinched the ${party.toLowerCase()} nomination with ${allocated} delegates`} data-party={candidate.party}>
    <div className="pres-signal-field" aria-hidden="true"/>
    <header className="pres-winner-banner"><span className="pres-check" aria-hidden="true"><svg viewBox="0 0 100 100"><path d="M0 58 15 41 37 65 83 0 100 15 40 100Z"/></svg></span><div className="pres-banner-copy"><span>DECISION DESK · NOMINATION</span><h3>{party}<br/>NOMINEE</h3></div></header>
    <div className="pres-winner-name"><span>{first}</span><strong>{candidate.last}</strong></div>
    <div className="pres-winner-portrait"><Portrait candidate={candidate} editable={false}/></div>
    <div className="primary-nomination-award"><strong>{allocated.toLocaleString()}</strong><span>DELEGATES<br/><small>{needed.toLocaleString()} NEEDED TO WIN</small></span></div>
    <div className="pres-reveal-lines" aria-hidden="true"><i/><i/></div>
    <div className="pres-network-bug"><div><img src="/broadcast/decision-desk-mark.svg" alt=""/><b>{network}</b></div><span>NOMINATION PROJECTION</span></div>
    <div className="pres-intro" aria-hidden="true"><div className="pres-intro-scene"><div className="pres-intro-title"><span>DECISION DESK</span><div><b>PRESIDENTIAL</b></div><strong>NOMINATION</strong><p>{party} PRIMARY</p></div><div className="pres-intro-blue"/><div className="pres-intro-red"/><div className="pres-intro-bottom"/></div><div className="pres-intro-elect"><b>NOMINEE</b><i/></div><div className="pres-intro-check"><svg viewBox="0 0 100 100"><path d="M9 50 38 79 90 8" fill="none" stroke="currentColor" strokeWidth="22" strokeLinejoin="miter" pathLength="1"/></svg></div><div className="pres-intro-sweep"><i/><i/><i/></div></div>
  </section>;
}

type PrimaryNominationProjectionProps = { game: Game; index: number; onClose: () => void; party?: 'D' | 'R'; embedded?: boolean };

export function PrimaryNominationProjection(props: PrimaryNominationProjectionProps) {
  return <CallEntrance embedded={props.embedded} station={props.game.scenario.network}><PrimaryNominationProjectionDialog {...props} /></CallEntrance>;
}

function PrimaryNominationProjectionDialog({ game, index, onClose, party, embedded = false }: PrimaryNominationProjectionProps) {
  const totals = primaryStandingsCached(game, party);
  const row = totals.rows.find(candidate => candidate.index === index);
  const qualified = !!row && row.allocated >= totals.needed;
  const { dialog, continueButton } = useProjectionDialog(onClose, embedded);
  const titleId = useId();
  const art = useRef<HTMLElement>(null);
  const reel = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [landed, setLanded] = useState(!qualified);
  const [replay, setReplay] = useState(0);
  useEffect(() => {
    if (!qualified || !row) return;
    let cancelled = false, frame = 0, second = 0;
    const portrait = loadPortraitSource(row.candidate).then(source => source ? decode(source) : undefined);
    Promise.allSettled([prepareNominationAssets(), portrait]).then(() => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => { second = requestAnimationFrame(() => { if (!cancelled) setReady(true); }); });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); cancelAnimationFrame(second); };
  }, [qualified, row?.candidate.id, row?.candidate.name]);
  useEffect(() => {
    if (!ready || !qualified) return;
    const timer = window.setTimeout(() => setLanded(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : PRIMARY_NOMINATION_RESULTS_MS);
    return () => window.clearTimeout(timer);
  }, [ready, qualified, replay]);
  useEffect(() => {
    if (embedded || !ready || !qualified) return;
    playCue('president-270');
    return () => stopCue(1200);
  }, [ready, qualified, replay]);
  // Nobody presses Continue on the watch-only desk: hold the delegate board, then move on.
  useEffect(() => {
    if (!embedded || !landed) return;
    const timer = window.setTimeout(onClose, PRIMARY_STATE_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [embedded, landed, onClose]);
  const replayAnimation = () => { if (ready) { replayProjection(reel.current); setLanded(false); setReplay(value => value + 1); } };
  return <div className={`call-graphic presidential-projection primary-nomination-projection${embedded ? ' is-embedded' : ''}`} ref={dialog} role="dialog" aria-modal={!embedded} aria-labelledby={titleId}>
    <h2 className="call-graphic-sr" id={titleId}>{qualified ? `${row!.candidate.name} clinches the nomination` : 'Delegate standings'}</h2>
    <div className="call-graphic-screen primary-nomination-screen">
      <div className="primary-delegate-projection-results primary-workspace" aria-hidden={!landed} inert={!landed}><PrimaryDelegates game={game} party={party}/></div>
      {qualified && <div className="primary-nomination-animation-layer" ref={reel} data-ready={ready ? 'true' : 'false'} data-landed={landed ? 'true' : 'false'} aria-hidden={landed}><PrimaryNominationArt candidate={row!.candidate} allocated={row!.allocated} needed={totals.needed} network={game.scenario.network} ready={ready} artRef={art}/></div>}
    </div>
    <footer className="call-graphic-controls pres-projection-controls"><div><b>{landed ? 'DELEGATE STANDINGS' : 'NOMINATION PROJECTION'}</b><span>{qualified ? `${row!.candidate.name} · ${row!.allocated.toLocaleString()} allocated delegates` : `${totals.needed.toLocaleString()} delegates needed`}</span></div><div className="pres-projection-actions"><CueMuteButton/>
      {!landed && <button className="btn" onClick={() => setLanded(true)}>Show delegates</button>}
      {qualified && <button className="btn" disabled={!ready} onClick={replayAnimation}>Replay animation</button>}<button className="btn primary" ref={continueButton} onClick={onClose}>Continue season →</button>
    </div></footer>
  </div>;
}
