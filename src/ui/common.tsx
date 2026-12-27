import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { Call, Contest } from '../sim/types';
import { fmtPct, fmtVotes, leaderIdx, leadMargin, partyColor, candColor, candParty, priorWinnerParty, ranked } from './format';
import { closeProjectionNetworks } from './election-bulletins';

export const TOO_CLOSE_COLOR = '#f4e315';

export function activeCall(game: Game, c: Contest): Call | undefined {
  const k = game.calls.get(c.id);
  return k && k.verdict !== 'retracted' ? k : undefined;
}

/** Player and automatic network projections share a color; uncommitted guidance/picks don't. */
export function activeTooClose(game: Game, c: Contest): boolean {
  return !c.primary && !activeCall(game, c) && closeProjectionNetworks(game, c).length > 0;
}

export function rivalCalledCount(c: Contest): number {
  return c.rivalCalls.filter(Boolean).length;
}

/** Gray before data, tinted for leads, yellow for a status projection, solid for a winner. */
export function tileStyle(game: Game, c: Contest | undefined): CSSProperties {
  if (!c) return { background: 'transparent', color: 'var(--muted)', border: '1px dashed var(--line)' };
  const call = activeCall(game, c);
  const rival = rivalCalledCount(c) > 0;
  const base: CSSProperties = {};
  if (call) {
    const col = partyColor(c.cands[call.cand].party);
    base.background = col;
    base.color = '#fff';
    base.borderColor = col;
  } else if (activeTooClose(game, c)) {
    base.background = TOO_CLOSE_COLOR;
    base.color = '#171b20';
    base.borderColor = '#fff';
    Object.assign(base, { '--map-tile-text': '#171b20' });
  } else if (c.total > 0) {
    const li = leaderIdx(c);
    const col = partyColor(c.cands[li].party);
    const strength = Math.min(0.6, 0.22 + leadMargin(c) * 2.4);
    base.background = `color-mix(in srgb, ${col} ${Math.round(strength * 100)}%, var(--tile))`;
    base.color = '#fff';
    base.borderColor = `color-mix(in srgb, ${col} 70%, var(--tile))`;
  } else if (game.t >= c.closeT) {
    base.background = 'repeating-linear-gradient(45deg, var(--tile) 0 6px, var(--tile2) 6px 12px)';
    base.color = 'var(--muted2)';
  } else {
    base.background = 'var(--tile)';
    base.color = 'var(--muted)';
  }
  if (rival && !call) base.boxShadow = 'inset 0 0 0 2px #ffffff55';
  return base;
}

export function CandRows({ c, limit = 4, compact = false }: { c: Contest; limit?: number; compact?: boolean }) {
  const order = ranked(c);
  const shown = order.slice(0, limit);
  const rest = order.slice(limit);
  const restVotes = rest.reduce((a, i) => a + c.votes[i], 0);
  const max = Math.max(1, ...c.votes);
  const priorWinner = c.primary ? null : priorWinnerParty(c);
  const downBallotIncumbent = c.kind === 'SEN' || c.kind === 'GOV' || c.kind === 'HOU' ? c.incumbentParty : null;
  const lastWinner = downBallotIncumbent && downBallotIncumbent !== priorWinner ? null : priorWinner;
  return (
    <div className={'cands' + (compact ? ' compact' : '')}>
      {shown.map((i) => {
        const cd = c.cands[i];
        const share = c.total > 0 ? c.votes[i] / c.total : 0;
        return (
          <div className="cand" key={i}>
            <span className="swatch" style={{ background: candColor(c, i) }} />
            <span className="cname" title={cd.name}>
              {cd.name}
              {cd.incumbent ? <em className="inc">inc.</em> : null}
              {lastWinner && cd.party === lastWinner ? <em className="inc held" title="This party won the race last cycle">2024 win</em> : null}
              {!c.primary && <span className="pty" data-party={cd.party} style={{ color: partyColor(cd.party) }}>
                {cd.party}
              </span>}
            </span>
            <span className="cvotes">{fmtVotes(c.votes[i])}</span>
            <span className="cpct">{c.total > 0 ? fmtPct(share) : '—'}</span>
            <span className="cbar">
              <i style={{ width: `${(c.votes[i] / max) * 100}%`, background: candColor(c, i) }} />
            </span>
          </div>
        );
      })}
      {rest.length > 0 && (
        <div className="cand other">
          <span className="swatch" style={{ background: PARTY_O }} />
          <span className="cname">Others</span>
          <span className="cvotes">{fmtVotes(restVotes)}</span>
          <span className="cpct">{c.total > 0 ? fmtPct(restVotes / c.total) : '—'}</span>
          <span className="cbar" />
        </div>
      )}
    </div>
  );
}
const PARTY_O = '#64748b';

export function PctBar({ pct, tone }: { pct: number; tone?: string }) {
  return (
    <span className="pctbar" title={`${(pct * 100).toFixed(0)}% of expected vote`}>
      <i style={{ width: `${Math.min(100, pct * 100)}%`, background: tone }} />
    </span>
  );
}

export function pLabel(p: number): string {
  if (p >= 0.9995) return '>99.9%';
  // Legacy win probabilities never fall below 50%. V4 decision scores can (0% = cannot call yet), so only
  // the legacy 50.0% case is pinned; anything lower is shown as is.
  if (p >= 0.5 && p <= 0.5005) return '50%';
  return (p * 100).toFixed(p > 0.99 ? 1 : 0) + '%';
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  label: string;
  icon: ReactNode;
  pressed?: boolean;
  expanded?: boolean;
}

export function IconButton({
  label,
  icon,
  pressed,
  expanded,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      {...rest}
    >
      <span aria-hidden="true">{icon}</span>
    </button>
  );
}
