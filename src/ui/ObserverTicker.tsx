import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import type { TickerItem } from './observer-broadcast-types';
import { crawlItems } from './observer-ticker';

const CRAWL_REFRESH_MS = 15_000;

/** Lower third: the station tag, the latest desk headline, and a rolling crawl of key races and balance of power.
 *  Placeholder styling on purpose: the content and timing are the MVP, the look is for the graphics pass. */
export function ObserverTicker({ game, station, recent }: { game: Game; station: string; recent: TickerItem[] }) {
  const [crawl, setCrawl] = useState<TickerItem[]>(() => crawlItems(game, station));
  useEffect(() => {
    const refresh = () => setCrawl(crawlItems(game, station));
    refresh();
    const timer = window.setInterval(refresh, CRAWL_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [game, station]);
  const headline = recent[recent.length - 1];
  const text = useMemo(() => crawl.map(item => item.text).join('   ●   '), [crawl]);
  const seconds = Math.max(30, Math.round(text.length / 6));
  return <footer className="observer-ticker" aria-label="Election night ticker">
    <div className="observer-ticker-tag"><b>{station}</b><small>DECISION DESK</small></div>
    <div className="observer-ticker-body">
      {headline && <div className="observer-ticker-headline" key={headline.id} role="status">{headline.text}</div>}
      <div className="observer-ticker-crawl" aria-hidden="true"><div className="observer-ticker-track" style={{ animationDuration: `${seconds}s` }}><span>{text}</span><span>{text}</span></div></div>
      <ul className="observer-ticker-sr">{crawl.map(item => <li key={item.id}>{item.text}</li>)}</ul>
    </div>
  </footer>;
}
