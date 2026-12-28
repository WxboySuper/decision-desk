import { useEffect, useState } from 'react';

const POLL_MS = 60_000;

/** Shows a banner when a newer build has been deployed than the one this tab is running. */
export function UpdateBanner() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (typeof __BUILD_ID__ === 'undefined') return;
    let stop = false;
    const check = async () => {
      try {
        const r = await fetch('/version.json', { cache: 'no-store' });
        if (!r.ok) return;
        const j = (await r.json()) as { id?: string };
        if (!stop && j.id && j.id !== __BUILD_ID__) setStale(true);
      } catch {
        /* offline or dev server: ignore */
      }
    };
    check();
    const h = setInterval(check, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      stop = true;
      clearInterval(h);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, []);

  if (!stale) return null;
  return (
    <div className="updatebanner kit-theme" role="status">
      <span>
        <b>A new version is available.</b> Refresh to get it. Multiplayer games rejoin automatically with your staged calls kept; in a single-player game, save first (💾 Saves).
      </span>
      <button className="btn primary" onClick={() => location.reload()}>
        Refresh now
      </button>
    </div>
  );
}
