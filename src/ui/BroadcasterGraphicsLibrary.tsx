import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Game } from '../sim/engine';
import { LiveSidebar } from './LiveSidebar';
import type { RaceStatusFor } from './RaceListStatus';
import { ShotContext } from './BroadcasterParts';
import { PollClosingsPanel } from './PollClosingsPanel';
import { BOARD_LABEL, RACE_BOARDS, BOARD_OFFICE_LABEL, boardLabel, type BoardKind, type Chamber } from './broadcast-graphics-types';
import { statewide } from './swing-data';
import { slotLabel } from './broadcaster-autofeed';
import { airableShot, boardOffered } from './broadcast-graphics';
import { delegateCountLabel, pollClosingCue, pollClosingReadyLabel } from './broadcaster-cue';
import { sameEntry, shelfLabel } from './broadcaster-shelf';
import type { AutoFeedSource, BannerSpec, CueAction, FeedSlot, LowerThirdSpec, ShelfEntry, ShelfItem, Shot } from './broadcaster-types';
import { rotationViews } from './observer-director';
import { pickSpotlight } from './observer-rundown';

type Filter = typeof FILTERS[number];
type Graphic = Omit<ShelfItem, 'id'>;
type LibraryProps = {
  game: Game;
  shelf: ShelfItem[];
  onTogglePin: (item: Graphic) => void;
  /** Graphics cannot write the producer's pins lane in a crew room. */
  canPin?: boolean;
  marks?: Record<string, Partial<Record<string, number>>>;
  deskWatch?: ReadonlySet<string>;
  onHideDeskRace?: (id: string) => void;
  markReason?: (contestId: string, mark: string) => string;
  statusFor?: RaceStatusFor;
} & (
  | { mode: 'cue'; onCue: (action: CueAction) => void; program?: Shot; cued?: { shot: Shot | null; lowerThird: LowerThirdSpec | null }; heldCloseT: number | null; cuedCloseTs?: number[];
      initialFilter?: Filter; crawl?: ReactNode; onReadyBanner?: (spec: BannerSpec) => void;
      /** With `onEdit` the auto feed sits above every filter (the Graphics view); without it, among the full screens. */
      autoSource?: { available: boolean; ready: boolean; onAir: boolean; onReady: () => void; onEdit?: () => void };
    }
  | { mode: 'autofeed'; onAddToFeed: (source: AutoFeedSource) => void }
);

const FILTERS = ['★ Pinned', 'Full screen', 'Races', 'Lower thirds', 'Banners', 'Poll closings'] as const;
const CHAMBERS = [
  { view: 'president', label: 'President', chamber: 'PRES' },
  { view: 'senate', label: 'Senate', chamber: 'SEN' },
  { view: 'governors', label: 'Governors', chamber: 'GOV' },
  { view: 'house', label: 'House', chamber: 'HOU' },
] as const;
const BOARDS = Object.keys(BOARD_LABEL) as BoardKind[];
const FILTERABLE_BOARDS = new Set<BoardKind>(['watchlist', 'closest', 'pickups']);
const SLOTS: FeedSlot[] = ['closest', 'latestCall', 'justClosed', 'random'];
const BANNER_TAGS: { tag: string; tone: BannerSpec['tone'] }[] = [
  { tag: 'BREAKING NEWS', tone: 'first' },
  { tag: 'JUST IN', tone: 'rival' },
  { tag: 'DECISION DESK', tone: 'close' },
  { tag: 'KEY RACE ALERT', tone: 'first' },
];
const shotGraphic = (label: string, shot: Shot): Graphic => ({ label, entry: { kind: 'shot', shot } });
const lowerGraphic = (label: string, spec: LowerThirdSpec): Graphic => ({ label, entry: { kind: 'lowerThird', spec } });

function category(entry: ShelfEntry) {
  switch (entry.kind) {
    case 'shot': return entry.shot.kind === 'race' ? 'Races' : 'Full screen';
    case 'slot': case 'autofeed': return 'Full screen';
    case 'lowerThird': return 'Lower thirds';
    case 'banner': return 'Banners';
    case 'pollClosing': return 'Poll closings';
  }
}

