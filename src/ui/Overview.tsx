import type { Game } from '../sim/engine';
import type { Contest, Tally } from '../sim/types';
import { activeCall, pLabel, PctBar } from './common';
import { fmtCloseHour, fmtClock, fmtPct, kindLabel, partyColor, ratingLabel } from './format';
import { useUi } from './store';

export function SeatBar({ t, label, unit }: { t: Tally; label: string; unit: string }) {
  const tot = t.total || 1;
  const w = (n: number) => `${(n / tot) * 100}%`;
  const und = Math.max(0, t.total - t.called[0] - t.called[1] - t.called[2] - t.leading[0] - t.leading[1] - t.leading[2]);
  const D = partyColor('D');
  const R = partyColor('R');
  const O = partyColor('I');
  return (
    <div className="seatcard">
      <div className="seathead">
        <h3>{label}</h3>
        <span className="need">{t.needed > 0 ? `${t.needed} to win` : `${t.total} races this election`}</span>
      </div>
      <div className="seatnums">
        <div style={{ color: D }}>
          <b>{t.called[0]}</b>
          <small>
            {t.leading[0] > 0 ? `+${t.leading[0]} leading` : 'Democrats'}
          </small>
        </div>
        {(t.called[2] > 0 || t.leading[2] > 0) && (
          <div style={{ color: O }}>
            <b>{t.called[2]}</b>
            <small>{t.leading[2] > 0 ? `+${t.leading[2]} leading` : 'Other'}</small>
          </div>
        )}
        <div style={{ color: R, textAlign: 'right' }}>
          <b>{t.called[1]}</b>
          <small>{t.leading[1] > 0 ? `+${t.leading[1]} leading` : 'Republicans'}</small>
        </div>
      </div>
      <div className="seatbar" aria-label={`${label} seat bar`}>
        <i style={{ width: w(t.called[0]), background: D }} />
        <i style={{ width: w(t.leading[0]), background: D, opacity: 0.42 }} />
        <i style={{ width: w(t.called[2]), background: O }} />
        <i style={{ width: w(t.leading[2]), background: O, opacity: 0.42 }} />
        <i style={{ width: w(und), background: 'transparent' }} />
        <i style={{ width: w(t.leading[1]), background: R, opacity: 0.42 }} />
        <i style={{ width: w(t.called[1]), background: R }} />
        {t.needed > 0 && <span className="mid" style={{ left: `${(t.needed / tot) * 100}%` }} />}
      </div>
      <div className="seatfoot">
        solid = called by your desk · faded = leading, not yet called · {unit}
      </div>
    </div>
  );
}

