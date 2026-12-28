import { useEffect, useRef, useState } from 'react';
import { Game } from '../sim/engine';
import { generateScenario } from '../sim/generate';
import { GeoMap } from './GeoMap';
import { RaceDetail } from './RaceDetail';
import { CallGraphic, useCallGraphics } from './CallGraphic';
import { Scoreboard } from './Scoreboard';
import { Ctx, useGameVersion, type UiCtx } from './store';
import { clockParts, fmtPct, fmtVotes, leadMargin, leaderIdx, partyColor } from './format';
import { CandRows, pLabel } from './common';
import { DeskMark } from './DeskMark';

// Preserve the creator’s reference guide and scoring contract for integrations.
export { HowToPlay, PRACTICE_SETUP, PracticeCoach, PRACTICE_STEPS, raceWeight, miscallPenalty, retractPenalty, pages } from './LegacyTutorial';

const RACE = 'PRES-OH';
const LESSONS = ['Your job', 'Get results', 'Explore the map', 'Read the evidence', 'Make a call', 'See your score'];

/** A separate, repeatable game: this never reads or writes a player's save. */
export function createTutorialGame(): Game {
  const scenario = generateScenario({
    seed: 'DECISION-DESK-PRACTICE-2028', network: 'Practice Desk',
    modes: { pres: true, sen: false, hou: false }, assist: 'rookie',
    playMode: 'turn', turnMinutes: 10,
  });
  scenario.contests = scenario.contests.filter(c => c.id === RACE);
  scenario.endT = Math.max(...scenario.contests.flatMap(c => c.units.flatMap(u => u.batches.map(b => b.t)))) + 1;
  return new Game(scenario);
}

/** Only observed returns and the public desk model decide when this helper stops. */
export function advanceTutorialEvidence(game: Game): number {
  let turns = 0;
  const c = game.byId.get(RACE)!;
  while (!game.isFinished() && turns < 500 && !(c.pctIn >= .35 && c.model && c.model.p >= .995)) {
    game.endTurn({ skipQuiet: true });
    turns++;
  }
  return turns;
}

