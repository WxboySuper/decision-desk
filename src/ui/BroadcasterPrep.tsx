import { RACE_BOARDS } from './broadcast-graphics-types';
import { useMemo, useState, type ReactElement } from 'react';
import type { Game } from '../sim/engine';
import type { BroadcastRole } from '../shared/broadcast';
import type { Contest } from '../sim/types';
import { fmtCloseHour, ratingLabel } from './format';
import { BOARD_LABEL, type BoardKind } from './broadcast-graphics-types';
import type { AutoFeedSource, AutoFeedState, ShelfEntry, ShelfItem, Shot } from './broadcaster-types';
import { addShelfItem, moveShelfItem, removeShelfItem, renameShelfItem, shelfLabel } from './broadcaster-shelf';
import { slotLabel } from './broadcaster-autofeed';
import { boardOffered } from './broadcast-graphics';
import { rotationViews } from './observer-director';
import { currentPrimaryNight, primaryNights } from './primary-schedule';
import { delegateCountLabel } from './broadcaster-cue';
import { TonightsNight } from './BroadcasterNightSettings';
import { RaceStatusAction, RaceStatusBadge, type RaceStatusFor } from './RaceListStatus';
import { raceReads } from './race-read';
import { RaceReadChips } from './RaceReadChips';
import type { DeskMarks } from './desk-marks';
import type { MarkKind } from './race-notes';
import { activeCall } from './common';

const CHAMBERS = [
  { chamber: 'PRES', view: 'president', label: 'President' },
  { chamber: 'SEN', view: 'senate', label: 'Senate' },
  { chamber: 'HOU', view: 'house', label: 'House' },
  { chamber: 'GOV', view: 'governors', label: 'Governors' },
] as const;
const BOARD_KINDS = Object.keys(BOARD_LABEL) as BoardKind[];
const isRoundup = (source: ShelfEntry | undefined) => source?.kind === 'shot' && source.shot.kind === 'board' && source.shot.board === 'stateRoundup';
const choiceKey = (entry: ShelfEntry) => isRoundup(entry) ? 'stateRoundup' : JSON.stringify(entry);