export function Overview({ game }: { game: Game }) {
  const { select, setView } = useUi();
  const sc = game.scenario;
  const env = sc.env;
  const open = game.contests.filter((c) => !activeCall(game, c));
  const ready = open
    .filter((c) => c.model && c.total > 0 && c.model.p >= 0.97 && game.t >= c.closeT)
    .sort((a, b) => b.weight - a.weight || b.model!.p - a.model!.p)
    .slice(0, 4);
  const rivalAhead = open
    .filter((c) => c.rivalCalls.some(Boolean))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);
  const rivalCalls = game.contests.flatMap((contest) => contest.rivalCalls.flatMap((call, index) => call ? [{ contest, call, station: sc.rivals[index]?.name ?? `Network ${index + 1}` }] : []))
    .sort((a, b) => b.call.t - a.call.t)
    .slice(0, 8);
  const counting = open
    .filter((c) => c.total > 0 && c.pctIn < 0.995 && (!c.model || c.model.p < 0.97) && c.kind !== 'HOU')
    .sort((a, b) => b.weight - a.weight || b.pctIn - a.pctIn)
    .slice(0, 4);
  const nextClose = game.nextCloseT();
  const closing = nextClose == null ? [] : game.contests.filter((c) => c.closeT === nextClose);
  const byRating = (k: Contest['kind']) => {
    const cs = game.contests.filter((c) => c.kind === k);
    const n = (r: string) => cs.filter((c) => c.rating === r).length;
    return { total: cs.length, safe: n('Safe'), likely: n('Likely'), lean: n('Lean'), toss: n('Toss-up') };
  };
  const row = (c: Contest, extra?: React.ReactNode) => (
    <li key={c.id} role="button" tabIndex={0} onClick={() => select(c.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c.id); } }}>
      <span className="k">{kindLabel(c.kind).slice(0, 3)}</span>
      <span className="t">{c.title.replace(/ — .*/, '')}</span>
      <span className="x">{extra}</span>
      <PctBar pct={c.pctIn} />
    </li>
  );
  return (
    <div className="overview">
      <div className="seatgrid">
        {sc.modes.pres && <SeatBar t={game.tally('PRES')} label="Presidency · Electoral votes" unit="538 EV" />}
        {sc.modes.sen && <SeatBar t={game.tally('SEN')} label="Senate control" unit="100 seats incl. holdovers" />}
        {sc.modes.hou && <SeatBar t={game.tally('HOU')} label="House control" unit="435 seats" />}
        {sc.modes.gov && <SeatBar t={game.tally('GOV')} label="Governors elected" unit={`${game.tally('GOV').total} governorships on the ballot`} />}
      </div>

      <div className="cols">
        <section className="card">
          <h4>Ready to call</h4>
          {sc.assist === 'veteran' ? (
            <p className="muted">Veteran mode: no model assist. Read the numbers yourself.</p>
          ) : ready.length === 0 ? (
            <p className="muted">Nothing the desk model considers safe yet.</p>
          ) : (
            <ul className="list">
              {ready.map((c) =>
                row(c, sc.assist === 'rookie' && c.model ? <b className="good">{pLabel(c.model.p)}</b> : <span>lean</span>),
              )}
            </ul>
          )}
        </section>
        <section className="card">
          <h4>Rivals have called · you haven't</h4>
          {rivalAhead.length === 0 ? (
            <p className="muted">No competitor calls outstanding.</p>
          ) : (
            <ul className="list">{rivalAhead.map((c) => row(c, <span className="warn">{c.rivalCalls.filter(Boolean).length} nets</span>))}</ul>
          )}
        </section>
        <section className="card">
          <h4>Rival call board</h4>
          {rivalCalls.length === 0 ? <p className="muted">No rival calls yet.</p> : <ul className="list rival-call-board">{rivalCalls.map(({ contest, call, station }) => {
            const ownCall = game.calls.get(contest.id);
            const timing = ownCall ? `${Math.abs(call.t - ownCall.t)} min ${call.t < ownCall.t ? 'before' : 'after'} your desk` : null;
            return <li key={`${contest.id}:${station}`} role="button" tabIndex={0} onClick={() => select(contest.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(contest.id); } }}>
              <span className="k">{kindLabel(contest.kind).slice(0, 3)}</span>
              <span className="t">{contest.title.replace(/ — .*/, '')}<small style={{ display: 'block' }}>{station} called {contest.cands[call.cand]?.last ?? 'a candidate'} at {fmtClock(call.t, env.year)}</small>{timing && <small style={{ display: 'block' }}>{timing}</small>}</span>
            </li>;
          })}</ul>}
        </section>
        <section className="card">
          <h4>Still counting · big races</h4>
          {counting.length === 0 ? (
            <p className="muted">Nothing major is mid-count.</p>
          ) : (
            <ul className="list">{counting.map((c) => row(c, <span>{fmtPct(c.pctIn, 0)} in</span>))}</ul>
          )}
        </section>
        <section className="card">
          <h4>Next poll closing</h4>
          {closing.length === 0 ? (
            <p className="muted">All polls are closed.</p>
          ) : (
            <>
              <p className="big">{fmtCloseHour(nextClose!)} ET</p>
              <p className="muted">
                {closing.length} contest{closing.length > 1 ? 's' : ''}:{' '}
                {closing
                  .slice(0, 14)
                  .map((c) => c.label)
                  .join(', ')}
                {closing.length > 14 ? '…' : ''}
              </p>
              {sc.playMode !== 'turn' && (
                <button className="btn" onClick={() => game.skipToNextClose()}>
                  Skip to next close ⏭
                </button>
              )}
            </>
          )}
        </section>
      </div>

      <details className="card brief desk-brief">
        <summary>Pre-election briefing · {env.year}</summary>
        <p className="headline">{env.headline}</p>
        <div className="briefgrid">
          <div>
            <h5>National polling average</h5>
            <div className="npoll">
              <span style={{ color: partyColor('D') }}>D {env.nationalPoll.d.toFixed(1)}</span>
              <span style={{ color: partyColor('R') }}>R {env.nationalPoll.r.toFixed(1)}</span>
              <span style={{ color: partyColor('I') }}>Other {env.nationalPoll.other.toFixed(1)}</span>
            </div>
            <p className="muted">Generic House ballot: {env.nationalPoll.generic >= 0 ? 'D' : 'R'} +{Math.abs(env.nationalPoll.generic).toFixed(1)}</p>
            <p className="muted">
              {env.incumbentParty === 'D' ? 'Democratic' : 'Republican'} incumbent approval: {env.approval.toFixed(0)}%
            </p>
          </div>
          <div>
            <h5>Voter priorities</h5>
            {env.topIssues.slice(0, 6).map((i) => (
              <div className="issue" key={i.name}>
                <span>{i.name}</span>
                <span className="cbar">
                  <i style={{ width: `${i.pct * 3}%` }} />
                </span>
                <b>{i.pct}%</b>
              </div>
            ))}
          </div>
          <div>
            <h5>Pre-election ratings</h5>
            {(['PRES', 'SEN', 'HOU', 'GOV'] as const).map((k) => {
              const r = byRating(k);
              if (!r.total) return null;
              return (
                <div className="ratingrow" key={k}>
                  <b>{kindLabel(k)}</b>
                  <span>
                    {r.safe} safe · {r.likely} likely · {r.lean} lean · <em>{r.toss} toss-up</em>
                  </span>
                </div>
              );
            })}
            <p className="muted small">
              Polls and exit polls are in each race's panel. Pre-election ratings are only a guide.
            </p>
            <button className="btn ghost" onClick={() => setView('board')}>
              Open race board
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

export { ratingLabel };
