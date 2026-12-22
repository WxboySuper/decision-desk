import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { CueAction, FeedItem, OverlaySpec } from './broadcaster-types';
import type { FeedChannel, NightEvent } from './broadcast-graphics-types';
import { eventChannel } from './broadcast-graphics';
import { clockParts } from './format';
import { nightCue, nominationCue, pollClosingCue, pollClosingReadyLabel, primaryPartyName } from './broadcaster-cue';
import { primaryNights } from './primary-schedule';
import { broadcasterRaceTag } from './broadcaster-race-tag';

export type InboxEntry = { id: string; t: number; channel: FeedChannel; read: boolean; done: boolean; feed?: FeedItem; event?: NightEvent };
type InboxAction = { label: string; run: () => void; primary?: boolean; disabled?: boolean };

export function deskFlagActions(
  id: string | undefined,
  compact: boolean,
  { onCue, onPin, onCutRace }: { onCue: (action: CueAction) => void; onPin?: (id: string) => void; onCutRace?: (id: string) => void },
): InboxAction[] {
  const actions: InboxAction[] = [];
  if (id) {
    actions.push({ label: 'Ready race', primary: true, run: () => onCue({ kind: 'shot', shot: { kind: 'race', contestId: id } }) });
    if (!compact) {
      actions.push({ label: 'Ready lower third', run: () => onCue({ kind: 'lowerThird', spec: { kind: 'race', contestId: id } }) });
      if (onPin) actions.push({ label: 'Pin race', run: () => onPin(id) });
      if (onCutRace) actions.push({ label: 'Cut to race', run: () => onCutRace(id) });
    }
  }
  if (!compact || !id) actions.push({ label: id ? 'Ready Races to watch board' : 'Ready Races to watch', run: () => onCue({ kind: 'shot', shot: { kind: 'board', board: 'watchlist' } }) });
  return actions;
}

type InboxProps = {
  game: Game; year: number; station: string;
  entries: InboxEntry[];
  onRead: (ids: string[], read: boolean) => void;
  onCue: (action: CueAction) => void;
  onSkip: (feedIds: string[]) => void;
  onPin?: (contestId: string) => void;
  onCutRace?: (contestId: string) => void;
  cuedIds?: Set<string>;
  compact?: boolean;
  limit?: number;
  heldCloseT?: number | null;
  headerControls?: ReactNode;
};

function inboxRaceName(game: Game, id: string): string {
  const contest = game.byId.get(id);
  return contest ? broadcasterRaceTag(contest) : id;
}

function nominationCandidateName(game: Game, party: 'D' | 'R', index: number): string {
  return game.scenario.cycleSeason?.rosters[party][index]?.name ?? 'A candidate';
}

export function inboxHeadline(entry: InboxEntry, game: Game, year: number): string {
  if (entry.event) return entry.event.headline;
  const item = entry.feed;
  if (item?.kind === 'closing') return `Polls close at ${clockParts(item.closeT, year).time}`;
  if (item?.kind === 'night') return `Primary night · ${item.date}`;
  if (item?.kind === 'nomination') return `${nominationCandidateName(game, item.party, item.index)} clinches the ${primaryPartyName(item.party)} nomination`;
  if (item?.kind === 'call') return `${inboxRaceName(game, item.contestId)} · Desk projects ${game.byId.get(item.contestId)?.cands[item.cand]?.name ?? 'a winner'}`;
  return item && 'contestId' in item ? inboxRaceName(game, item.contestId) : 'Notification';
}

function alertKind(entry: InboxEntry, game: Game, watch: ReadonlySet<string>) {
  const item = entry.feed ?? entry.event;
  if (!item) return null;
  if ('contestId' in item && item.contestId && game.byId.get(item.contestId)?.kind === 'HOU'
      && !watch.has(item.contestId) && !game.starred.has(item.contestId)) return null;
  switch (item.kind) {
    case 'closing': case 'call': case 'control': case 'flip': case 'deskFlag': return item.kind;
    default: return null;
  }
}

type Alert = { id: string; kind: NonNullable<ReturnType<typeof alertKind>>; expires: number };

