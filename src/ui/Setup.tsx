import { useState, type ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { AccountChip } from './AccountChip';
import { DeskMark } from './DeskMark';
import { CycleSetupFields, defaultCycleOptions } from './CycleSetupFields';
import { Segmented } from './SetupControls';
import { randomSeedString } from '../sim/rng';
import { normalizePresidentialNames, PRESIDENTIAL_NAME_LIMIT } from '../sim/candidate-names';
import type { Assist, DifficultyChoice, PlayMode, SetupOptions } from '../sim/types';
import { LAB_BUILD } from './lab';
import { DESKTOP_DOWNLOAD_URL, hasTauriShell } from './desktop';
import type { FriendsWay } from './friends';
import { WhatsNewLink } from './WhatsNew';

export const CREW_CYCLE_NOTE = 'A crew runs the primaries and election night. Everyone watches the conventions together.';

export type Tab = 'desk' | 'broadcast' | 'friends';
type Season = 'night' | 'cycle';
/** Hosting and joining rooms. The app owns the network calls. */
export interface FriendsActions {
  onHost: (way: FriendsWay, o: SetupOptions, name: string) => void;
  onJoin: (invite: string, name: string, watchOnly: boolean) => void;
  busy?: boolean;
  error?: string;
}
type Role = 'producer' | 'viewer';
type RaceKey = 'pres' | 'sen' | 'hou' | 'gov';

const NETWORKS = ['Network One', 'Capitol News Network', 'Beacon Decision Desk', 'The Tally', 'Prime Desk', 'Meridian Politics'];
const DIFFICULTY: { id: DifficultyChoice; label: string; short: string; sub: string }[] = [
  { id: 'calm', label: 'Calm', short: 'Mostly straightforward.', sub: 'Mostly straightforward nights. A few races count in awkward ways.' },
  { id: 'normal', label: 'Normal', short: 'The standard night.', sub: 'The standard night.' },
  { id: 'wild', label: 'Wild', short: 'Mirages and late surprises.', sub: 'More races with mirages, held-back batches and late surprises. Your desk can still be fooled.' },
  { id: 'chaos', label: 'Chaos', short: 'Leads reverse. The count drags.', sub: 'Many awkward races. Expect early leads to reverse and the count to drag.' },
  { id: 'random', label: 'Random', short: 'The seed decides.', sub: 'The seed picks the night\'s difficulty when it starts. It stays hidden until the report.' },
];
const ASSIST: { id: Assist; label: string; sub: string }[] = [
  { id: 'rookie', label: 'Guided', sub: 'Confidence estimates and hints help you decide when to call.' },
  { id: 'analyst', label: 'Analyst', sub: 'Model projections and outstanding-vote analysis, without a confidence number.' },
  { id: 'veteran', label: 'Expert', sub: 'Raw results, polls and your judgment. The model stays hidden.' },
];
const SEASONS: { id: Season; label: string }[] = [
  { id: 'night', label: 'Election night' },
  { id: 'cycle', label: 'Full election cycle' },
];
const RACES: { id: RaceKey; label: string }[] = [
  { id: 'pres', label: 'President' }, { id: 'sen', label: 'Senate' }, { id: 'hou', label: 'House' }, { id: 'gov', label: 'Governors' },
];
const WAYS: { id: FriendsWay; title: string; sub: string }[] = [
  { id: 'crew', title: 'Run it as a crew', sub: 'One broadcast, a job each: director, graphics, producer, anchor, decision desk. Others can tune in.' },
  { id: 'watch', title: 'Watch together', sub: 'A station covers the night by itself. Everyone watches in sync.' },
  { id: 'rivals', title: 'Rival networks', sub: 'Each of you runs a desk and calls the same returns.' },
];
const NAME_KEY = 'dd-name';
const BROADCAST_NAME_KEY = 'decision-desk:bcast:name';
const savedName = () => { try { return localStorage.getItem(NAME_KEY) ?? localStorage.getItem(BROADCAST_NAME_KEY) ?? ''; } catch { return ''; } };
const TURN_MINUTES = [1, 2, 5, 10];
const SHAKEUPS: { seed: string; sub: string }[] = [
  { seed: 'SHAKEUP32', sub: 'No one reaches 270' },
  { seed: 'SHAKEUP219', sub: 'A third party leads' },
  { seed: 'SHAKEUP70', sub: 'A third party wins' },
];

/** A large selectable card with a title and one line of explanation. */
function ChoiceCard({ on, title, sub, onClick, disabled, badge, children }: { on: boolean; title: string; sub: string; onClick: () => void; disabled?: boolean; badge?: string; children?: ReactNode }) {
  return <div className={'preset ds-card' + (on ? ' on' : '') + (disabled ? ' disabled' : '')}>
    <button type="button" className="ds-card-hit" aria-pressed={on} disabled={disabled} onClick={onClick}>
      <b>{title}{badge && <em className="ds-badge">{badge}</em>}</b><small>{sub}</small><span aria-hidden="true">{on ? '✓' : '○'}</span>
    </button>
    {children}
  </div>;
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return <section className="ds-step" aria-label={title}>
    <div className="desk-section-heading"><span>{String(n).padStart(2, '0')}</span><h2>{title}</h2></div>
    {children}
  </section>;
}

export function Setup({ onStart, busy, friends, onLoad, onTutorial, onProduce, initialTab = 'desk', initialWay = 'crew', initialSeason = 'night' }: {
  onStart: (o: SetupOptions) => void; busy: boolean;
  /** Playing with friends. Leave undefined to hide the tab (builds without a server). */
  friends?: FriendsActions; onLoad?: () => void; onTutorial?: () => void;
  /** Starts the broadcast control room (Producer). Leave undefined to hide the Producer role. */
  onProduce?: (o: SetupOptions) => void;
  /** Which tab the start screen opens on. */
  initialTab?: Tab;
  initialWay?: FriendsWay;
  initialSeason?: Season;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [role, setRole] = useState<Role>(onProduce ? 'producer' : 'viewer');
  const [season, setSeason] = useState<Season>(initialSeason);
  const [modes, setModes] = useState<SetupOptions['modes']>(LAB_BUILD ? { pres: true, sen: false, hou: false } : { pres: true, sen: true, hou: true, gov: true });
  const [way, setWay] = useState<FriendsWay>(initialWay);
  const [name, setName] = useState(savedName);
  const [invite, setInvite] = useState('');
  const [nameError, setNameError] = useState('');
  const [cycle, setCycle] = useState(defaultCycleOptions);
  const [assist, setAssist] = useState<Assist>('rookie');
  const [difficulty, setDifficulty] = useState<DifficultyChoice>('normal');
  const [network, setNetwork] = useState(NETWORKS[0]);
  const [seed, setSeed] = useState('');
  const [showShakeups, setShowShakeups] = useState(false);
  const [playMode, setPlayMode] = useState<PlayMode>('turn');
  const [turnMinutes, setTurnMinutes] = useState(LAB_BUILD ? 10 : 2);
  const [democraticName, setDemocraticName] = useState('');
  const [republicanName, setRepublicanName] = useState('');
  const [stationName, setStationName] = useState('');
  const [stationColor, setStationColor] = useState('');
  const [desk, setDesk] = useState<'careful' | 'reckless' | 'random'>('careful');

  const together = tab === 'friends' && !!friends;
  const hosting: FriendsWay | null = together ? way : null;
  const broadcast = tab === 'broadcast';
  const producing = broadcast && !!onProduce && role === 'producer';
  const watching = broadcast && !producing;
  // A station covers the night in every one of these; rival networks and the Decision Desk have you make the calls.
  const station = broadcast || hosting === 'watch' || hosting === 'crew';
  const isCycle = season === 'cycle';
  const pickTab = (next: Tab) => setTab(next);
  const pickRole = (next: Role) => setRole(next);
  const pickWay = (next: FriendsWay) => setWay(next);
  const pickSeason = (next: Season) => {
    setSeason(next);
    // The full cycle is a long season: play it a turn at a time, ten minutes per turn.
    if (next !== 'night') { setPlayMode('turn'); setTurnMinutes(10); }
  };
  const toggleRace = (k: RaceKey) => setModes({ ...modes, [k]: !modes[k] });
  const anyRace = isCycle || modes.pres || modes.sen || modes.hou || !!modes.gov;
  const picked = RACES.filter(r => modes[r.id]).map(r => r.label);
  const raceSummary = picked.length === 0 ? 'Pick at least one race.' : picked.length === 1 ? `${picked[0]} only.` : `${picked.slice(0, -1).join(', ')} and ${picked[picked.length - 1]}.`;
  const help = ASSIST.find(a => a.id === assist)!;
  const hard = DIFFICULTY.find(d => d.id === difficulty)!;
  const showCandidates = !together && modes.pres && season === 'night';
  const showExtras = !together && (!broadcast || showCandidates);

  const options = (): SetupOptions => {
    const branding = stationName.trim() || stationColor ? { station: { ...(stationName.trim() ? { name: stationName.trim() } : {}), ...(stationColor ? { color: stationColor } : {}) } } : {};
    return {
      // A room picks its own seed when none is typed.
      seed: seed.trim() || (together ? '' : randomSeedString()),
      playMode: broadcast ? 'live' : playMode,
      turnMinutes: together ? (isCycle ? 10 : 2) : turnMinutes,
      modes: isCycle ? { pres: true, sen: true, hou: true, gov: true } : modes,
      network: network.trim() || 'Decision Desk',
      assist,
      ...(difficulty !== 'normal' ? { difficulty } : {}),
      ...(station ? { observer: { reckless: desk === 'random' ? 'random' as const : desk === 'reckless', ...branding } } : {}),
      ...(isCycle ? { cycle } : {}),
      ...(!together && modes.pres && !isCycle ? { presidentialCandidates: normalizePresidentialNames({ D: democraticName, R: republicanName }) } : {}),
    };
  };
  const rememberName = () => {
    const clean = name.trim().slice(0, 20);
    try { localStorage.setItem(NAME_KEY, clean); localStorage.setItem(BROADCAST_NAME_KEY, clean); } catch { /* this visit only */ }
    return clean;
  };
  const withName = (run: (clean: string) => void, required: boolean) => {
    const clean = rememberName();
    if (required && !clean) { setNameError('Type your name first.'); return; }
    setNameError('');
    run(clean);
  };
  const start = () => together ? withName(clean => friends!.onHost(way, options(), clean), way !== 'crew') : producing ? onProduce!(options()) : onStart(options());
  const join = (watchOnly: boolean) => withName(clean => friends!.onJoin(invite, clean, watchOnly), false);
  const waiting = busy || !!friends?.busy;
  const startLabel = together ? (waiting ? 'Connecting…' : 'Create room & get invite link') : busy ? 'Preparing your election…' : producing ? 'Open the control room' : watching ? 'Start broadcast' : isCycle ? 'Start the election cycle' : 'Start election night';

  let step = 0;
  const ballot = () => <Step n={++step} title="What's on the ballot?">
    <Segmented label="Election" value={season} onChange={pickSeason} options={SEASONS}/>
    {hosting === 'crew' && isCycle && <p className="desk-field-note">{CREW_CYCLE_NOTE}</p>}
    {producing && isCycle && <p className="desk-field-note">You run the primaries and election night from the control room. The conventions play as your station's own broadcast.</p>}
    {season === 'night' && <>
      <div className="ds-chips" role="group" aria-label="Races">{RACES.map(r => <button key={r.id} type="button" className={modes[r.id] ? 'on' : ''} aria-pressed={!!modes[r.id]} onClick={() => toggleRace(r.id)}>{modes[r.id] ? '✓ ' : ''}{r.label}</button>)}</div>
      <p className={'desk-field-note' + (picked.length ? '' : ' bad')}>{raceSummary}</p>
    </>}
    {isCycle && <CycleSetupFields value={cycle} onChange={setCycle}/>}
  </Step>;

  const seedField = <div className="ds-seed">
    <label className="desk-field" htmlFor="desk-seed">Scenario seed
      <span className="ds-seed-row">
        <input id="desk-seed" value={seed} onChange={e => setSeed(e.target.value.toUpperCase())} placeholder="Random night" maxLength={16} autoComplete="off"/>
        <button type="button" className="ds-link" aria-expanded={showShakeups} onClick={() => setShowShakeups(v => !v)}>Try a shake-up</button>
      </span>
    </label>
    <p className="desk-field-note">The same seed always replays the same night. The words don't choose the scenario.</p>
    {showShakeups && <div className="ds-shakeups" role="group" aria-label="Shake-up seeds">{SHAKEUPS.map(s => <button key={s.seed} type="button" className={seed === s.seed ? 'on' : ''} onClick={() => setSeed(s.seed)}><b>{s.seed}</b><small>{s.sub}</small></button>)}</div>}
  </div>;

  // Where a station makes the calls, the player is choosing what the station covers, not how hard the test is.
  const difficultyStep = () => <Step n={++step} title={station ? 'What kind of night?' : 'How hard a night?'}>
    <div className="ds-cards ds-cards-4 ds-cards-5">{DIFFICULTY.map(d => <ChoiceCard key={d.id} on={difficulty === d.id} title={d.label} sub={d.short} onClick={() => setDifficulty(d.id)}/>)}</div>
    {hard.sub !== hard.short && <p className="desk-field-note">{hard.sub}</p>}
  </Step>;

  const extras = showExtras && <details className="desk-customize ds-extras">
    <summary><span>Extras</span><small>{[!broadcast && 'Network name', showCandidates && 'Presidential candidates'].filter(Boolean).join(' · ')}</small></summary>
    <div className="desk-customize-body">
      {!broadcast && <div className="setuprow"><label>Your network<input value={network} onChange={e => setNetwork(e.target.value)}/></label><div className="kit-suggest" role="group" aria-label="Network suggestions">{NETWORKS.map(n => <button key={n} type="button" className="kit-chip" aria-pressed={network === n} onClick={() => setNetwork(n)}>{n}</button>)}</div></div>}
      {showCandidates && <section className="desk-candidate-setup" aria-labelledby="desk-candidate-heading">
        <h3 id="desk-candidate-heading">Presidential candidates</h3>
        <p className="desk-field-note" id="desk-candidate-note">Names for your ballot and broadcast graphics. Leave blank for a generated candidate.</p>
        <div className="setuprow">
          <label htmlFor="desk-democratic-name">Democratic nominee<input id="desk-democratic-name" value={democraticName} onChange={e => setDemocraticName(e.target.value)} placeholder="Full name (optional)" maxLength={PRESIDENTIAL_NAME_LIMIT} aria-describedby="desk-candidate-note" autoComplete="off"/></label>
          <label htmlFor="desk-republican-name">Republican nominee<input id="desk-republican-name" value={republicanName} onChange={e => setRepublicanName(e.target.value)} placeholder="Full name (optional)" maxLength={PRESIDENTIAL_NAME_LIMIT} aria-describedby="desk-candidate-note" autoComplete="off"/></label>
        </div>
      </section>}
    </div>
  </details>;

  const stationStep = () => <Step n={++step} title="Your station">
    <div className="ds-station-row">
      <label className="desk-field" htmlFor="desk-station-name">Station name<input id="desk-station-name" value={stationName} onChange={e => setStationName(e.target.value)} placeholder="Generated from the seed" maxLength={40} autoComplete="off"/></label>
      <label className="desk-field ds-color" htmlFor="desk-station-color">Color<input id="desk-station-color" type="color" value={stationColor || '#c8102e'} onChange={e => setStationColor(e.target.value)}/></label>
    </div>
    <span className="ds-label">Its decision desk</span>
    <Segmented label="Station decision desk" value={desk} onChange={setDesk} options={[{ id: 'careful', label: 'Careful' }, { id: 'reckless', label: 'Reckless' }, { id: 'random', label: 'Random' }]}/>
    <p className="desk-field-note">{desk === 'random' ? 'The seed picks careful or reckless when the night starts. It stays hidden until the report.' : desk === 'reckless' ? 'Calls earlier, and gets it wrong more often.' : 'Waits for strong evidence before it calls a race.'}</p>
  </Step>;

  const helpStep = () => <Step n={++step} title="How much help?">
    <Segmented label="Desk assistance" value={assist} onChange={setAssist} options={ASSIST}/>
    <p className="desk-field-note">{help.sub} It changes what you see, not the night.</p>
  </Step>;

  let left: ReactNode, right: ReactNode;
  if (together) {
    const wayStep = <Step n={++step} title="How are you playing together?">
      <div className="ds-cards ds-cards-3">{WAYS.map(w => <ChoiceCard key={w.id} on={way === w.id} title={w.title} sub={w.sub} onClick={() => pickWay(w.id)}/>)}</div>
    </Step>;
    left = <>{wayStep}{ballot()}{way !== 'crew' && difficultyStep()}</>;
    right = <>
      <Step n={++step} title="You">
        <label className="desk-field" htmlFor="desk-player-name">Your name<input id="desk-player-name" value={name} onChange={e => { setName(e.target.value); setNameError(''); }} placeholder={way === 'rivals' ? 'e.g. Capitol News' : 'Shown to your friends'} maxLength={20} autoComplete="nickname"/></label>
      </Step>
      {way === 'rivals' ? helpStep() : stationStep()}
      {seedField}</>;
  } else if (!broadcast) {
    left = <>{ballot()}
      <Step n={++step} title="Set the pace">
        <div className="ds-cards">
          <ChoiceCard on={playMode === 'live'} title="Live night" sub="Results roll in. Pause or change speed anytime." onClick={() => setPlayMode('live')}/>
          <ChoiceCard on={playMode === 'turn'} title="At your pace" sub="Take your time. Advance when you’re ready." onClick={() => setPlayMode('turn')}/>
        </div>
        {playMode === 'turn' && <div className="ds-sub"><span className="ds-label" id="desk-turn-label">Each turn covers</span><Segmented small label="Minutes per turn" value={turnMinutes} onChange={setTurnMinutes} options={TURN_MINUTES.map(m => ({ id: m, label: `${m} min` }))}/><p className="desk-field-note">Use Controls → Skip to next votes during quiet stretches.</p></div>}
      </Step></>;
    right = <>{difficultyStep()}
      {helpStep()}
      {seedField}{extras}</>;
  } else {
    const roleStep = onProduce && <Step n={++step} title="Your role">
      <div className="ds-cards">
        <ChoiceCard on={role === 'producer'} title="Producer" badge="New" sub="Run the control room: pick what's on air and get the calls out." onClick={() => pickRole('producer')}/>
        <ChoiceCard on={role === 'viewer'} title="Viewer" sub="The station runs everything. You watch the broadcast." onClick={() => pickRole('viewer')}/>
      </div>
    </Step>;
    left = <>{roleStep}{ballot()}{difficultyStep()}</>;
    right = <>
      {stationStep()}
      {seedField}{extras}</>;
  }

  return <div className="setup desk-setup kit-theme">
    <ThemeToggle className="theme-toggle-floating" />
    <AccountChip className="account-chip-floating" onOpenSaves={onLoad} />
    <div className="setupcard desk-setup-shell">
      <header className="desk-setup-hero">
        <div className="desk-setup-wordmark"><DeskMark className="desk-mark-hero" /><div><span className="desk-eyebrow">YOUR ELECTION NIGHT</span><h1>DECISION DESK</h1></div></div>
        {onTutorial && <div className="ds-tutorial"><p><b>New here?</b> One practice race, step by step.</p><button type="button" className="btn primary" onClick={onTutorial} disabled={busy}>Play tutorial →</button></div>}
      </header>
      <div className="ds-tabs" role="tablist" aria-label="Game mode">
        <button type="button" role="tab" id="ds-tab-desk" aria-selected={!broadcast && !together} aria-controls="ds-panel" className={!broadcast && !together ? 'on' : ''} onClick={() => pickTab('desk')}><b>Decision Desk</b><small>You make the calls.</small></button>
        <button type="button" role="tab" id="ds-tab-broadcast" aria-selected={broadcast} aria-controls="ds-panel" className={broadcast ? 'on' : ''} onClick={() => pickTab('broadcast')}><b>Broadcast</b><small>{onProduce ? 'Run the show, or watch one.' : 'Watch a station cover the night.'}</small></button>
        {friends && <button type="button" role="tab" id="ds-tab-friends" aria-selected={together} aria-controls="ds-panel" className={together ? 'on' : ''} onClick={() => pickTab('friends')}><b>With friends</b><small>Crew, watch party, rivals.</small></button>}
      </div>
      <div className="ds-body" id="ds-panel" role="tabpanel" aria-labelledby={together ? 'ds-tab-friends' : broadcast ? 'ds-tab-broadcast' : 'ds-tab-desk'}>
        <div className="ds-col">{left}</div>
        <div className="ds-col">{right}</div>
      </div>
      <div className={'ds-actions' + (together ? ' ds-actions-friends' : '')}>
        <button type="button" className="btn primary huge desk-start-button" disabled={!anyRace || waiting} onClick={start}>{startLabel}<span aria-hidden="true">{waiting ? '…' : '→'}</span></button>
        {onLoad && !together && <button type="button" className="btn ghost" onClick={onLoad}>Saves</button>}
        {together && <form className="ds-join" onSubmit={e => { e.preventDefault(); if (invite.trim() && !waiting) join(false); }}>
          <label htmlFor="desk-invite">Friend sent you a link or code?</label>
          <input id="desk-invite" value={invite} onChange={e => setInvite(e.target.value)} placeholder="Paste it here" autoComplete="off"/>
          <button type="submit" className="btn" disabled={!invite.trim() || waiting}>Join</button>
          <button type="button" className="btn ghost" disabled={!invite.trim() || waiting} onClick={() => join(true)} title="Watch a rival-networks game without playing">Watch only</button>
        </form>}
        {together && (nameError || friends.error) && <p className="ds-join-error" role="alert">{nameError || friends.error}</p>}
      </div>
      <footer className="desk-setup-footer"><span>REAL STATES & COUNTIES</span><span>SIMULATED ELECTION · A NEW NIGHT EVERY TIME</span><span>{!hasTauriShell() && <><a href={DESKTOP_DOWNLOAD_URL}>Get the Windows app (beta)</a> · </>}<WhatsNewLink/> · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></span></footer>
    </div>
  </div>;
}
