import { useId, useState, useSyncExternalStore } from 'react';
import { DEFAULT_ROOM_OPTIONS, MAX_PLAYERS, MP_AI_RIVALS, type RoomOptions } from '../../shared/protocol';
import { randomSeedString } from '../../sim/rng';
import { IconButton } from '../common';
import { CycleSetupFields, defaultCycleOptions } from '../CycleSetupFields';
import { MpClient, roomExists } from './client';
import { publicOrigin } from '../desktop';
import { DeskMark } from '../DeskMark';
import { OpenInApp } from '../DesktopInviteLink';
import { ROOM_CODE_PATTERN } from '../desktop-invite';

const NAME_KEY = 'dd-name';

export function MpEntry({ initialCode, onClient, onBack }: { initialCode?: string; onClient: (c: MpClient) => void; onBack: () => void }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState(initialCode ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const roomCodeId = useId();
  const clean = name.trim().slice(0, 20);
  const invitedCode = initialCode?.toUpperCase();
  const invite = invitedCode && ROOM_CODE_PATTERN.test(invitedCode) ? { kind: 'room' as const, code: invitedCode } : null;

  const go = async (action: 'join' | 'spectate') => {
    if (!clean && action !== 'spectate') return setErr('Type your name first.');
    setBusy(true);
    setErr('');
    try {
      localStorage.setItem(NAME_KEY, clean);
      const room = code.trim().toUpperCase();
      if (!(await roomExists(room)).exists) throw new Error('No room with that code.');
      const c = action === 'spectate' ? new MpClient(room, clean || 'Viewer', { spectate: true }) : new MpClient(room, clean);
      c.connect();
      onClient(c);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="setup mp-standard">
      <div className="setupcard">
        <div className="setuphead">
          <DeskMark className="desk-mark-lobby" />
          <div>
            <h1>Join your friends</h1>
            <p>Enter a name, then join the room you were invited to.</p>
          </div>
        </div>
        <div className="setuprow" style={{ gridTemplateColumns: '1fr' }}>
          <label>
            Your name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Capitol News" maxLength={20} />
          </label>
        </div>
        <div className="mpcols">
          <div className="mpbox">
            <h3>Join a game</h3>
            <label htmlFor={roomCodeId} className="muted small">
              Room code
            </label>
            <input id={roomCodeId} className="codeinput" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. ABCD12" maxLength={6} />
            <button className="btn primary huge" disabled={busy || code.trim().length < 4} onClick={() => go('join')}>
              {busy ? 'Connecting…' : 'Join room'}
            </button>
            <button className="btn huge" disabled={busy || code.trim().length < 4} onClick={() => go('spectate')} title="Watch a game in progress without playing">
              Watch as spectator
            </button>
          </div>
        </div>
        {invite && <OpenInApp invite={invite} />}
        {err && <p className="bad center">{err}</p>}
        <p className="center" style={{ marginTop: 14 }}>
          <button className="btn ghost" onClick={onBack}>
            ← Back
          </button>
        </p>
      </div>
    </div>
  );
}

export function Lobby({ client, onLeave }: { client: MpClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion, client.getVersion);
  const s = client.state;
  const me = s.players.find((p) => p.id === s.you);
  const host = !!me?.host;
  const o: RoomOptions = s.options ?? DEFAULT_ROOM_OPTIONS('------');
  const link = `${publicOrigin()}/?room=${client.code}`;
  const [copied, setCopied] = useState(false);
  const patch = (p: Partial<RoomOptions>) => host && client.setOptions({ ...o, ...p });
  const anyMode = o.modes.pres || o.modes.sen || o.modes.hou || o.modes.gov;

  return (
    <div className="setup mp-standard">
      <div className="setupcard">
        <div className="setuphead">
          <DeskMark className="desk-mark-lobby" />
          <div style={{ flex: 1 }}>
            <h1>
              Room <span className="roomcode">{client.code}</span>
            </h1>
            <p>
              {s.spectating ? 'You are spectating. The night starts when the host starts it.' : host ? 'Share the code or link with up to ' + (MAX_PLAYERS - 1) + ' friends.' : 'Waiting for the host to start the night.'}{s.spectators ? ` · ${s.spectators} watching` : ''}
              {!s.connected && <span className="bad"> Reconnecting…</span>}
            </p>
          </div>
          <button
            className="btn"
            onClick={() => {
              navigator.clipboard?.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied ✓' : 'Copy invite link'}
          </button>
        </div>

        <h3>
          Networks in the room ({s.players.length}/{MAX_PLAYERS})
        </h3>
        <ul className="plist">
          {s.players.map((p) => (
            <li key={p.id}>
              <span className={'dot' + (p.connected ? ' on' : '')} />
              <b title={p.name}>{p.name}</b>
              {p.host && <em>host</em>}
              {p.id === s.you && <em>you</em>}
            </li>
          ))}
          {Array.from({ length: MP_AI_RIVALS }, (_, i) => (
            <li key={'ai' + i} className="ai">
              <span className="dot ai" />
              <b>{['Beacon News', 'Meridian Network'][i]}</b>
              <em>AI network</em>
            </li>
          ))}
        </ul>

        <h3>The game {host ? '' : '(set by the host)'}</h3>
        {o.watch ? <div className="mpopts">
          <p className="muted small">{o.cycle ? 'A watch party: everyone in the room watches the same station cover a whole election cycle in sync: the primaries, both conventions, then election night. You control the clock; viewers can vote to pause.' : "A watch party: everyone in the room watches the same station's election-night broadcast, in sync. You control the clock; viewers can vote to pause."}</p>
          <label className="desk-field">What to watch
            <select className="kit-select" disabled={!host} value={o.cycle ? 'cycle' : 'night'} onChange={e => patch(e.target.value === 'cycle' ? { cycle: defaultCycleOptions(), generationVersion: 5 as const, modes: { ...o.modes, pres: true } } : { cycle: undefined })}>
              <option value="night">Election night</option>
              <option value="cycle" disabled={!(o.collectiveReports === true && (o.generationVersion ?? 1) >= 4)}>Full election cycle</option>
            </select>
          </label>
          {o.cycle && <CycleSetupFields value={o.cycle} onChange={cycle => patch({ cycle })}/>}
          <div className="custom">
            {(['pres', 'sen', 'hou', 'gov'] as const).map((k) => (
              <label key={k}>
                <input type="checkbox" disabled={!host} checked={!!o.modes[k]} onChange={(e) => patch({ modes: { ...o.modes, [k]: e.target.checked } })} />
                {k === 'pres' ? 'Presidential' : k === 'sen' ? 'Senate' : k === 'hou' ? 'House' : 'Governors (11 races)'}
              </label>
            ))}
          </div>
          <div className="setuprow">
            <label>
              Station name
              <input disabled={!host} value={o.watch.observer.station?.name ?? ''} placeholder="Generated from the seed" maxLength={40} onChange={e => patch({ watch: { observer: { ...o.watch!.observer, station: { ...o.watch!.observer.station, name: e.target.value || undefined } } } })} />
            </label>
            <label>
              Station color
              <input type="color" disabled={!host} value={o.watch.observer.station?.color ?? '#c8102e'} onChange={e => patch({ watch: { observer: { ...o.watch!.observer, station: { ...o.watch!.observer.station, color: e.target.value } } } })} />
            </label>
            <label>
              Station decision desk
              <select className="kit-select" disabled={!host} value={o.watch.observer.reckless === 'random' ? 'random' : o.watch.observer.reckless ? 'reckless' : 'careful'} onChange={e => patch({ watch: { observer: { ...o.watch!.observer, reckless: e.target.value === 'random' ? 'random' : e.target.value === 'reckless' } } })}>
                <option value="careful">Careful</option>
                <option value="reckless">Reckless</option>
                <option value="random">Random — hidden until the report</option>
              </select>
            </label>
            <label>
              What kind of night?
              <select className="kit-select" disabled={!host} value={o.difficulty ?? 'normal'} onChange={(e) => patch({ difficulty: e.target.value as NonNullable<RoomOptions['difficulty']> })}>
                <option value="calm">Calm — a few awkward races</option>
                <option value="normal">Normal</option>
                <option value="wild">Wild — mirages and late surprises</option>
                <option value="chaos">Chaos — expect reversals</option>
                <option value="random">Random — hidden until the report</option>
              </select>
            </label>
            <label>
              Seed
              <span style={{ display: 'flex', gap: 6 }}>
                <input disabled={!host} value={o.seed} onChange={(e) => patch({ seed: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || o.seed })} style={{ flex: 1 }} />
                <IconButton className="btn" label="Generate random seed" title="Generate random seed" icon="🎲" disabled={!host} onClick={() => patch({ seed: randomSeedString() })} />
              </span>
            </label>
          </div>
        </div> : <div className="mpopts">
          <div className="setuprow">
            <label>
              Format
              <select className="kit-select" disabled={!host} value={o.cycle ? 'cycle' : 'general'} onChange={e => patch(e.target.value === 'cycle' ? { primary: undefined, cycle: defaultCycleOptions(), generationVersion: 5 as const, modes: { ...o.modes, pres: true } } : { primary: undefined, cycle: undefined, modes: { pres: true, sen: true, hou: true, ...(o.generationVersion !== undefined && o.generationVersion >= 3 ? { gov: true } : {}) } })}>
                <option value="general">General election night</option>
                <option value="cycle" disabled={!(o.collectiveReports === true && (o.generationVersion ?? 1) >= 4)}>Full election cycle</option>
              </select>
            </label>
          </div>
          {o.cycle && <fieldset disabled={!host} style={{ border: 0, padding: 0, margin: 0 }}><CycleSetupFields value={o.cycle} onChange={cycle => patch({ cycle })}/><p className="muted small">Every network shares the same cycle. Play the primaries together, watch the conventions, then run election night on the races chosen below. The cycle moves on when everyone is ready.</p></fieldset>}<div className="custom">
            {(['pres', 'sen', 'hou', 'gov'] as const).map((k) => (
              <label key={k}>
                <input type="checkbox" disabled={!host || (k === 'gov' && (o.generationVersion ?? 1) < 3)} checked={!!o.modes[k]} onChange={(e) => patch({ modes: { ...o.modes, [k]: e.target.checked } })} />
                {k === 'pres' ? 'Presidential' : k === 'sen' ? 'Senate' : k === 'hou' ? 'House' : 'Governors (11 races)'}
              </label>
            ))}
          </div>
          <div className="setuprow">
            <label>
              Desk assistance
              <select className="kit-select" disabled={!host} value={o.assist} onChange={(e) => patch({ assist: e.target.value as RoomOptions['assist'] })}>
                <option value="rookie">Rookie — model with confidence %</option>
                <option value="analyst">Analyst — projection, no confidence</option>
                <option value="veteran">Veteran — raw numbers only</option>
              </select>
            </label>
            {(o.generationVersion ?? 1) >= 4 && (
              <label>
                Night difficulty
                <select className="kit-select" disabled={!host} value={o.difficulty ?? 'normal'} onChange={(e) => patch({ difficulty: e.target.value as NonNullable<RoomOptions['difficulty']> })}>
                  <option value="calm">Calm — a few awkward races</option>
                  <option value="normal">Normal</option>
                  <option value="wild">Wild — mirages and late surprises</option>
                  <option value="chaos">Chaos — expect reversals</option>
                  <option value="random">Random — hidden until the report</option>
                </select>
              </label>
            )}
            <label>
              Minutes of counting per turn
              <select className="kit-select" disabled={!host} value={o.turnMinutes} onChange={(e) => patch({ turnMinutes: Number(e.target.value) })}>
                {[1, 2, 5, 10].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
            <label>
              Turn timer
              <select className="kit-select" disabled={!host} value={o.turnSeconds} onChange={(e) => patch({ turnSeconds: Number(e.target.value) })}>
                <option value={0}>Wait for everyone</option>
                {[30, 60, 90, 120, 180].map((m) => (
                  <option key={m} value={m}>
                    {m} seconds
                  </option>
                ))}
              </select>
            </label>
            <label>
              Seed
              <span style={{ display: 'flex', gap: 6 }}>
                <input disabled={!host} value={o.seed} onChange={(e) => patch({ seed: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || o.seed })} style={{ flex: 1 }} />
                <IconButton className="btn" label="Generate random seed" title="Generate random seed" icon="🎲" disabled={!host} onClick={() => patch({ seed: randomSeedString() })} />
              </span>
              <small className="muted">Any text works. It only makes the night repeatable; the words don't choose the scenario. A few rare nights are third-party shake-ups. Try seed SHAKEUP32 (no one reaches 270), SHAKEUP219 (a third party leads) or SHAKEUP70 (a third party wins).</small>
            </label>
          </div>
        </div>}

        {s.error && <p className="bad">{s.error}</p>}
        {host ? (
          <button className="btn primary huge" disabled={(!o.watch && s.players.length < 2) || !anyMode} onClick={() => client.start()}>
            {!o.watch && s.players.length < 2 ? 'Waiting for at least one friend…' : o.watch ? 'Start the watch party →' : o.cycle ? 'Start the election cycle →' : 'Start the night →'}
          </button>
        ) : (
          <p className="center muted">Waiting for {s.players.find((p) => p.host)?.name ?? 'the host'} to start…</p>
        )}
        <p className="center" style={{ marginTop: 12 }}>
          <button className="btn ghost" onClick={onLeave}>
            Leave room
          </button>
        </p>
      </div>
    </div>
  );
}
