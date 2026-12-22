import { useEffect, useState, type CSSProperties } from 'react';
import type { PollClosing } from './election-bulletins';
import { fmtCloseHour } from './format';

export const POLLS_CLOSING_COUNTDOWN_MS = 5_000;
export const POLLS_CLOSING_DURATION_MS = 17_200;
export type PollClosingStage = 'countdown' | 'closed' | 'transition' | 'results';

/** Where the closing graphic stands after `elapsedMs` on the host's clock. */
export function pollClosingTimeline(elapsedMs: number): { seconds: number; stage: PollClosingStage } {
  const elapsed = Math.max(0, elapsedMs);
  if (elapsed < POLLS_CLOSING_COUNTDOWN_MS) return { seconds: 5 - Math.floor(elapsed / 1_000), stage: 'countdown' };
  if (elapsed < 10_200) return { seconds: 0, stage: 'closed' };
  if (elapsed < 11_600) return { seconds: 0, stage: 'transition' };
  return { seconds: 0, stage: 'results' };
}

/** An illustrated replay of a closing that happened in the completed interval.
 * This display never advances the election clock or releases additional votes. */
export function PollClosingGraphic({ states, year, ready, inspectStage, startedAt, delayMs = 0 }: {
  states: PollClosing[];
  year: number;
  ready: boolean;
  inspectStage?: Exclude<PollClosingStage, 'transition'>;
  /** Host wall-clock time when this closing graphic began; an output window opened later resumes at this point. */
  startedAt?: number | null;
  /** Time the transition still needs to clear the picture: :05 holds this long so all five seconds are seen. */
  delayMs?: number;
}) {
  const [seconds, setSeconds] = useState(5);
  const [stage, setStage] = useState<PollClosingStage>('countdown');
  const closingTime = fmtCloseHour(states[0]?.closeT ?? 0);
  const [hour, period] = closingTime.replace(':00', '').split(' ');
  const stateKey = states.map(state => `${state.state}:${state.closeT}`).join('|');
  const displayedStage = inspectStage ?? stage;
  const singleState = states.length === 1;

  useEffect(() => {
    if (!ready || inspectStage) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotion.matches) { setStage('results'); return; }
    const started = typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : Date.now();
    // Negative while the transition is still clearing.
    const elapsed = Math.max(0, Date.now() - started) - delayMs;
    const initial = pollClosingTimeline(elapsed);
    setSeconds(initial.seconds);
    setStage(initial.stage);
    const timers: number[] = [];
    const schedule = (at: number, run: () => void) => {
      const delay = at - elapsed;
      if (delay > 0) timers.push(window.setTimeout(run, delay));
    };
    for (let second = 1; second < 5; second++) {
      schedule(second * 1_000, () => setSeconds(5 - second));
    }
    schedule(POLLS_CLOSING_COUNTDOWN_MS, () => { setSeconds(0); setStage('closed'); });
    schedule(10_200, () => setStage('transition'));
    schedule(11_600, () => setStage('results'));
    const finish = () => {
      if (!reducedMotion.matches) return;
      timers.forEach(window.clearTimeout);
      setStage('results');
    };
    reducedMotion.addEventListener('change', finish);
    return () => {
      timers.forEach(window.clearTimeout);
      reducedMotion.removeEventListener('change', finish);
    };
  }, [ready, stateKey, inspectStage, startedAt, delayMs]);

  return <section className="poll-closing-art" data-stage={displayedStage} data-ready={ready} aria-label={`Polls closed in ${states.map(state => state.stateName).join(', ')} at ${closingTime} Eastern`}>
    <h2 className="poll-closing-accessible-title" id="election-bulletin-title">POLLS CLOSED</h2>
    <div className="poll-closing-countdown" aria-hidden="true">
      <div className="poll-closing-countdown-edge"><i/><i/><i/></div>
      <div className="poll-closing-countdown-title">POLLS CLOSE</div>
      <div className="poll-closing-time-strip">
        <div className="poll-closing-time"><b>{hour}</b><span><strong>{period}</strong><em>ET</em></span></div>
        <i className="poll-closing-time-divider"/>
        <strong className="poll-closing-digits">:{String(seconds).padStart(2, '0')}</strong>
      </div>
    </div>

    <div className="poll-closing-results" aria-hidden={displayedStage !== 'results'}>
      <header className="poll-closing-header">
        <div className="poll-closing-year"><img src="/broadcast/decision-desk-mark.svg" alt=""/><span><b>{String(year).slice(0, 2)}</b><b>{String(year).slice(2)}</b></span></div>
        <div className="poll-closing-header-title">{singleState ? states[0].stateName : 'POLL CLOSINGS'}</div>
        <div className="poll-closing-header-time"><b>{hour}</b><span>{period}<small>ET</small></span></div>
      </header>
      <div className="poll-closing-results-band">POLLS CLOSED</div>
      <div className="poll-closing-state-list" data-count={states.length}>
        {states.map((state, index) => <article key={`${state.state}:${state.closeT}`} style={{ '--closing-order': index } as CSSProperties}>
          <span>{state.state}</span><div><h3>{state.stateName}</h3><p>{state.offices.join(' · ')}</p></div>
        </article>)}
      </div>
      <footer className="poll-closing-results-footer"><span>{fmtCloseHour(states[0]?.closeT ?? 0)} EASTERN TIME</span><b>VOTING HAS ENDED</b></footer>
    </div>
    <div className="poll-closing-transition" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/></div>
  </section>;
}
