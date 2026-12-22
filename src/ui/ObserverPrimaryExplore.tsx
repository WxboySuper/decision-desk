import { useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import type { Contest } from '../sim/types';
import { PrimaryBroadcast, primaryDate } from './PrimaryBroadcast';
import { currentPrimaryNight, primaryNights } from './primary-schedule';
import { useGameVersion } from './store';
import { fmtPct } from './format';
import type { PrimaryParty } from './primary-party';

type Office = 'PRES' | 'SEN' | 'GOV' | 'HOU';
const OFFICES: [Office, string][] = [['PRES', 'President'], ['SEN', 'Senate'], ['GOV', 'Governor'], ['HOU', 'House']];
const office = (contest: Contest): Office => contest.kind === 'SEN' || contest.kind === 'GOV' || contest.kind === 'HOU' ? contest.kind : 'PRES';
const sideOf = (contest: Contest) => contest.primary?.cycle?.party ?? contest.primary?.downBallotParty;

function status(game: Game, contest: Contest) {
  const call = game.calls.get(contest.id);
  if (call && call.verdict !== 'retracted' && call.verdict !== 'miscall') return { text: `✓ ${contest.cands[call.cand]?.last ?? 'Called'}`, tone: 'called' };
  if (contest.pctIn >= 1) return { text: 'Count complete', tone: 'done' };
  if (contest.total > 0) return { text: `${fmtPct(contest.pctIn)} in`, tone: 'live' };
  if (game.t >= contest.closeT) return { text: 'Polls closed', tone: 'live' };
  return { text: 'Upcoming', tone: 'later' };
}

/** Explore for the primaries: the whole calendar stays on screen, and any contest opens on the stage beside it. */
export function ObserverPrimaryExplore({ game, selected, select }: { game: Game; selected: string | null; select: (id: string | null) => void }) {
  useGameVersion(game);
  const parties = game.scenario.cycleSeason?.parties ?? [];
  const [party, setParty] = useState<PrimaryParty | 'both'>('both');
  const available = useMemo(() => OFFICES.filter(([kind]) => game.contests.some(contest => office(contest) === kind)), [game]);
  const [shown, setShown] = useState<Set<Office>>(() => new Set(['PRES']));
  const nights = primaryNights(game);
  const current = currentPrimaryNight(nights);
  const [open, setOpen] = useState<Set<string>>(() => new Set(current ? [current.date] : []));
  const rail = useRef<HTMLDivElement>(null);
  // Start on tonight: the night on air is open and in view.
  useEffect(() => { rail.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'start' }); }, []);
  const contest = selected ? game.byId.get(selected) : undefined;
  const toggle = <T,>(set: Set<T>, value: T) => { const next = new Set(set); if (next.has(value)) next.delete(value); else next.add(value); return next; };

  return <div className="obx">
    <aside className="obx-rail" aria-label="Primary calendar">
      <header>
        <div className="obx-head"><b>Calendar</b>{contest && <button type="button" className="obx-back" onClick={() => select(null)}>← Delegate race</button>}</div>
        {parties.length > 1 && <div className="obx-chips" role="group" aria-label="Party">{(['both', ...parties] as const).map(value => <button key={value} type="button" aria-pressed={party === value} onClick={() => setParty(value)}>{value === 'both' ? 'Both' : value === 'D' ? 'Dem' : 'GOP'}</button>)}</div>}
        {available.length > 1 && <div className="obx-chips" role="group" aria-label="Races">{available.map(([kind, label]) => <button key={kind} type="button" aria-pressed={shown.has(kind)} onClick={() => setShown(prev => { const next = toggle(prev, kind); return next.size ? next : prev; })}>{label}</button>)}</div>}
      </header>
      <div className="obx-days" ref={rail}>{nights.map(night => {
        const rows = night.contests.filter(item => shown.has(office(item)) && (party === 'both' || sideOf(item) === party)).sort((a, b) => a.state.localeCompare(b.state) || a.title.localeCompare(b.title));
        if (!rows.length) return null;
        const expanded = open.has(night.date);
        const tag = night.live ? 'COUNTING' : night.done ? 'FINAL' : night === current ? 'UP NEXT' : '';
        return <section key={night.date} data-current={night === current} className={night === current ? 'on' : undefined}>
          <button type="button" className="obx-day" aria-expanded={expanded} onClick={() => setOpen(prev => toggle(prev, night.date))}>
            <b>{primaryDate(night.date)}</b><span>{tag && <em>{tag}</em>}{night.states.length > 5 ? `${night.states.slice(0, 4).join(' · ')} +${night.states.length - 4}` : night.states.join(' · ')}</span><i aria-hidden="true">{expanded ? '−' : '+'}</i>
          </button>
          {expanded && <ul>{rows.map(item => {
            const state = status(game, item);
            return <li key={item.id}><button type="button" aria-current={item.id === selected} onClick={() => select(item.id)}>
              <span>{item.title}{sideOf(item) && parties.length > 1 ? ` (${sideOf(item)})` : ''}</span><small data-tone={state.tone}>{state.text}</small>
            </button></li>;
          })}</ul>}
        </section>;
      })}</div>
    </aside>
    <div className="obx-stage">
      <PrimaryBroadcast key={contest?.id ?? 'overview'} game={game} contest={contest} zoom={!!contest}/>
    </div>
  </div>;
}