export function activateGraphic(props: (Pick<Extract<LibraryProps, { mode: 'cue' }>, 'mode' | 'onCue' | 'game' | 'heldCloseT'> & { onReadyAuto?: () => void })
  | Pick<Extract<LibraryProps, { mode: 'autofeed' }>, 'mode' | 'onAddToFeed'>, entry: ShelfEntry): void {
  if (props.mode === 'autofeed') {
    if (entry.kind === 'shot' || entry.kind === 'slot') props.onAddToFeed(entry);
  } else if (entry.kind === 'autofeed') {
    props.onReadyAuto?.();
  } else if (entry.kind === 'pollClosing') {
    props.onCue(pollClosingCue(entry.closeT, props.game.t, props.heldCloseT));
  } else if (entry.kind !== 'slot' && (entry.kind !== 'shot' || airableShot(entry.shot, props.game) !== null)) {
    props.onCue(entry);
  }
}

export function BroadcasterGraphicsLibrary(props: LibraryProps) {
  const { game, shelf, onTogglePin, canPin = true } = props;
  const cueMode = props.mode === 'cue';
  const [filter, setFilter] = useState<Filter>(props.mode === 'cue' ? props.initialFilter ?? 'Full screen' : 'Full screen');
  const [query, setQuery] = useState('');
  const [selectedRace, setSelectedRace] = useState<string | null>(null);
  const [countyId, setCountyId] = useState('');
  const countyRace = game.contests.find(c => c.id === countyId) ?? game.contests[0];
  const [selectedState, setSelectedState] = useState('');
  const [boardOffices, setBoardOffices] = useState<Partial<Record<BoardKind, Chamber | ''>>>({});
  const [bannerTag, setBannerTag] = useState(BANNER_TAGS[0].tag);
  const [bannerText, setBannerText] = useState('');
  const results = useRef<HTMLDivElement>(null);
  const states = useMemo(() => [...new Map(game.contests.map(c => [c.state, c.stateName]))]
    .sort((a, b) => a[1].localeCompare(b[1])), [game]);
  // No state picked means Random: the state roundup picks one (see resolveRoundupShot).
  const state = selectedState || undefined;
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const show = (label: typeof FILTERS[number]) => filter === label;
  const scrollToTop = () => results.current?.scrollTo(0, 0);
  const pins = shelf.filter(({ entry }) => cueMode ? entry.kind !== 'slot' : entry.kind === 'shot' || entry.kind === 'slot');
  const isPinned = (entry: ShelfEntry) => pins.some(item => sameEntry(item.entry, entry));
  const raceName = (id: string) => game.byId.get(id)?.title ?? id;
  const roundUpName = (code?: string) => states.find(([id]) => id === code)?.[1] ?? code;
  const searchText = ({ entry, label }: Graphic) => {
    if (entry.kind === 'shot' && entry.shot.kind === 'race') return `${label} ${raceName(entry.shot.contestId)} ${entry.shot.contestId}`;
    if (entry.kind === 'shot' && entry.shot.kind === 'house-state') return `${label} ${roundUpName(entry.shot.state) ?? entry.shot.state}`;
    if (entry.kind === 'shot' && entry.shot.kind === 'board') return `${label} ${boardLabel(entry.shot.board, entry.shot.office)} ${roundUpName(entry.shot.state) ?? ''}`;
    if (entry.kind === 'banner') return `${label} ${entry.spec.tag} ${entry.spec.text}`;
    if (entry.kind === 'lowerThird' && entry.spec.kind === 'race') return `${label} ${raceName(entry.spec.contestId)}`;
    return label;
  };
  const matchesGraphic = (item: Graphic) => matches(`${searchText(item)} ${category(item.entry)}`);
  const pinButton = (item: Graphic, disabled = false) => {
    if (!canPin) return null;
    const pinned = isPinned(item.entry);
    const label = `${pinned ? 'Unpin' : 'Pin'} ${item.label}`;
    return <button type="button" className="bsb-pin" aria-label={label} title={label} aria-pressed={pinned} disabled={disabled}
      onClick={() => onTogglePin(item)}>{pinned ? '★' : '☆'}</button>;
  };
  const tile = (item: Graphic, key = item.label, picker?: ReactNode) => {
    const { entry, label } = item;
    if (entry.kind === 'autofeed') return props.mode === 'cue' && props.autoSource ? autoItem(props.autoSource, key) : null;
    const closingAction = props.mode === 'cue' && entry.kind === 'pollClosing'
      ? pollClosingReadyLabel(pollClosingCue(entry.closeT, game.t, props.heldCloseT).overlay.mode) : null;
    const cued = cueMode && (entry.kind === 'shot' ? props.cued?.shot && sameEntry(entry, { kind: 'shot', shot: props.cued.shot })
      : entry.kind === 'lowerThird' && props.cued?.lowerThird && sameEntry(entry, { kind: 'lowerThird', spec: props.cued.lowerThird }));
    const onProgram = cueMode && entry.kind === 'shot' && props.program && sameEntry(entry, { kind: 'shot', shot: props.program });
    const detail = entry.kind === 'slot' ? 'Smart slot' : entry.kind === 'banner' ? entry.spec.text
      : entry.kind === 'shot' && (entry.shot.kind === 'board' || entry.shot.kind === 'house-state') && entry.shot.state ? roundUpName(entry.shot.state) : category(entry);
    return <div className="bsb-item" key={key}>
      <button type="button" className={`bsb-tile${cued ? ' is-cued' : ''}${onProgram ? ' is-program' : ''}`}
        aria-pressed={cueMode ? !!cued : undefined} title={`${cueMode ? 'Ready' : 'Add'} ${label}`}
        onClick={() => activateGraphic(props, entry)}><span>{label}</span>{closingAction ? <small>{closingAction}</small> : detail && detail !== label && <small>{detail}</small>}</button>
      {pinButton(item)}
      {picker}
    </div>;
  };
  const pinned = pins.filter(matchesGraphic);
  const available = matchesGraphic;
  const views = rotationViews(game);
  const chambers = CHAMBERS.filter(({ view }) => views.includes(view));
  const isPrimary = game.contests.some(c => c.primary);
  const delegateShots: Shot[] = isPrimary ? [
    { kind: 'primary', view: 'delegates' },
    ...(game.scenario.cycleSeason?.parties ?? []).map(party => ({ kind: 'primary', view: 'delegates', party }) as const),
  ] : [];
  const delegateGraphics: Graphic[] = delegateShots.map(shot => shotGraphic(delegateCountLabel(shot.kind === 'primary' ? shot.party : undefined), shot));
  const houseStates = states.filter(([code]) => game.contests.some(contest => contest.kind === 'HOU' && contest.state === code));
  const houseState = houseStates.find(([code]) => code === selectedState)?.[0] ?? houseStates[0]?.[0];
  const houseStateGraphic = houseState ? shotGraphic(`${roundUpName(houseState)} House districts`, { kind: 'house-state', state: houseState }) : null;
  const fullScreen = [
    ...(isPrimary ? delegateGraphics : chambers.map(({ view, label }) => shotGraphic(label, { kind: 'chamber', view }) as Graphic)),
    ...(game.scenario.modes.hou && houseStateGraphic ? [houseStateGraphic] : []),
    ...BOARDS.filter(board => boardOffered(board, game)).map(board => {
      const race = board === 'swingCounties' && countyRace && !statewide(countyRace) ? game.contests.find(statewide) : countyRace;
      if (RACE_BOARDS.has(board) && race) return shotGraphic(
        BOARD_LABEL[board], { kind: 'board', board, contestId: race.id });
      const office = boardOffices[board] || undefined;
      return shotGraphic(boardLabel(board, office), {
        kind: 'board', board,
        ...(office ? { office } : {}),
        ...(board === 'stateRoundup' && state ? { state } : {}),
      });
    }),
    ...(!cueMode ? SLOTS.map(slot => ({ label: slotLabel(slot), entry: { kind: 'slot', slot } }) satisfies Graphic) : []),
  ].filter(available);
  const auto = props.mode === 'cue' ? props.autoSource : undefined;
  const autoBar = auto?.onEdit ? auto : null;
  const autoSource = auto && !autoBar && matches('Auto feed') ? auto : null;
  const autoTile = (source: NonNullable<typeof auto>) => <button type="button" className={`bsb-tile${source.ready ? ' is-cued' : ''}${source.onAir ? ' is-program' : ''}`}
    aria-pressed={source.ready} disabled={!source.available} onClick={source.onReady}>
    <span>Auto feed</span>{!source.available && <small>Loop is empty</small>}
  </button>;
  const autoItem = (source: NonNullable<typeof auto>, key?: string) => <div className="bsb-item" key={key}>
    {autoTile(source)}
    {pinButton({ label: 'Auto feed', entry: { kind: 'autofeed' } })}
  </div>;
  const lowerThirds: Graphic[] = [];
  if (cueMode && show('Lower thirds')) {
    lowerThirds.push(lowerGraphic('Auto loop', { kind: 'auto' }), lowerGraphic('Off', { kind: 'off' }));
    if (isPrimary) lowerThirds.push(...delegateGraphics);
    else lowerThirds.push(...CHAMBERS.map(({ label, chamber }) => lowerGraphic(`${label} balance`, { kind: 'balance', chamber })));
    if (props.program?.kind === 'race') lowerThirds.push(lowerGraphic('Race on air', { kind: 'race', contestId: props.program.contestId }));
    const winners = [...game.calls.values()].filter(call => call.verdict !== 'retracted').sort((a, b) => b.t - a.t).slice(0, 3);
    lowerThirds.push(...winners.map(({ contestId }) => lowerGraphic(`Winner · ${raceName(contestId)}`, { kind: 'race', contestId })));
    lowerThirds.push(...pickSpotlight(game, new Set(), 3).map(({ contestId }) => lowerGraphic(`Spotlight · ${raceName(contestId)}`, { kind: 'race', contestId })));
  }
  const tag = BANNER_TAGS.find(item => item.tag === bannerTag) ?? BANNER_TAGS[0];
  const banner: Graphic = { label: `${tag.tag} · ${bannerText.trim()}`, entry: { kind: 'banner', spec: { ...tag, text: bannerText.trim() } } };
  const showComposer = !needle || matches('Banner composer') || matchesGraphic(banner);
  const savedBanners = filter === 'Banners' ? pinned.filter(item => item.entry.kind === 'banner') : [];
  const visibleLowerThirds = lowerThirds.filter(available);
  const closingGraphic = (closeT: number): Graphic => {
    const entry: ShelfEntry = { kind: 'pollClosing', closeT };
    return { label: shelfLabel(entry, () => ''), entry };
  };

  return <section className="bsb" aria-label="Graphics library">
    <header className="bsb-head">
      <div><h2>Graphics</h2>{!cueMode && <span>Add to loop</span>}</div>
      <input type="search" aria-label="Search graphics" placeholder="Search graphics" value={query} onChange={event => {
        setQuery(event.target.value);
        scrollToTop();
      }} />
      <div className="bsb-filters" role="group" aria-label="Graphic filters">
        {FILTERS.filter(label => cueMode || label === '★ Pinned' || label === 'Full screen' || label === 'Races')
          .map(label => <button key={label} type="button" aria-pressed={filter === label} onClick={() => {
            setFilter(label);
            scrollToTop();
          }}>{label}</button>)}
      </div>
    </header>
    {autoBar && <div className="bsb-auto">
      {autoItem(autoBar)}
      <button type="button" className="btn" onClick={autoBar.onEdit}>Edit loop</button>
    </div>}
    <div ref={results} className="bsb-content">
      {show('★ Pinned') && (pinned.length > 0 || filter === '★ Pinned') && <section className="bsb-section">
        {pinned.length ? <div className="bsb-grid">{pinned.map(item => tile(item, item.id))}</div>
          : <p className="bsb-empty">{needle ? 'No pinned graphics match.' : 'No pinned graphics yet.'}</p>}
      </section>}
      {show('Full screen') && (fullScreen.length > 0 || filter === 'Full screen') && <section className="bsb-section">
        {fullScreen.length || autoSource ? <div className="bsb-grid">
          {autoSource && autoItem(autoSource)}
          {fullScreen.map(item => {
            const shot = item.entry.kind === 'shot' ? item.entry.shot : null;
            if (shot?.kind === 'house-state') return tile(item, 'house-state', <select aria-label="House state graphic" value={shot.state} onChange={event => setSelectedState(event.target.value)}>
              {houseStates.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>);
            if (shot?.kind !== 'board') return tile(item);
            const { board } = shot;
            const picker = RACE_BOARDS.has(board)
              ? <select aria-label={`${BOARD_LABEL[board]} race`} value={shot.contestId} onChange={event => setCountyId(event.target.value)}>
                {game.contests.filter(c => board !== 'swingCounties' || statewide(c)).map(c => <option key={c.id} value={c.id}>{c.title || c.label}</option>)}
              </select>
              : board === 'stateRoundup'
              ? <select aria-label="State roundup state" value={state ?? ''} onChange={event => setSelectedState(event.target.value)}>
                <option value="">Random state</option>
                {states.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
              : FILTERABLE_BOARDS.has(board) && <select aria-label={`${BOARD_LABEL[board]} office`} value={shot.office ?? ''} onChange={event => {
                const office = event.target.value as Chamber | '';
                setBoardOffices(current => ({ ...current, [board]: office }));
              }}>
                <option value="">All</option>
                {Object.entries(BOARD_OFFICE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>;
            return tile(item, board, picker);
          })}</div> : <p className="bsb-empty">No full-screen graphics match.</p>}
      </section>}
      {cueMode && show('Lower thirds') && (visibleLowerThirds.length > 0 || filter === 'Lower thirds') && <section className="bsb-section">
        {visibleLowerThirds.length ? <div className="bsb-grid">{visibleLowerThirds.map(item => tile(item))}</div>
          : <p className="bsb-empty">No lower thirds match.</p>}
      </section>}
      {cueMode && show('Banners') && (showComposer || filter === 'Banners') && <section className="bsb-section">
        {showComposer && <div className="bsb-banner-compose">
          <select aria-label="Banner tag" value={bannerTag} onChange={event => setBannerTag(event.target.value)}>{BANNER_TAGS.map(item => <option key={item.tag}>{item.tag}</option>)}</select>
          <input aria-label="Banner text" placeholder="Banner text" value={bannerText} maxLength={90} onChange={event => setBannerText(event.target.value)} />
          <button type="button" className="bsb-compose-cue" disabled={!bannerText.trim()} onClick={() => { if (banner.entry.kind !== 'banner') return; if (props.onReadyBanner) props.onReadyBanner(banner.entry.spec); else activateGraphic(props, banner.entry); setBannerText(''); }}>Ready</button>
          {pinButton(banner, !bannerText.trim())}
        </div>}
        {savedBanners.length > 0 && <div className="bsb-grid">{savedBanners.map(item => tile(item, item.id))}</div>}
        {!showComposer && !savedBanners.length && <p className="bsb-empty">No banners match.</p>}
        {!needle && props.crawl}
      </section>}
      {cueMode && show('Poll closings') && <PollClosingsPanel game={game} heldCloseT={props.heldCloseT} onCue={props.onCue} cuedCloseTs={props.cuedCloseTs}
        matches={(_closeT, description) => matches(description)}
        renderPin={canPin ? closeT => pinButton(closingGraphic(closeT)) : undefined} />}
      {show('Races') && <section className="bsb-section">
        <div className="bsb-race-list">
          <ShotContext game={game} shot={selectedRace ? { kind: 'race', contestId: selectedRace } : null} onSelect={id => {
            setSelectedRace(id);
            activateGraphic(props, { kind: 'shot', shot: { kind: 'race', contestId: id } });
          }}>
            <LiveSidebar reads persistKey={cueMode ? 'bcr:bin-races' : 'bcr:autofeed-races'} game={game} side="right"
              defaultStatus="all" search={needle} marks={props.marks} markReason={props.markReason} deskWatch={props.deskWatch} onHideDeskRace={props.onHideDeskRace} statusFor={props.statusFor}
              labels={{ called: 'Aired calls', marksGroup: 'Desk' }} renderRowAction={canPin ? contest => pinButton(shotGraphic(contest.title, { kind: 'race', contestId: contest.id })) : undefined} />
          </ShotContext>
        </div>
      </section>}
    </div>
  </section>;
}
