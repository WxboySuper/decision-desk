import { useEffect, useState } from 'react';
import type { Game } from '../sim/engine';
import type { PollClosing } from './election-bulletins';
import { PollClosingGraphic, POLLS_CLOSING_COUNTDOWN_MS, POLLS_CLOSING_DURATION_MS } from './PollClosingGraphic';

/** The polls-closing graphic, played inside the broadcast stage. It starts five sim seconds before the polls close:
 *  the sim is held at that moment while the on-screen countdown runs, and the instant it reaches :00 the sim moves
 *  on to the closing, so the results revealed behind the graphic are the real ones. */
export function ObserverClosing({ game, closeT, states, onDone, advanceClock = true, startedAt, delayMs = 0 }: { game: Game; closeT: number; states: PollClosing[]; onDone?: () => void; advanceClock?: boolean; startedAt?: number | null; delayMs?: number }) {
  // Fixed when the graphic goes on: the transition ending must not restart the countdown.
  const [delay] = useState(delayMs);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([document.fonts.load('400 96px ElectionReference', 'POLLS CLOSED TOO CLOSE TO CALL')]).then(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const close = advanceClock ? window.setTimeout(() => { game.runTo(closeT); }, delay + POLLS_CLOSING_COUNTDOWN_MS) : undefined;
    const done = onDone ? window.setTimeout(onDone, delay + POLLS_CLOSING_DURATION_MS) : undefined;
    return () => { if (close !== undefined) window.clearTimeout(close); window.clearTimeout(done); };
  }, [ready, game, closeT, onDone, advanceClock, delay]);
  return <div className="observer-closing" role="status" aria-live="polite">
    <div className="observer-closing-frame"><PollClosingGraphic states={states} year={game.scenario.env.year} ready={ready} startedAt={startedAt} delayMs={delay} /></div>
  </div>;
}
