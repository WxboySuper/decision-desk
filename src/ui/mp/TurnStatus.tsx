import { useEffect, useRef, useState } from 'react';
import { useUi } from '../store';

const BASE_TITLE = 'Decision Desk — Election Night Simulator';

export const fmtCountdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type PState = 'locked' | 'thinking' | 'offline';

/**
 * The multiplayer turn strip: who has locked in, who we are waiting for, and what happens next, always visible.
 * It also puts the turn status in the browser tab title so you can see it from another tab.
 */
export function TurnStatusBar() {
  const { game, mp } = useUi();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(h);
  }, []);

  const fin = game.isFinished();
  const players = mp?.players ?? [];
  const state = (id: string, connected: boolean): PState => (mp!.submitted.includes(id) ? 'locked' : connected ? 'thinking' : 'offline');
  const rows = players.map((p) => ({ ...p, st: state(p.id, p.connected), you: p.id === mp?.you }));
  const locked = rows.filter((r) => r.st === 'locked').length;
  const pendingOnline = rows.filter((r) => r.st === 'thinking');
  const pendingOffline = rows.filter((r) => r.st === 'offline');
  const allLocked = rows.length > 0 && locked === rows.length;
  const readyVotes = mp?.skipVotes.length ?? 0;
  const readyCalledVotes = mp?.skipCalledVotes.length ?? 0;
  const meLocked = !!mp?.locked;

  // how long everyone has been locked in without the turn resolving (to say something helpful if it drags)
  const sinceAllLocked = useRef<number | null>(null);
  if (allLocked && !fin) sinceAllLocked.current ??= now;
  else sinceAllLocked.current = null;
  const stalledFor = sinceAllLocked.current ? now - sinceAllLocked.current : 0;

  // browser tab title
  useEffect(() => {
    if (!mp) return;
    document.title = mp.report ? `Shared report · Turn ${mp.report.turn} · Clock paused` : fin
      ? `✓ Count complete · ${BASE_TITLE}`
      : !meLocked
        ? `▶ Your turn (${locked}/${rows.length} locked) · Turn ${mp.turn}`
        : allLocked
          ? `Resolving turn ${mp.turn}… · ${BASE_TITLE}`
          : `⏳ Waiting ${locked}/${rows.length} locked · Turn ${mp.turn}`;
  }, [mp, fin, meLocked, allLocked, locked, rows.length]);
  useEffect(() => () => void (document.title = BASE_TITLE), []);

  if (!mp) return null;

  const names = (list: { name: string; you: boolean }[]) => list.map((r) => (r.you ? 'you' : r.name)).join(', ');
  const timer = mp.deadline && !fin ? Math.max(0, mp.deadline - now) : null;

  let tone: 'ok' | 'wait' | 'bad' | 'done' = 'wait';
  let headline: string;
  let detail: string | null = null;

  if (mp.report) {
    return <div className="turnstatus mp-standard ts-wait" role="status" aria-live="polite"><div className="tsrow"><b className="tsturn">Turn {mp.report.turn} report</b><span>{mp.report.ready.length}/{players.length} ready</span></div><p className="tsmsg"><b>Next-turn clock paused.</b> Everyone is reviewing the same revealed calls. Choose Ready in the report; the next turn opens when all connected players are ready.</p></div>;
  }
  if (fin) {
    tone = 'done';
    headline = 'The count is complete.';
  } else if (!mp.connected) {
    tone = 'bad';
    headline = 'You are offline. Reconnecting…';
    detail = 'Your game is safe on the server. This page rejoins automatically, and your staged calls are kept.';
  } else if (allLocked) {
    tone = stalledFor > 8000 ? 'bad' : 'ok';
    headline = readyVotes === rows.length && rows.length > 0 && readyCalledVotes === rows.length
      ? 'Everyone is ready. Skipping called races until the next uncalled race reports…'
      : readyVotes === rows.length && rows.length > 0
        ? 'Everyone is ready. Skipping to the next vote…'
      : `Everyone is locked in. Advancing to the next turn${readyVotes ? ` (${readyVotes} ready to skip)` : ''}…`;
    if (stalledFor > 8000) detail = 'This is taking longer than it should. If it does not move in a few seconds, refresh the page. You will rejoin automatically.';
  } else if (pendingOnline.length > 0) {
    headline = `Waiting for ${names(pendingOnline)}${meLocked ? '' : ' to lock in'}${pendingOffline.length ? `, and ${names(pendingOffline)} (offline)` : ''}`;
    if (!meLocked) detail = 'Calls remain private until everyone locks in or the turn expires.';
    if (!meLocked) headline = pendingOnline.some((r) => r.you) ? 'Your turn: stage your calls, then lock in.' : headline;
  } else {
    // only offline players are holding the turn up
    tone = 'bad';
    headline = `Waiting for ${names(pendingOffline)} to reconnect…`;
    detail =
      mp.graceUntil && mp.graceUntil > now
        ? `They dropped off, so the turn is held briefly in case they are just refreshing. It goes ahead without them in ${fmtCountdown(mp.graceUntil - now)}, or sooner if they come back and lock in.`
        : mp.graceUntil
          ? 'Continuing without them…'
          : 'They dropped off. The turn is held briefly in case they are refreshing, then goes ahead without them.';
  }

  return (
    <div className={'turnstatus mp-standard ts-' + tone} role="status" aria-live="polite">
      <div className="tsrow">
        <b className="tsturn">Turn {mp.turn}</b>
        <div className="tschips">
          {rows.map((r) => (
            <span key={r.id} className={'pchip ' + r.st} title={r.st === 'locked' ? mp.skipVotes.includes(r.id) ? mp.skipCalledVotes.includes(r.id) ? 'Ready: skip called races' : 'Ready: skip to next vote' : 'Next turn' : r.st === 'offline' ? 'Offline' : 'Still deciding'}>
              <i>{r.st === 'locked' ? '✓' : r.st === 'offline' ? '⚠' : '…'}</i>
              {r.name}
              {r.you ? ' (you)' : ''}
              <em>{r.st === 'locked' ? mp.skipVotes.includes(r.id) ? mp.skipCalledVotes.includes(r.id) ? 'ready · uncalled' : 'ready · any race' : 'next turn' : r.st === 'offline' ? 'offline' : 'deciding'}</em>
            </span>
          ))}
        </div>
        <span className="tscount">
          {locked}/{rows.length} locked{readyVotes > 0 ? ` · ${readyVotes} ready${readyCalledVotes ? ` (${readyCalledVotes} skip called)` : ''}` : ''}
        </span>
        {timer !== null && <span className="tstimer">⏱ {fmtCountdown(timer)}</span>}
      </div>
      <p className="tsmsg">
        <b>{headline}</b>
        {detail ? <span> {detail}</span> : null}
      </p>
    </div>
  );
}