export function BroadcasterAlerts({ entries, allEntries, game, year, watch, onRead, chime, ...actions }: Pick<InboxProps,
  'entries' | 'game' | 'year' | 'onRead' | 'onCue' | 'onSkip' | 'heldCloseT'> & { allEntries: InboxEntry[]; watch: ReadonlySet<string>; chime?: () => void }) {
  const seen = useRef(new Set<string>());
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const active = new Map(entries.filter(entry => !entry.read &&
    (!entry.done || (entry.feed?.kind === 'closing' && entry.feed.status === 'missed'))).map(entry => [entry.id, entry]));

  useEffect(() => {
    const fresh: Alert[] = [];
    const now = Date.now();
    for (const entry of [...allEntries].sort((a, b) => b.t - a.t)) {
      if (seen.current.has(entry.id)) continue;
      seen.current.add(entry.id);
      if (!active.has(entry.id)) continue;
      const kind = alertKind(entry, game, watch);
      if (kind) fresh.push({ id: entry.id, kind, expires: kind === 'closing' ? Infinity : now + 12_000 });
    }
    if (!fresh.length) return;
    chime?.();
    setAlerts(current => [...fresh, ...current.filter(alert => active.has(alert.id))]
      .sort((a, b) => Number(b.kind === 'closing') - Number(a.kind === 'closing')).slice(0, 3));
  }, [allEntries, active, watch, chime, game]);

  useEffect(() => {
    const next = Math.min(...alerts.map(alert => alert.expires));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setAlerts(current => current.filter(alert => alert.expires > Date.now())), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [alerts]);

  const dismiss = (id: string) => setAlerts(current => current.filter(alert => alert.id !== id));
  const visible = alerts.filter(alert => active.has(alert.id));
  return visible.length > 0 && <section className="bcr-alerts" aria-label="Important updates">
    {visible.map(({ id, kind }) => {
      const entry = active.get(id)!;
      const options = inboxActions(entry, { game, ...actions });
      const ready = options.find(action => action.primary) ?? options[0];
      const headline = inboxHeadline(entry, game, year);
      return <div key={id} className={`bcr-alert is-${kind}`}>
        <b role="status">{headline}</b>
        {ready && <button type="button" disabled={ready.disabled} onClick={() => { ready.run(); onRead([id], true); dismiss(id); }}>{ready.label}</button>}
        <button type="button" aria-label={`Dismiss ${headline}`} onClick={() => dismiss(id)}>×</button>
      </div>;
    })}
  </section>;
}

export function inboxActions(e: InboxEntry, props: Pick<InboxProps, 'game' | 'onCue' | 'onSkip' | 'onPin' | 'onCutRace' | 'heldCloseT'>, compact = false, batchIds: ReadonlySet<string> = new Set()): InboxAction[] {
  if (e.feed?.kind === 'closing') { if (e.feed.status !== 'new' && e.feed.status !== 'missed') return []; }
  else if (e.done || (e.feed && e.feed.status !== 'new')) return [];
  const cue = props.onCue;
  const overlay = (label: string, data: OverlaySpec) => cue({ kind: 'overlay', overlay: data, label });
  const raceName = (id: string) => {
    const contest = props.game.byId.get(id);
    return contest ? broadcasterRaceTag(contest) : id;
  };
  const f = e.feed;
  const event = e.event;
  const id = f && 'contestId' in f ? f.contestId : event?.contestId;
  let actions: InboxAction[] = [];
  if (f?.kind === 'call') {
    const title = `PROJECTION · ${raceName(f.contestId)}`;
    actions.push({ label: 'Ready projection', primary: true, run: () => overlay(title, { kind: 'calls', feedIds: [f.id], method: 'graphic', style: 'cutscene' }) });
    actions.push({ label: 'Ready banner', run: () => overlay(`BANNER · ${raceName(f.contestId)}`, { kind: 'calls', feedIds: [f.id], method: 'banner' }) });
    if (!compact) {
      actions.push({ label: 'Ready crawl line', run: () => overlay(`CRAWL · ${raceName(f.contestId)}`, { kind: 'calls', feedIds: [f.id], method: 'crawl' }) });
      actions.push({ label: 'Ready lower third', run: () => cue({ kind: 'lowerThird', spec: { kind: 'race', contestId: f.contestId } }) });
      actions.push({ label: 'Ready race', run: () => cue({ kind: 'shot', shot: { kind: 'race', contestId: f.contestId } }) });
      if (props.onPin) actions.push({ label: 'Pin race', run: () => props.onPin!(f.contestId) });
    }
    if (f.tier === 'HOU' && !compact) actions.push({ label: `Ready ${batchIds.size || 'N'} as one card`, disabled: !batchIds.size, run: () => { const ids = [...batchIds]; if (ids.length) overlay(`BATCH · ${ids.length} HOUSE PROJECTIONS`, { kind: 'calls', feedIds: ids, method: 'batch' }); } });
    actions.push({ label: 'Skip', run: () => props.onSkip([f.id]) });
  } else if (f?.kind === 'retraction' && f.pulled) {
    actions.push({ label: 'Ready correction', primary: true, run: () => overlay(`CORRECTION · ${raceName(f.contestId)}`, { kind: 'correction', feedId: f.id, method: 'graphic' }) });
    actions.push({ label: 'Ready correction (crawl only)', run: () => overlay(`CORRECTION CRAWL · ${raceName(f.contestId)}`, { kind: 'correction', feedId: f.id, method: 'crawl' }) });
  } else if (f?.kind === 'closing') {
    const ready = pollClosingCue(f.closeT, props.game.t, props.heldCloseT ?? null);
    actions.push({ label: pollClosingReadyLabel(ready.overlay.mode), primary: true, run: () => cue(ready) });
    actions.push({ label: 'Ready Just closed board', run: () => cue({ kind: 'shot', shot: { kind: 'board', board: 'justClosed', closeT: f.closeT } }) });
    if (!e.done) actions.push({ label: 'Skip', run: () => props.onSkip([f.id]) });
  } else if (f?.kind === 'night') {
    actions.push({ label: 'Ready night card', primary: true, run: () => cue(nightCue(f.date, f.id)) });
    actions.push({ label: 'Skip', run: () => props.onSkip([f.id]) });
  } else if (f?.kind === 'nomination') {
    actions.push({ label: 'Ready nomination graphic', primary: true, run: () => cue(nominationCue(f.party, f.index, f.id)) });
    actions.push({ label: 'Skip', run: () => props.onSkip([f.id]) });
  } else if (f?.kind === 'rival' || f?.kind === 'tooClose') {
    actions.push({ label: 'Ready banner', primary: true, run: () => overlay(`RACE ALERT · ${raceName(f.contestId)}`, { kind: 'alert', feedId: f.id }) });
    if (!compact) {
      actions.push({ label: 'Ready race', run: () => cue({ kind: 'shot', shot: { kind: 'race', contestId: f.contestId } }) });
      actions.push({ label: 'Ready lower third', run: () => cue({ kind: 'lowerThird', spec: { kind: 'race', contestId: f.contestId } }) });
    }
    actions.push({ label: 'Dismiss', run: () => props.onSkip([f.id]) });
  } else if (event?.kind === 'deskFlag') {
    actions = deskFlagActions(id, compact, props);
  } else if (event) {
    actions.push({ label: 'Ready card', primary: true, run: () => overlay(`EVENT · ${event.headline}`, { kind: 'event', eventId: event.id }) });
    const tone = event.kind === 'flip' || event.kind === 'control' ? 'first' : event.kind === 'upset' || event.kind === 'leadChange' || event.kind === 'voteDrop' ? 'close' : 'rival';
    actions.push({ label: 'Ready banner', run: () => cue({ kind: 'banner', spec: { tag: event.headline, text: event.detail, tone } }) });
    if (!compact && id) {
      actions.push({ label: 'Ready race', run: () => cue({ kind: 'shot', shot: { kind: 'race', contestId: id } }) });
      actions.push({ label: 'Ready lower third', run: () => cue({ kind: 'lowerThird', spec: { kind: 'race', contestId: id } }) });
      if (props.onPin) actions.push({ label: 'Pin race', run: () => props.onPin!(id) });
    }
    if (!compact && event.state) actions.push({ label: 'Ready state roundup', run: () => cue({ kind: 'shot', shot: { kind: 'board', board: 'stateRoundup', state: event.state } }) });
  }
  return actions;
}

const UNREAD_KEY = 'decision-desk:broadcaster:unread-only';

export function BroadcasterInbox(props: InboxProps): ReactElement {
  const [channel, setChannel] = useState<FeedChannel | 'all'>('all');
  // The inbox is rebuilt on every view switch, so the choice is kept outside it.
  const [unreadOnly, setUnreadOnly] = useState(() => { try { return localStorage.getItem(UNREAD_KEY) === 'on'; } catch { return false; } });
  const toggleUnread = (on: boolean) => { setUnreadOnly(on); try { localStorage.setItem(UNREAD_KEY, on ? 'on' : 'off'); } catch { /* session only */ } };
  const [expanded, setExpanded] = useState<string | null>(null);
  const [batchIds, setBatchIds] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ id: string; top?: number; bottom?: number; left: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (!(event.target as HTMLElement).closest('.bix-menu-wrap')) setMenu(null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(null); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', key); };
  }, [menu]);
  const ordered = useMemo(() => [...props.entries].sort((a, b) => b.t - a.t), [props.entries]);
  const counts = (ch: FeedChannel | 'all') => ordered.filter(e => !e.read && (ch === 'all' || channelOf(e) === ch)).length;
  const visible = ordered.filter(e => (channel === 'all' || channelOf(e) === channel) && (!unreadOnly || !e.read));
  const entries = props.compact ? visible.filter(e => !e.read).slice(0, props.limit ?? 4) : visible.slice(0, props.limit);
  const entryId = (e: InboxEntry) => e.feed?.id ?? e.event?.id ?? e.id;
  const isDone = (e: InboxEntry) => e.done || (!!e.feed && e.feed.status !== 'new');
  const raceName = (id: string | undefined) => id ? (props.game.byId.get(id) ? broadcasterRaceTag(props.game.byId.get(id)!) : id) : '';
  const headline = (e: InboxEntry) => {
    if (e.event) return e.event.headline;
    const f = e.feed;
    if (f?.kind === 'night') return `Primary night · ${f.date}`;
    if (f?.kind === 'nomination') return `${nominationCandidateName(props.game, f.party, f.index)} clinches the ${primaryPartyName(f.party)} nomination`;
    return f && 'contestId' in f ? raceName(f.contestId) : f?.kind === 'closing' ? `Polls close at ${clockParts(f.closeT, props.year).time}` : 'Notification';
  };
  const detail = (e: InboxEntry) => {
    if (e.event) return e.event.detail;
    const f = e.feed;
    if (!f) return '';
    if (f.kind === 'call') return `Desk projects ${props.game.byId.get(f.contestId)?.cands[f.cand]?.name ?? 'a winner'}${f.first ? ' · FIRST' : ''}`;
    if (f.kind === 'retraction') return f.pulled ? 'The desk pulled a call you already aired.' : 'The desk pulled a call before it reached air. Nothing to correct.';
    if (f.kind === 'closing') return f.states.map(s => s.stateName).slice(0, 6).join(', ') + (f.states.length > 6 ? ` +${f.states.length - 6} more` : '');
    if (f.kind === 'night') return primaryNights(props.game).find(night => night.date === f.date)?.states.join(', ') ?? '';
    if (f.kind === 'nomination') return `The ${primaryPartyName(f.party)} nomination is decided.`;
    if (f.kind === 'rival') return `${f.network} called ${raceName(f.contestId)} for ${props.game.byId.get(f.contestId)?.cands[f.cand]?.name ?? 'a candidate'}.`;
    if (f.kind === 'tooClose') return `The desk says ${raceName(f.contestId)} is too close to call.`;
    return '';
  };
  const isCued = (e: InboxEntry) => props.cuedIds?.has(e.id) || (!!e.feed && props.cuedIds?.has(e.feed.id));
  const toggleMenu = (id: string, button: HTMLButtonElement) => {
    if (menu?.id === id) { setMenu(null); return; }
    const box = button.getBoundingClientRect();
    const above = window.innerHeight - box.bottom < 288 && box.top > window.innerHeight - box.bottom;
    setMenu({ id, left: Math.max(8, Math.min(box.right - 180, window.innerWidth - 196)),
      ...(above ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }) });
  };
  const buttons = (e: InboxEntry, compact = false) => {
    const actions = inboxActions(e, props, compact, batchIds);
    const primary = actions.find(a => a.primary) ?? actions[0];
    const secondary = actions.filter(a => a !== primary);
    if (!primary) return null;
    return <div className="bix-actions">
      <button type="button" className="bix-primary" disabled={primary.disabled} onClick={() => { primary.run(); props.onRead([entryId(e)], true); }}>{primary.label}</button>
      {secondary.length > 0 && <span className="bix-menu-wrap">
        <button type="button" aria-label="More actions" aria-expanded={menu?.id === e.id} onClick={ev => toggleMenu(e.id, ev.currentTarget)}>⋯</button>
        <span className="bix-popover" role="menu" hidden={menu?.id !== e.id}
          style={menu?.id === e.id ? { top: menu.top, bottom: menu.bottom, left: menu.left } : undefined}>
          {secondary.map(a => <button key={a.label} type="button" role="menuitem" disabled={a.disabled} onClick={() => { a.run(); setMenu(null); }}>{a.label}</button>)}
        </span>
      </span>}
    </div>;
  };
  const channels: (FeedChannel | 'all')[] = ['all', 'desk', 'events', 'votes', 'rivals', 'polls'];
  const label = (c: FeedChannel | 'all') => c === 'all' ? 'All' : c[0].toUpperCase() + c.slice(1);
  return <section className={'bix-inbox' + (props.compact ? ' bix-compact' : '')} aria-label="What's happening">
    {!props.compact && <header className="bix-header"><h2>What's happening</h2>{props.headerControls}<button type="button" onClick={() => props.onRead(ordered.map(entryId), true)}>Mark all read</button></header>}
    {!props.compact && <><nav className="bix-tabs" aria-label="Notification channels">{channels.map(ch => <button key={ch} type="button" aria-pressed={channel === ch} onClick={() => setChannel(ch)}>{label(ch)} <span>{counts(ch)}</span></button>)}</nav><label className="bix-unread"><input type="checkbox" checked={unreadOnly} onChange={e => toggleUnread(e.target.checked)} />Unread only</label></>}
    <ul className="bix-list" onScroll={() => { if (menu) setMenu(null); }}>{entries.map(e => {
      const ch = channelOf(e);
      const id = entryId(e);
      const done = isDone(e);
      const open = expanded === e.id;
      const multiHouse = !!e.feed && e.feed.kind === 'call' && e.feed.tier === 'HOU' && !done;
      return <li key={e.id} className={'bix-entry bix-' + ch + (!e.read ? ' is-unread' : '') + (done ? ' is-done' : '')}>
        <div className="bix-row">
          {!e.read && <span className="bix-dot" aria-label="Unread" />}
          <span className={'bix-chip bix-chip-' + ch}>{label(ch)}</span>
          <time>{clockParts(e.feed?.kind === 'closing' ? e.feed.closeT : e.t, props.year).time}</time>
          {isCued(e) && <span className="bix-cued">Ready</span>}
          {done && <span className="bix-outcome">{e.feed?.status === 'aired' ? `Aired · ${e.feed.method ?? ''}` : e.feed?.kind === 'closing' && e.feed.status === 'missed' ? 'Replay' : e.feed?.kind === 'closing' && e.feed.status === 'skipped' ? 'Played through' : e.feed?.status ?? 'Done'}</span>}
          <button type="button" className="bix-summary" aria-expanded={open} onClick={() => { if (!e.read) props.onRead([id], true); setExpanded(open ? null : e.id); }}><b>{headline(e)}</b><span>{detail(e)}</span></button>
        </div>
        {buttons(e, props.compact)}
        <div className="bix-expanded" hidden={!open}>{multiHouse && <label className="bix-select"><input type="checkbox" checked={batchIds.has(e.feed!.id)} onChange={ev => setBatchIds(prev => { const next = new Set(prev); if (ev.target.checked) next.add(e.feed!.id); else next.delete(e.feed!.id); return next; })} />Select House call for batch</label>}</div>
      </li>;
    })}</ul>
    {!entries.length && <p className="bix-empty">No notifications in this channel.</p>}
  </section>;
}

function channelOf(entry: InboxEntry): FeedChannel {
  if (entry.event) return eventChannel(entry.event.kind);
  if (!entry.feed) return entry.channel;
  if (entry.feed.kind === 'call' || entry.feed.kind === 'retraction' || entry.feed.kind === 'nomination') return 'desk';
  if (entry.feed.kind === 'closing' || entry.feed.kind === 'night') return 'polls';
  return 'rivals';
}
