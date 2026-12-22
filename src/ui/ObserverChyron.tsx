import { useEffect, useState } from 'react';

/** A short on-air banner: "FIRST TO CALL", a rival's projection, a race too close to call. */
export type ChyronBanner = { id: string; tag: string; text: string; tone: 'first' | 'rival' | 'close'; until: number };

const BANNER_MS = 7_000;
export const bannerFor = (id: string, tag: string, text: string, tone: ChyronBanner['tone'], now = Date.now()): ChyronBanner => ({ id, tag, text, tone, until: now + BANNER_MS });

/** Stacked banners above the ticker. They expire on their own and never block the picture or the clock. */
export function ObserverChyron({ banners, stillAt }: { banners: ChyronBanner[]; stillAt?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!banners.length || stillAt !== undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [banners.length, stillAt]);
  const live = banners.filter(b => b.until > (stillAt ?? now)).slice(-3);
  if (!live.length) return null;
  return <div className="observer-chyron" role="status" aria-live="polite">
    {live.map(b => <div key={b.id} className={`observer-chyron-banner tone-${b.tone}`}><b>{b.tag}</b><span>{b.text}</span></div>)}
  </div>;
}