export function Tutorial({ onExit, returningToGame = false }: { onExit: () => void; returningToGame?: boolean }) {
  const [game] = useState(createTutorialGame);
  useGameVersion(game);
  const projection = useCallGraphics(game);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [evidenceTurns, setEvidenceTurns] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const c = game.byId.get(RACE)!;
  const call = game.calls.get(RACE);
  const activeCall = call && call.verdict !== 'retracted' ? call : null;
  const settled = activeCall?.verdict === 'confirmed' || activeCall?.verdict === 'miscall';
  const leader = leaderIdx(c);
  const clock = clockParts(game.t, game.scenario.env.year);
  const model = c.model;
  const score = game.score();
  const evidenceReady = c.pctIn >= .35 && !!model && model.p >= .995;
  const nextAllowed = step === 0 || (step === 1 && c.total > 0 && !reportOpen)
    || (step === 2 && selected === RACE && zoomed === 'OH') || step === 3
    || (step === 4 && !!activeCall) || (step === 5 && settled);

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);

  const advance = (skipQuiet = false) => {
    game.endTurn({ skipQuiet });
    setReportOpen(true);
  };
  const next = () => {
    if (!nextAllowed) return;
    if (step === 5) onExit();
    else setStep(step + 1);
  };
  const ctx: UiCtx = {
    game, mp: null, selected, select: setSelected, onCall: projection.present,
    view: step === 5 ? 'scoreboard' : 'president',
    setView: () => {}, openReport: () => setReportOpen(true), openSaves: () => {},
  };
  const taskDone = [false, c.total > 0 && !reportOpen, selected === RACE && zoomed === 'OH',
    evidenceTurns !== null, !!activeCall, settled][step];
  const tasks = [
    'Learn the job, then start your practice night.',
    'Advance the clock until votes arrive. Read and close the turn report.',
    'Select Ohio, then open its county map.',
    'Compare the current lead, votes counted, and the desk model.',
    'Choose a candidate yourself, then confirm your call.',
    'Finish the count and see how your call scored.',
  ];

  return <Ctx.Provider value={ctx}>
    <div className="tutorial kit-theme">
      <header className="tutorial-header">
        <div className="tutorial-brand"><DeskMark className="desk-mark-tutorial" /><div><b>DECISION DESK</b><small>LEARN BY PLAYING</small></div></div>
        <div className="tutorial-clock"><b>{clock.time}</b><small>ET · Practice turn {game.turn}</small></div>
        <span className="tutorial-safe">PRACTICE · NOT SAVED</span>
        <button type="button" className="btn tutorial-exit" onClick={onExit}>{returningToGame ? 'Return to my game' : 'Exit tutorial'} <span aria-hidden="true">×</span></button>
      </header>

      <nav className="tutorial-progress" aria-label="Tutorial progress">
        {LESSONS.map((label, i) => <div key={label} className={i === step ? 'current' : i < step ? 'complete' : ''} aria-label={`Step ${i + 1}: ${label}`} aria-current={i === step ? 'step' : undefined}>
          <span>{i < step ? '✓' : i + 1}</span><b>{label}</b>
        </div>)}
      </nav>

      <main className="tutorial-layout">
        <aside className="tutorial-coach" aria-labelledby="tutorial-title">
          <span className="tutorial-eyebrow">YOUR FIRST ELECTION NIGHT · {step + 1} / 6</span>
          <h1 id="tutorial-title" tabIndex={-1} ref={heading}>{LESSONS[step]}</h1>
          <p className="tutorial-task">{tasks[step]}</p>

          {step === 0 && <>
            <p>You run a news network’s decision desk. Your job is to predict who will win each race as votes arrive.</p>
            <p>A <strong>call</strong> is your public prediction. Correct, timely calls earn points. Wrong calls lose points.</p>
            <div className="tutorial-note"><b>One race. A few minutes.</b><p>We’ll practice with Ohio’s presidential race. You can try things here freely; your real game and score are untouched.</p></div>
          </>}
          {step === 1 && <>
            <p>In <strong>Turn mode</strong>, time waits for you. Press <strong>Next turn</strong> to advance ten minutes in this practice game.</p>
            <p>Quiet turn? Use <strong>Skip to next votes</strong>. Check the report, then press <strong>Continue</strong>.</p>
            <div className="tutorial-note"><b>Playing Live mode later?</b><p>Use Play / Pause and the speed control instead. Pause whenever you need time to think.</p></div>
          </>}
          {step === 2 && <>
            <p><strong>Click Ohio</strong> to select the race. Then <strong>double-click Ohio</strong> to zoom in.</p>
            <p>You can also select Ohio and press <strong>Zoom OH counties</strong>. On a keyboard, focus Ohio and use Enter, then Arrow Up.</p>
            <div className="tutorial-checklist" aria-live="polite"><span className={selected === RACE ? 'done' : ''}>{selected === RACE ? '✓' : '1'} Ohio selected</span><span className={zoomed === 'OH' ? 'done' : ''}>{zoomed === 'OH' ? '✓' : '2'} County view opened</span></div>
            <p className="tutorial-fine">A county’s color shows who leads there. Hover or tap a county for its returns. Land area is not vote count.</p>
          </>}
          {step === 3 && <>
            <p><strong>A lead is not a win.</strong> Early returns can favor one candidate. The remaining counties and types of votes can change the result.</p>
            <p><strong>Vote counted</strong> estimates how much has arrived. <strong>Model confidence</strong> estimates how likely its projected winner is to win.</p>
            <p>Try <strong>Wait for stronger evidence</strong> to watch more results arrive. It stops at stronger public evidence or the end of counting.</p>
            <div className="tutorial-note"><b>You make the decision.</b><p>High confidence helps; it is not a guarantee. Guided assistance shows confidence. Analyst gives estimates; Expert removes the model.</p></div>
          </>}
          {step === 4 && <>
            <p>In <strong>Call this race</strong>, choose the candidate you think will win. Click <strong>Confirm</strong> within four seconds to commit.</p>
            <p>Need more information? Open <strong>Trends &amp; desk analysis</strong>, or advance another turn.</p>
            <div className="tutorial-note"><b>Accuracy comes first.</b><p>A wrong Ohio call costs {Math.round(150 + 3 * c.weight)} points. Correct-call points depend on how early you call compared with rival networks.</p></div>
            <p className="tutorial-fine">Solo games let you retract a pending call for a {Math.round(30 + c.weight / 2)}-point penalty. Multiplayer calls are final. This practice requires you to make a call yourself.</p>
          </>}
          {step === 5 && <>
            <p>A call stays <strong>pending</strong> until that race is fully counted. Finish the practice count to reveal your verdict.</p>
            <p>In a full solo game, your last race call automatically finishes the remaining count and opens the final report.</p>
            <p><strong>Confirmed</strong> means your prediction was right. <strong>Miscall</strong> means it was wrong. A <strong>scoop</strong> is a correct call before every rival network.</p>
            {settled && <div className="tutorial-note"><b>You know the loop now.</b><p>Advance → inspect the returns → call when ready → check your score. Repeat across the country.</p></div>}
            <div className="tutorial-wayfinding"><b>In the full game</b><p><strong>Live board</strong> — the big picture.<br/><strong>Race desk</strong> — evidence and calls.<br/><strong>Calls &amp; score</strong> — your results.</p></div>
          </>}

          <div className="tutorial-coach-bottom">
            <div className={'tutorial-status' + (taskDone ? ' done' : '')} role="status">{taskDone ? '✓ Task complete' : step === 0 || step === 3 ? 'Take your time. The clock is paused.' : 'Complete the task to continue.'}</div>
            <div className="tutorial-navigation">
              {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Back</button>}
              <button type="button" className="btn primary" disabled={!nextAllowed} onClick={next}>{step === 0 ? 'Start practice →' : step === 3 ? 'Ready to make a call →' : step === 5 ? returningToGame ? 'Return to my game →' : 'Start my own game →' : 'Next lesson →'}</button>
            </div>
          </div>
        </aside>

        <section className={'tutorial-workspace tutorial-step-' + step} aria-label="Practice game">
          <div className="tutorial-board-heading"><span>{step === 5 ? 'CALLS & SCORE' : 'OHIO · PRESIDENT'}</span><b>{c.ev} ELECTORAL VOTES</b></div>
          {step === 0 && <div className="tutorial-welcome">
            <span className="tutorial-welcome-star" aria-hidden="true" /><span className="tutorial-eyebrow">WELCOME TO YOUR DECISION DESK</span>
            <h2>YOU CALL<br/>THE ELECTION.</h2>
            <p>The votes are already cast. You decide when there’s enough evidence to announce a winner.</p>
            <div className="tutorial-loop"><div><b>01</b><strong>Watch</strong><span>Votes arrive over time.</span></div><div><b>02</b><strong>Decide</strong><span>Make your prediction.</span></div><div><b>03</b><strong>Score</strong><span>Get it right. Beat rivals.</span></div></div>
          </div>}

          {(step === 1 || step === 2) && <>
            <div className="tutorial-map-toolbar">
              <div><b>{fmtVotes(c.total)}</b><span>votes reported · {fmtPct(c.pctIn, 0)} counted</span></div>
              {step === 1 && <div className="tutorial-actions"><button type="button" className="btn primary" onClick={() => advance()} disabled={reportOpen || game.isFinished()}>Next turn →</button><button type="button" className="btn" onClick={() => advance(true)} disabled={reportOpen || game.isFinished()}>Skip to next votes</button></div>}
              {step === 2 && <span className="tutorial-map-instruction">{zoomed === 'OH' ? 'County view · hover or tap for returns' : selected === RACE ? 'Now double-click Ohio or use Zoom OH counties' : 'Find OH in the eastern half of the map'}</span>}
            </div>
            {step === 1 && reportOpen && game.lastTurn && <div className="tutorial-turn-report" role="status"><div><b>Turn {game.lastTurn.turn} complete</b><p>{game.lastTurn.batches ? `${game.lastTurn.batches} batches of votes arrived.` : 'No votes arrived in this ten-minute window.'} {c.total === 0 ? 'Continue, then skip to the next votes.' : 'The returns are in. Continue when you’ve reviewed them.'}</p></div><button type="button" className="btn primary" onClick={() => setReportOpen(false)}>Continue</button></div>}
            <div className="tutorial-map"><GeoMap game={game} kind="PRES" layer="results" onZoomChange={setZoomed} /></div>
            <div className="tutorial-map-key"><span><i className="dem"/>Democratic lead</span><span><i className="rep"/>Republican lead</span><span><i/>No returns</span><small>Only Ohio is in this practice game.</small></div>
          </>}

          {step === 3 && <div className="tutorial-evidence">
            <h2>WHAT DO THE RETURNS TELL YOU?</h2>
            <CandRows c={c}/>
            <div className="tutorial-evidence-grid">
              <article><small>1 · THE CURRENT LEAD</small><b data-party={leader >= 0 ? c.cands[leader].party : undefined} style={{ color: leader >= 0 ? partyColor(c.cands[leader].party) : undefined }}>{leader >= 0 ? `${c.cands[leader].last} +${(leadMargin(c) * 100).toFixed(1)}` : 'No returns'}</b><p>Percentage-point lead among votes reported so far. It can change.</p></article>
              <article><small>2 · VOTE COUNTED</small><b>{fmtPct(c.pctIn, 0)}</b><p>{fmtVotes(c.total)} votes are in. {fmtVotes(Math.max(0, model?.remaining ?? 0))} estimated votes remain.</p></article>
              <article><small>3 · THE DESK MODEL</small><b>{model ? pLabel(model.p) : 'Waiting'}</b><p>{model ? <>Confidence in <strong>{c.cands[model.winner].last}</strong> winning after the remaining votes are counted.</> : 'An estimate appears as results arrive.'}</p></article>
            </div>
            <div className="tutorial-evidence-action"><div><b>{evidenceReady ? 'The public model now has strong evidence.' : 'More returns can give you a clearer picture.'}</b><p>In a full game, use Next turn as you weigh the evidence.</p></div><button type="button" className="btn primary" disabled={evidenceReady || game.isFinished()} onClick={() => setEvidenceTurns(advanceTutorialEvidence(game))}>Wait for stronger evidence →</button></div>
            {evidenceTurns !== null && <p className="tutorial-evidence-feedback" role="status">✓ Advanced {evidenceTurns} practice turns. Compare the updated figures, then make your own decision.</p>}
            <p className="tutorial-fine">This helper advances the count; it never makes a call for you.</p>
          </div>}

          {step === 4 && <>
            <div className="tutorial-call-toolbar"><span>{activeCall ? `✓ You called Ohio for ${c.cands[activeCall.cand].last}.` : 'Your decision · choose a candidate below, then confirm.'}</span>{!activeCall && <button type="button" className="btn" disabled={game.isFinished()} onClick={() => game.endTurn({ skipQuiet: true })}>Get more results →</button>}</div>
            <RaceDetail game={game} id={RACE}/>
          </>}

          {step === 5 && <div className="tutorial-results">
            <div className={'tutorial-verdict' + (settled ? ' settled' : '')} role="status"><div><span className="tutorial-eyebrow">YOUR PRACTICE CALL</span><h2>{settled ? activeCall?.verdict === 'confirmed' ? 'CALL CONFIRMED' : 'A LEARNING MOMENT' : 'AWAITING THE FINAL COUNT'}</h2><p>{settled ? activeCall?.verdict === 'confirmed' ? `Your call for ${c.cands[activeCall.cand].last} was correct. You earned ${Math.round(activeCall.points)} points.` : `Your call for ${c.cands[activeCall!.cand].last} was incorrect. The score below includes the miscall penalty. You can practice again anytime.` : 'Your prediction is recorded. The race must finish counting before it can be scored.'}</p></div>{!settled && <button type="button" className="btn primary" onClick={() => game.finishAll()}>Finish practice count →</button>}</div>
            <div className="tutorial-score-summary"><div><small>YOUR PRACTICE SCORE</small><b>{Math.round(score.points)}</b><span>points</span></div><div><small>YOUR CALL</small><b>{settled ? activeCall?.verdict === 'confirmed' ? 'CONFIRMED' : 'MISCALL' : 'PENDING'}</b><span title={activeCall ? c.cands[activeCall.cand].name : undefined}>{activeCall ? c.cands[activeCall.cand].name : 'No active call'}</span></div><div><small>VOTE COUNTED</small><b>{fmtPct(c.pctIn, 0)}</b><span>{fmtVotes(c.total)} votes</span></div></div>
            <details className="tutorial-score-details"><summary>See the full score breakdown and rival networks</summary><Scoreboard game={game}/></details>
          </div>}
        </section>
      </main>
      {projection.current && <CallGraphic game={game} contestId={projection.current} results={projection.results} onContinue={projection.dismiss} />}
    </div>
  </Ctx.Provider>;
}
