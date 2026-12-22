import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { NightEvent } from './broadcast-graphics-types';
import type { FeedItem, OverlaySpec } from './broadcaster-types';
import { CallGraphic } from './CallGraphic';
import { EventCard } from './EventCards';
import { ObserverBatchCard } from './ObserverBatchCard';
import { bannerFor, ObserverChyron } from './ObserverChyron';
import { ObserverClosing } from './ObserverClosing';
import { ObserverLeadIn } from './ObserverLeadIn';
import { PresidentialProjection } from './PresidentialProjection';
import { closingsAt } from './election-bulletins';
import { CallPresentationQueue } from './presidential-projection';

type Station = { name: string; color: string; accent?: string };
type CallItem = Extract<FeedItem, { kind: 'call' }>;
const idle = () => {};

function CallPreview({ game, air, items, overlay, station }: {
  game: Game; air: Game; items: CallItem[];
  overlay: Extract<OverlaySpec, { kind: 'calls' }>; station: Station;
}) {
  const [preview] = useState(() => {
    const calls = new Map(air.calls);
    const view = new Proxy(air, {
      get: (target, key, receiver) => key === 'calls' ? calls : Reflect.get(target, key, receiver),
    });
    const presentations = new CallPresentationQueue(view);
    for (const item of items) {
      const call = game.calls.get(item.contestId);
      if (call) calls.set(item.contestId, call);
    }
    presentations.present(items.map(item => item.contestId));
    return { view, winner: presentations.entries.find(entry => entry.kind === 'president') };
  });
  const [alert, setAlert] = useState(overlay.style === 'alert' && overlay.method === 'graphic');
  const [showWinner, setShowWinner] = useState(false);
  const finishAlert = useCallback(() => setAlert(false), []);
  const item = items[0];
  const contest = air.byId.get(item?.contestId);
  useEffect(() => {
    if (!preview.winner || alert) return;
    const timer = window.setTimeout(() => setShowWinner(true), overlay.method === 'graphic' ? 9500 : 3000);
    return () => window.clearTimeout(timer);
  }, [preview.winner, alert, overlay.method]);
  if (showWinner && preview.winner?.kind === 'president') {
    return <PresidentialProjection embedded game={preview.view} announcement={preview.winner.announcement} network={station.name} onContinue={idle} />;
  }
  if (!item || !contest) return null;
  if (alert) return <ObserverLeadIn game={air} item={item} station={station.name} onDone={finishAlert} />;
  if (overlay.method === 'batch') return <ObserverBatchCard game={preview.view} contestIds={items.map(call => call.contestId)} station={station.name} />;
  if (overlay.method === 'banner') return <ObserverChyron stillAt={0} banners={[bannerFor(item.id, item.first ? 'FIRST TO CALL' : 'PROJECTION',
    `${station.name} PROJECTS: ${contest.cands[item.cand]?.name ?? ''} wins ${contest.title}`, 'first')]} />;
  if (overlay.method === 'graphic') return <CallGraphic embedded game={air} contestId={item.contestId}
    displayCall={{ candidateIndex: item.cand, network: station.name }} onContinue={idle} />;
  return <div className="bcr-preview-crawl">{station.name} PROJECTS: {contest.cands[item.cand]?.name} wins {contest.title}</div>;
}

export function BroadcasterOverlayPreview({ game, air, overlay, feed, events, station }: {
  game: Game; air: Game; overlay: OverlaySpec; feed: FeedItem[]; events: NightEvent[]; station: Station;
}) {
  let graphic: ReactNode;
  switch (overlay.kind) {
    case 'closing':
      graphic = <ObserverClosing game={game} closeT={overlay.closeT} states={closingsAt(game, overlay.closeT)} advanceClock={false} />;
      break;
    case 'event': {
      const event = events.find(item => item.id === overlay.eventId);
      graphic = event && <EventCard event={event} game={air} station={station} />;
      break;
    }
    case 'calls': {
      const items = overlay.feedIds.map(id => feed.find(item => item.id === id)).filter((item): item is CallItem => item?.kind === 'call');
      graphic = <CallPreview game={game} air={air} items={items} overlay={overlay} station={station} />;
      break;
    }
    case 'correction': {
      const item = feed.find(item => item.id === overlay.feedId);
      const contest = item?.kind === 'retraction' ? air.byId.get(item.contestId) : undefined;
      if (item?.kind === 'retraction' && contest) graphic = overlay.method === 'crawl'
        ? <div className="bcr-preview-crawl">CORRECTION: {station.name} RETRACTS ITS CALL IN {contest.title}</div>
        : <CallGraphic embedded game={air} contestId={item.contestId} displayCall={{ candidateIndex: item.cand, network: station.name, incorrect: true }} onContinue={idle} />;
      break;
    }
    case 'alert': {
      const item = feed.find(item => item.id === overlay.feedId);
      if (item?.kind !== 'rival' && item?.kind !== 'tooClose') break;
      const contest = air.byId.get(item.contestId);
      if (contest) graphic = <ObserverChyron stillAt={0} banners={[item.kind === 'rival'
        ? bannerFor(item.id, 'RIVAL CALL', `${item.network} projects ${contest.cands[item.cand]?.name ?? ''} in ${contest.title}`, 'rival')
        : bannerFor(item.id, 'TOO CLOSE', `${contest.title} is too close to call`, 'close')]} />;
      break;
    }
  }
  return <div className="bcr-overlay-preview" inert>{graphic}</div>;
}