export function BroadcasterPrep(props: {
  game: Game; shelf: ShelfItem[]; onShelf: (next: ShelfItem[]) => void;
  deskWatch: readonly string[];
  onHideDeskRace?: (id: string) => void;
  statusFor?: RaceStatusFor;
  /** The desk's marks on each race, for the waiting labels in the race reads. */
  marks?: DeskMarks;
  autoFeed: AutoFeedState; onAddToFeed: (source: AutoFeedSource) => void; onOpenAutoFeed: () => void;
  onToggleWatch: (contestId: string) => void;
  live: boolean; onGoLive: () => void;
  roomRole?: BroadcastRole; onRestart?: () => void;
}): ReactElement {
  const [query, setQuery] = useState('');
  const reads = useMemo(() => raceReads(props.game.contests, props.game.t, {
    settled: c => !!activeCall(props.game, c) || !!props.game.deskCallFor(c.id),
    marks: c => Object.keys(props.marks?.[c.id] ?? {}) as MarkKind[],
    callThreshold: props.game.deskCallThreshold,
  }), [props.game, props.game.t, props.marks]);
  const [browse, setBrowse] = useState(false);
  const [pinChoice, setPinChoice] = useState('');
  const [feedChoice, setFeedChoice] = useState('');
  const [state, setState] = useState('');
  const isPrimarySeason = props.game.contests.some(c => c.primary);
  // Primary seasons list their primaries; general seasons list the general races, as before.
  const races = props.game.contests.filter(c => isPrimarySeason || !c.primary);
  const primaryPartyShots: Shot[] = isPrimarySeason ? [
    { kind: 'primary', view: 'delegates' },
    ...(props.game.scenario.cycleSeason?.parties ?? []).map(party => ({ kind: 'primary', view: 'delegates', party }) as const),
  ] : [];
  const nights = isPrimarySeason ? primaryNights(props.game) : [];
  const currentNight = currentPrimaryNight(nights);
  const currentNightIndex = currentNight ? nights.findIndex(night => night.date === currentNight.date) : 0;
  const upcomingNights = nights.slice(Math.max(0, currentNightIndex), Math.max(0, currentNightIndex) + 8);
  const needle = query.trim().toLowerCase();
  const matches = (race: Contest) => `${race.title} ${race.state} ${race.id}`.toLowerCase().includes(needle);
  const watched = races.filter(c => props.game.starred.has(c.id));
  const deskSet = new Set(props.deskWatch);
  const flagged = props.deskWatch.flatMap(id => {
    const contest = props.game.byId.get(id);
    return contest ? [contest] : [];
  });
  const remaining = races.filter(c => !props.game.starred.has(c.id) && !deskSet.has(c.id));
  const suggested = remaining.filter(c => c.rating === 'Toss-up' || c.rating === 'Lean')
    .sort((a, b) => Number(a.rating === 'Lean') - Number(b.rating === 'Lean') || a.closeT - b.closeT || a.title.localeCompare(b.title)).slice(0, 8);
  const raceLabel = (id: string) => props.game.byId.get(id)?.title ?? id;
  const shotLabel = (shot: Shot) => {
    if (shot.kind === 'race') return raceLabel(shot.contestId);
    if (shot.kind === 'chamber') return CHAMBERS.find(c => c.view === shot.view)?.label ?? shot.view;
    if (shot.kind === 'primary') return delegateCountLabel(shot.party);
    if (shot.kind === 'house-state') return `${props.game.contests.find(contest => contest.kind === 'HOU' && contest.state === shot.state)?.stateName ?? shot.state} House districts`;
    return BOARD_LABEL[shot.board] + (shot.state ? ` · ${shot.state}` : '');
  };
  const addPin = (entry: ShelfEntry, label = shelfLabel(entry, shotLabel)) => props.onShelf(addShelfItem(props.shelf, { label, entry }));
  const firstClose = races.reduce((min, c) => Math.min(min, c.closeT), Infinity);
  const views = rotationViews(props.game);
  const chambers = CHAMBERS.filter(c => views.includes(c.view));
  const states = [...new Map(races.map(c => [c.state, c.stateName]))].sort((a, b) => a[1].localeCompare(b[1]));
  // No state picked means Random: the roundup picks a state when it is cut (see resolveRoundupShot).
  const roundup = state || undefined;
  const shots = [
    ...chambers.map(c => ({ kind: 'chamber', view: c.view }) as const),
    ...BOARD_KINDS.filter(board => !RACE_BOARDS.has(board) && boardOffered(board, props.game)).map(board => ({ kind: 'board', board, ...(board === 'stateRoundup' && roundup ? { state: roundup } : {}) }) as const),
  ];
  const pins: ShelfEntry[] = [
    ...shots.map(shot => ({ kind: 'shot', shot }) as const),
    ...primaryPartyShots.map(shot => ({ kind: 'shot', shot }) as const),
    ...chambers.map(c => ({ kind: 'lowerThird', spec: { kind: 'balance', chamber: c.chamber } }) as const),
    { kind: 'lowerThird', spec: { kind: 'auto' } }, { kind: 'autofeed' },
  ];
  const feedChoices: AutoFeedSource[] = [
    ...watched.map(c => ({ kind: 'shot', shot: { kind: 'race', contestId: c.id } }) as const),
    ...shots.map(shot => ({ kind: 'shot', shot }) as const),
    ...primaryPartyShots.map(shot => ({ kind: 'shot', shot }) as const),
    { kind: 'slot', slot: 'closest' }, { kind: 'slot', slot: 'latestCall' }, { kind: 'slot', slot: 'justClosed' }, { kind: 'slot', slot: 'random' },
  ];
  const selectedPin = pins.find(entry => choiceKey(entry) === pinChoice);
  const selectedFeed = feedChoices.find(entry => choiceKey(entry) === feedChoice);
  const statePicker = <label>State roundup<select value={roundup ?? ''} onChange={e => setState(e.target.value)}><option value="">Random state</option>{states.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>;
  const group = (name: string, list: Contest[]) => {
    const visible = list.filter(matches);
    return visible.length > 0 && <section className="bpr-office">
      <h4>{name}</h4>
      {visible.map(c => {
        const watching = props.game.starred.has(c.id);
        const status = props.statusFor?.(c);
        const read = reads.get(c.id);
        // Same rule as the race list: the reads replace the desk status unless a call is out.
        const readsShown = !!read && read.chips.length > 0 && !(status && (status.key === 'called' || status.key === 'deskCalled'));
        return <article className="bpr-race" key={c.id}>
          <div className="bpr-race-main">
            <b>{c.title}</b><span>{deskSet.has(c.id) && !c.total ? "Pre-election: " : ""}{ratingLabel(c)} · closes {fmtCloseHour(c.closeT)}</span>
            {status && !readsShown && <RaceStatusBadge status={status} />}
            {readsShown && read && <span className="race-read-line"><RaceReadChips chips={read.chips} /></span>}
            <div className="bpr-race-actions">
              {status?.action && <RaceStatusAction action={status.action} />}
              <button type="button" className={`bpr-star${watching ? ' is-on' : ''}`} aria-pressed={watching}
                aria-label={`${watching ? 'Stop watching' : 'Watch'} ${c.title}`} onClick={() => props.onToggleWatch(c.id)}>{watching ? '★ Watching' : '☆ Watch'}</button>
              {deskSet.has(c.id) && props.onHideDeskRace && <button type="button" className="bpr-star" aria-label={`Hide ${c.title} from desk watchlist`} onClick={() => props.onHideDeskRace?.(c.id)}>×</button>}
            </div>
          </div>
          {watching && <details className="bpr-actions"><summary aria-label={`More actions for ${c.title}`}>⋯</summary>
            <button className="btn" type="button" onClick={() => addPin({ kind: 'shot', shot: { kind: 'race', contestId: c.id } })}>Pin race</button>
            <button className="btn" type="button" onClick={() => addPin({ kind: 'lowerThird', spec: { kind: 'race', contestId: c.id } }, `${c.title} lower third`)}>Pin lower third</button>
            <button className="btn" type="button" onClick={() => props.onAddToFeed({ kind: 'shot', shot: { kind: 'race', contestId: c.id } })}>Add to loop</button>
          </details>}
        </article>;
      })}
    </section>;
  };

  return <section className="bpr-root bcr-area" aria-label="Pre-show preparation">
    <header className="bpr-head">
      <div><h2>Prep</h2>{Number.isFinite(firstClose) && <p>First polls close at {fmtCloseHour(firstClose)}</p>}</div>
      {(!props.roomRole || props.roomRole === 'director') && <button type="button" className="btn primary bpr-go" onClick={props.onGoLive}>{props.live ? 'Back to Director' : 'Go on air'}</button>}
    </header>
    <TonightsNight game={props.game} live={props.live} roomRole={props.roomRole} onRestart={props.onRestart} />
    <div className="bpr-columns">
      <section className="bpr-panel bpr-races" aria-label="Watched races">
        <header><h3>Watched races</h3><input type="search" aria-label="Search races" placeholder="Search races or states" value={query} onChange={e => setQuery(e.target.value)} /></header>
        <div className="bpr-panel-body">
          {isPrimarySeason ? <section className="bpr-primary-calendar" aria-label="Primary calendar">
            <h4>Primary calendar</h4>
            {upcomingNights.length ? <ul className="bpr-calendar-list">{upcomingNights.map(night => {
              const status = night.done ? 'Done' : night.live ? 'Live · Tonight' : currentNight?.date === night.date ? 'Tonight' : '';
              return <li key={night.date} className="bpr-calendar-night">
                <b>{night.date}</b><span> · {night.states.length} {night.states.length === 1 ? 'state' : 'states'}: {night.states.join(', ')}</span>{status && <span> · {status}</span>}
              </li>;
            })}</ul> : <p className="bpr-empty">No primary nights scheduled.</p>}
            <div className="bpr-race-actions">
              {primaryPartyShots.map(shot => <button key={shotLabel(shot)} type="button" className="btn" onClick={() => addPin({ kind: 'shot', shot })}>Pin {shotLabel(shot)}</button>)}
            </div>
          </section> : <>
            {group('Watched by you', watched)}
            {group('The desk is watching', flagged)}
            {needle || browse ? group('Other races', remaining) : group('Suggested · toss-ups and leans', suggested)}
            {needle && !races.some(matches) && <p className="bpr-empty">No races match.</p>}
            {!needle && remaining.length > suggested.length && <button type="button" className="btn ghost" onClick={() => setBrowse(value => !value)}>{browse ? 'Show suggested races' : 'Browse all races'}</button>}
          </>}
        </div>
      </section>
      <section className="bpr-panel" aria-label="Pinned graphics">
        <header><h3>★ Pinned graphics</h3></header>
        <div className="bpr-panel-body">
          <div className="bpr-shelf-list">{props.shelf.map((item, index) => <article className="bpr-shelf-item" key={item.id}>
            <input aria-label={`Rename ${item.label}`} value={item.label} onChange={e => props.onShelf(renameShelfItem(props.shelf, item.id, e.target.value))} />
            <div><button type="button" className="btn" aria-label={`Move ${item.label} up`} disabled={!index} onClick={() => props.onShelf(moveShelfItem(props.shelf, item.id, -1))}>↑</button><button type="button" className="btn" aria-label={`Move ${item.label} down`} disabled={index === props.shelf.length - 1} onClick={() => props.onShelf(moveShelfItem(props.shelf, item.id, 1))}>↓</button><button type="button" className="btn ghost" aria-label={`Remove ${item.label}`} onClick={() => props.onShelf(removeShelfItem(props.shelf, item.id))}>×</button></div>
          </article>)}{!props.shelf.length && <p className="bpr-empty">No pinned graphics yet.</p>}</div>
          <form className="bpr-add" onSubmit={e => { e.preventDefault(); if (selectedPin) addPin(selectedPin); }}>
            <label>Graphic<select value={pinChoice} onChange={e => setPinChoice(e.target.value)}><option value="">Choose a graphic</option>{pins.map(entry => <option key={choiceKey(entry)} value={choiceKey(entry)}>{shelfLabel(entry, shotLabel)}</option>)}</select></label>
            {isRoundup(selectedPin) && statePicker}
            <button type="submit" className="btn" disabled={!selectedPin}>Pin graphic</button>
          </form>
        </div>
      </section>
      <section className="bpr-panel" aria-label="Auto feed loop">
        <header><h3>Auto feed loop</h3><button type="button" className="btn" onClick={props.onOpenAutoFeed}>Open Auto feed</button></header>
        <div className="bpr-panel-body">
          {props.autoFeed.items.length ? <ol className="bpr-feed-list">{props.autoFeed.items.map(item => <li key={item.id}>{item.source.kind === 'slot' ? slotLabel(item.source.slot) : shotLabel(item.source.shot)}</li>)}</ol> : <p className="bpr-empty">Your loop is empty.</p>}
          <form className="bpr-add" onSubmit={e => { e.preventDefault(); if (selectedFeed) props.onAddToFeed(selectedFeed); }}>
            <label>Loop item<select value={feedChoice} onChange={e => setFeedChoice(e.target.value)}><option value="">Choose a loop item</option>{feedChoices.map(source => <option key={choiceKey(source)} value={choiceKey(source)}>{source.kind === 'slot' ? slotLabel(source.slot) : shotLabel(source.shot)}</option>)}</select></label>
            {isRoundup(selectedFeed) && statePicker}
            <button type="submit" className="btn" disabled={!selectedFeed}>Add to loop</button>
          </form>
        </div>
      </section>
    </div>
  </section>;
}
