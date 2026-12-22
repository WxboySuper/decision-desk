import { useState, type ReactElement } from 'react';
import type { Game } from '../sim/engine';
import type { BroadcastRole } from '../shared/broadcast';
import type { DifficultyChoice } from '../sim/types';
import { nightUrl, settingsFromGame } from './broadcaster-night';
import { shareUrl } from './desktop';

const HELP = 'Any text works. It only makes the night repeatable; the words don\'t choose the scenario. A few rare nights are third-party shake-ups. Try seed SHAKEUP32 (no one reaches 270), SHAKEUP219 (a third party leads) or SHAKEUP70 (a third party wins).';
export const ROOM_RESTART_CONFIRM = 'Start this night over for the whole crew? This restarts the broadcast, resets the room clock and notifies everyone in the room.';
const ROOM_RESTART_WARNING = 'Starting over restarts the broadcast for the whole crew: the room clock resets and everyone is notified.';
const ROOM_READ_ONLY = 'Only the director can restart tonight\'s broadcast. The scenario is fixed when the crew room is created.';

export function TonightsNight({ game, live, roomRole, onRestart }: {
  game: Game; live: boolean; onStart?: () => void;
  /** Present in a shared broadcast room: scenario fields are frozen and only the director can restart it. */
  roomRole?: BroadcastRole; onRestart?: () => void;
}): ReactElement {
  const initial = settingsFromGame(game);
  const [settings, setSettings] = useState(initial);
  const [confirmed, setConfirmed] = useState(false);
  const update = (part: Partial<typeof settings>) => setSettings(current => ({ ...current, ...part }));
  const inRoom = roomRole !== undefined;
  const canRestart = roomRole === 'director' && !!onRestart;
  const locked = inRoom;
  const start = () => {
    if (inRoom) {
      if (!canRestart || !onRestart) return;
      if (!window.confirm(ROOM_RESTART_CONFIRM)) return;
      onRestart();
      return;
    }
    if (live && !confirmed) { if (!window.confirm("Leave tonight's broadcast and start a new night?")) return; setConfirmed(true); }
    location.assign(nightUrl(settings).url);
  };
  return <section className="bpr-panel bpr-night" aria-label="Tonight's night">
    <header><h3>Tonight's night</h3></header><div className="bpr-panel-body">
      <label>Scenario seed<input value={settings.seed} placeholder="Random night" maxLength={16} disabled={locked} onChange={e => update({ seed: e.target.value.toUpperCase() })}/><small>{HELP}</small></label>
      <label>Station name<input value={settings.station ?? ''} disabled={locked} onChange={e => update({ station: e.target.value })}/></label>
      <label>Station color<input type="color" value={settings.color ? `#${settings.color.replace(/^#/, '')}` : '#c8102e'} disabled={locked} onChange={e => update({ color: e.target.value })}/></label>
      <fieldset disabled={locked}><legend>Chambers</legend>{(['pres', 'sen', 'gov', 'hou'] as const).map((key, i) => <label key={key}><input type="checkbox" checked={settings.chambers[key]} disabled={locked} onChange={e => update({ chambers: { ...settings.chambers, [key]: e.target.checked } })}/>{['President', 'Senate', 'Governors', 'House'][i]}</label>)}</fieldset>
      <label>What kind of night?<select value={settings.difficulty ?? 'normal'} disabled={locked} onChange={e => update({ difficulty: e.target.value as DifficultyChoice })}>
        <option value="calm">Calm</option><option value="normal">Normal</option><option value="wild">Wild</option><option value="chaos">Chaos</option><option value="random">Random (hidden until the report)</option>
      </select></label>
      <label>Station decision desk<select value={settings.reckless === 'random' ? 'random' : settings.reckless ? 'shaky' : 'careful'} disabled={locked} onChange={e => update({ reckless: e.target.value === 'random' ? 'random' : e.target.value === 'shaky' })}>
        <option value="careful">Careful</option><option value="shaky">Shaky (retracts calls sometimes)</option><option value="random">Random (hidden until the report)</option>
      </select></label>
      {inRoom && <p className="bpr-room-note" role="note">{canRestart ? ROOM_RESTART_WARNING : ROOM_READ_ONLY}</p>}
      {(!inRoom || canRestart) && <button type="button" className="btn primary" disabled={!Object.values(settings.chambers).some(Boolean)} onClick={start}>Start this night</button>}
    </div>
  </section>;
}

export function ScenarioLine({ game }: { game: Game }): ReactElement {
  const [copied, setCopied] = useState('');
  const settings = settingsFromGame(game);
  const copy = async (value: string, label: string) => { await navigator.clipboard.writeText(value); setCopied(label); window.setTimeout(() => setCopied(''), 1400); };
  return <div className="bpr-scenario">Scenario: {settings.seed} <button type="button" className="btn" onClick={() => void copy(settings.seed, 'seed')}>{copied === 'seed' ? 'Copied' : 'Copy seed'}</button><button type="button" className="btn" onClick={() => void copy(shareUrl(nightUrl(settings, location.pathname, settings.seed).url), 'link')}>{copied === 'link' ? 'Copied' : 'Copy link'}</button></div>;
}
