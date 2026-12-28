import { useViewPreferences, setViewPreference } from './view-preferences';
import { useEffect, useRef, useState } from 'react';
import { Game, SPEEDS } from '../sim/engine';
import { clockParts, SPEED_LABELS } from './format';
import { useUi } from './store';
import { ThemeToggle } from './ThemeToggle';
import { AccountChip } from './AccountChip';
import { modeShortcuts, ShortcutHelp } from './ShortcutHelp';
import { AppTopBar, KitButton } from './kit/components';

export function TopBar({ game, onNew, hidden = false, onTutorial }: { game: Game; onNew: () => void; hidden?: boolean; onTutorial?: () => void }) {
  const { openReport, openSaves, setView, mp } = useUi();
  const [now, setNow] = useState(Date.now());
  const [skipCalledRaces, setSkipCalledRaces] = useState(() => {
    try { return localStorage.getItem('dd-skip-called-races') === 'true'; } catch { return false; }
  });
  const defaults = useViewPreferences();
  const [menu, setMenu] = useState<'controls' | 'game' | null>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mp?.deadline) return;
    const h = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(h);
  }, [mp?.deadline]);
  useEffect(() => {
    if (!menu) return;
    const outside = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) setMenu(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); e.preventDefault(); } };
    document.addEventListener('pointerdown', outside);
    header.current?.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); header.current?.removeEventListener('keydown', escape); };
  }, [menu]);
  const s = game.score();
  const p = clockParts(game.t, game.scenario.env.year);
  const fin = game.isFinished();
  const turnMode = game.scenario.playMode === 'turn';
  const finish = () => {
    if (confirm('Process every remaining batch and finish the night now?')) game.finishAll();
    setMenu(null);
  };
  const brand = <div className="brand"><span className="desk-star" aria-hidden="true" /><div><b>DECISION DESK</b><small>{game.scenario.network} · Election {game.scenario.env.year}</small></div></div>;
  const timeline = <div className="desk-timeline">
    <div className="clock"><b>{p.time}</b><small>{fin ? 'COUNT COMPLETE' : `${p.day} · ET`}{turnMode ? ` · Turn ${game.turn}` : ''}</small></div>
    {turnMode ? <div className="controls">
      {mp?.spectating ? <div className="waitbox"><b>Spectating</b><small>{mp.report ? 'Shared report' : mp.waitingFor.length ? `Waiting for ${mp.waitingFor.join(', ')}` : 'Resolving…'}</small></div> : mp ? <><KitButton variant="primary" className="endturn" onClick={mp.lockIn} disabled={fin || !!mp.report || !mp.connected} title="Lock in your calls and continue after this turn (Space / Enter)">{mp.locked && !mp.skipVotes.includes(mp.you) ? 'Next turn ✓' : `Next turn${mp.staged.size ? ` (${mp.staged.size})` : ''} →`}</KitButton><KitButton className="endturn" onClick={() => mp.readyForNextVote(skipCalledRaces)} disabled={fin || !!mp.report || !mp.connected} title={skipCalledRaces ? 'Vote to skip quiet time until a vote batch in an uncalled race' : 'Vote to skip quiet time and advance to the next vote'}>{mp.skipVotes.includes(mp.you) ? 'Ready ✓' : 'Ready for next vote →'}</KitButton><div className="waitbox">{!mp.connected ? <b className="bad">Reconnecting…</b> : mp.waitingFor.length > 0 ? <small>Waiting for {mp.waitingFor.join(', ')}</small> : <small>Resolving…</small>}{mp.deadline && !fin && <small className="timer">{Math.max(0, Math.ceil((mp.deadline - now) / 1000))}s left</small>}</div></> : <><KitButton variant="primary" className="endturn" onClick={() => game.endTurn()} disabled={fin} title="Advance to the next turn (Space / Enter)">Next turn →</KitButton><KitButton className="endturn" onClick={() => game.endTurn({ skipQuiet: true, skipCalledRaces })} disabled={fin} title={skipCalledRaces ? 'Skip quiet time until a vote batch in an uncalled race' : 'Skip quiet time and advance to the next vote'}>Skip to next vote →</KitButton></>}
    </div> : <div className="controls">
      <KitButton variant="primary" className={'play' + (game.playing ? ' on' : '')} onClick={() => game.setPlaying(!game.playing)} disabled={fin} title="Play or pause (Space)">{game.playing ? 'Ⅱ Pause' : '▶ Play'}</KitButton>
      <select aria-label="Simulation speed" className="desk-speed" value={game.speedIdx} onChange={e => game.setSpeed(Number(e.target.value))}>{SPEEDS.map((_, i) => <option key={i} value={i}>{SPEED_LABELS[i]} speed</option>)}</select>
      <KitButton className="desk-next" onClick={() => game.stepNextBatch()} disabled={fin} title="Process the next batch of votes (→)">Next returns →</KitButton>
    </div>}
    <div className="menuwrap"><KitButton variant="ghost" aria-expanded={menu === 'controls'} onClick={() => setMenu(menu === 'controls' ? null : 'controls')}>Controls ▾</KitButton>{menu === 'controls' && <div className="menu desk-popover">
      <details>
        <summary>Default views</summary>
        {([['houseBroadcast', 'House', 'chamber', 'Semicircle'], ['senateBroadcast', 'Senate', 'chamber', 'Semicircle'],
          ['presidential', 'President', 'totals', 'Totals'], ['houseResults', 'House results', 'tiles', 'Tiles']] as const).map(([key, label, option, title]) =>
          <label key={key}>{label} <select value={defaults[key]} onChange={e => setViewPreference(key, e.target.value === option ? option : 'map')}>
            <option value="map">Map</option><option value={option}>{title}</option>
          </select></label>)}
      </details>
      <h3>Run the night</h3>
      <label><input type="checkbox" checked={skipCalledRaces} onChange={e => {
        const value = e.target.checked;
        setSkipCalledRaces(value);
        try { localStorage.setItem('dd-skip-called-races', String(value)); } catch { /* Keep the setting for this session. */ }
      }} />Skip called races when skipping to the next vote</label>
      {turnMode ? !mp && <KitButton disabled={fin} onClick={() => { game.endTurn({ skipQuiet: true, skipCalledRaces }); setMenu(null); }}>Skip to next votes →</KitButton> : <>
        <KitButton disabled={fin} onClick={() => { game.jumpTo(game.t + 60); setMenu(null); }}>Advance one hour</KitButton>
        <KitButton disabled={fin} onClick={() => { game.skipToNextClose(); setMenu(null); }}>Next poll closing</KitButton>
        <h4>Pause automatically when</h4>{([['ready', 'A race looks callable'], ['rival', 'A rival makes a call'], ['close', 'Polls close']] as const).map(([k, l]) => <label key={k}><input type="checkbox" checked={game.autoPause[k]} onChange={e => { game.autoPause[k] = e.target.checked; game.setPlaying(game.playing); }} />{l}</label>)}
      </>}
      {!mp && <><hr /><KitButton variant="danger" onClick={finish} disabled={fin}>Finish the night</KitButton></>}
    </div>}</div>
  </div>;
  const utilities = <div className="desk-utilities">
    <ThemeToggle />
    <ShortcutHelp rows={modeShortcuts(game.scenario.playMode === 'turn' ? 'turn' : 'live', !!mp)} />
    {!mp && <AccountChip onOpenSaves={openSaves} />}
    <button className="scorebox" onClick={() => setView('scoreboard')} title="Your calls and score"><b>{Math.round(s.points)}</b><small>POINTS</small></button>
    <div className="menuwrap"><KitButton aria-expanded={menu === 'game'} onClick={() => setMenu(menu === 'game' ? null : 'game')}>Game ▾</KitButton>{menu === 'game' && <div className="menu desk-popover desk-game-menu">
      <h3>Your game</h3>{onTutorial && <KitButton onClick={() => { setMenu(null); onTutorial(); }}>How to play</KitButton>}{!mp && <KitButton onClick={() => { setMenu(null); openSaves(); }}>Save / load</KitButton>}
      <KitButton onClick={() => { setMenu(null); openReport(); }}>Night report</KitButton>
      <KitButton onClick={() => { setMenu(null); onNew(); }}>{mp ? `Leave room ${mp.code}` : 'New scenario'}</KitButton>
      <hr /><small className="muted">Scenario: {game.scenario.seed}</small><small className="muted">{turnMode ? 'Space: next turn' : 'Space: play/pause · →: next returns'}{!mp && ' · ⌘/Ctrl S: quick save'}</small>
    </div>}</div>
  </div>;
  return <AppTopBar label="Decision Desk" className="election-topbar" headerRef={header} hidden={hidden} start={brand} middle={timeline} end={utilities} />;
}
