import type { Game } from '../sim/engine';
import { fmtClock } from './format';
import { useUi } from './store';

const ICON: Record<string, string> = {
  close: '🗳',
  first: '▪',
  ready: '✔',
  rival: '📣',
  call: '🎙',
  verdict: '⚖',
  chamber: '🏛',
  flip: '↔',
  info: 'ℹ',
};

export function Wire({ game }: { game: Game }) {
  const { select } = useUi();
  const year = game.scenario.env.year;
  const items = game.alerts.slice(0, 80); // engine keeps newest first
  return (
    <div className="wire">
      <h4>Wire</h4>
      <div className="wirelist" role="log" aria-live="polite" aria-relevant="additions" aria-label="Election wire">
        {items.length === 0 && <p className="muted small pad">Alerts show up here: poll closings, first results, races that look callable, rival calls.</p>}
        {items.map((a) => {
          const cls = 'alert k-' + a.kind + (a.major ? ' major' : '');
          const body = (
            <>
              <span className="ai">{ICON[a.kind] ?? '•'}</span>
              <span className="at">{fmtClock(a.t, year)}</span>
              <span className="atx">{a.text}</span>
            </>
          );
          return a.contestId ? (
            <button key={a.id} type="button" className={cls} onClick={() => select(a.contestId!)}>
              {body}
            </button>
          ) : (
            <div key={a.id} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}
