import type { Game } from '../sim/engine';
import { inParty, usePrimaryParty } from './primary-party';
import type { Contest } from '../sim/types';
import { activeCall, activeTooClose, PctBar, tileStyle } from './common';
import { fmtCloseHour } from './format';
import { mapEntryFill } from './GeoMap';
import { useUi } from './store';

// 11 x 8 tile-grid cartogram
const GRID: string[][] = [
  ['AK', '', '', '', '', '', '', '', '', '', 'ME'],
  ['', '', '', '', '', '', '', '', '', 'VT', 'NH'],
  ['WA', 'ID', 'MT', 'ND', 'MN', 'IL', 'WI', 'MI', 'NY', 'RI', 'MA'],
  ['OR', 'NV', 'WY', 'SD', 'IA', 'IN', 'OH', 'PA', 'NJ', 'CT', ''],
  ['CA', 'UT', 'CO', 'NE', 'MO', 'KY', 'WV', 'VA', 'MD', 'DE', ''],
  ['', 'AZ', 'NM', 'KS', 'AR', 'TN', 'NC', 'SC', 'DC', '', ''],
  ['', '', '', 'OK', 'LA', 'MS', 'AL', 'GA', '', '', ''],
  ['HI', '', '', 'TX', '', '', '', '', '', 'FL', ''],
];

export function StateMap({ game, kind, closedOnly = false }: { game: Game; kind: 'PRES' | 'SEN' | 'GOV'; closedOnly?: boolean }) {
  const { selected, select } = useUi();
  const party = usePrimaryParty();
  const cdFor = (abbr: string): Contest[] =>
    abbr === 'ME' || abbr === 'NE'
      ? game.contests.filter((c) => c.kind === 'PRES_CD' && c.state === abbr)
      : [];
  return (
    <div className="statemap">
      {GRID.flatMap((row, r) =>
        row.map((abbr, col) => {
          if (!abbr) return <div key={`${r}-${col}`} className="tile empty" />;
          const c0 = game.byId.get(`${kind}-${abbr}`) ?? (game.scenario.primary ? game.contests.find(contest => contest.state === abbr && contest.kind === kind && inParty(contest, party)) : undefined);
          const c = closedOnly && c0 && game.t < c0.closeT ? undefined : c0;
          const cds = kind === 'PRES' ? cdFor(abbr) : [];
          const style = tileStyle(game, c);
          if (c?.primary) {
            style.background = mapEntryFill({ c, u: null }, game, 'results', false, true);
            style.color = '#fff';
            style.borderColor = '#fff';
          }
          const call = c ? activeCall(game, c) : undefined;
          const tooClose = c ? activeTooClose(game, c) : false;
          const closed = c ? game.t >= c.closeT : false;
          const closeLabel = c?.primary ? new Date(`${c.primary.date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : c ? fmtCloseHour(c.closeT) : '';
          return (
            <div key={abbr} className="tilewrap">
              <button
                className={'tile' + (c && selected === c.id ? ' sel' : '') + (!c ? ' none' : '')}
                style={style}
                data-desk-status={tooClose ? 'too-close' : undefined}
                disabled={!c}
                onClick={() => c && select(c.id)}
                title={c ? c.primary ? `${c.title} — ${closeLabel}${c.primary.downBallot ? '' : ` · ${c.primary.delegates} delegates`}` : `${c.title}${tooClose ? ' — Too close to call' : ''} — polls close ${closeLabel} ET` : `${abbr}: no ${kind === 'SEN' ? 'Senate race' : kind === 'GOV' ? 'governor race' : 'contest'}`}
              >
                <b>{abbr}</b>
                {c && kind === 'PRES' && <small>{c.primary ? c.primary.delegates : c.ev}</small>}
                {c && (kind === 'SEN' || kind === 'GOV') && <small>{c.cands.find((x) => x.incumbent)?.party ?? 'open'}</small>}
                {c && !closed && <span className="closes">{closeLabel.replace(':00', '')}</span>}
                {c && closed && !call && c.total > 0 && <PctBar pct={c.pctIn} />}
                {call && <span className="chk">✓</span>}
              </button>
              {cds.length > 0 && (
                <div className="cdrow">
                  {cds.map((d) => (
                    <button
                      key={d.id}
                      className={'cd' + (selected === d.id ? ' sel' : '')}
                      style={tileStyle(game, d)}
                      data-desk-status={activeTooClose(game, d) ? 'too-close' : undefined}
                      onClick={() => select(d.id)}
                      title={`${d.title}${activeTooClose(game, d) ? ' — Too close to call' : ''}`}
                    >
                      {d.label.replace(/^[A-Z]{2}-?/, '')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        }),
      )}
    </div>
  );
}
