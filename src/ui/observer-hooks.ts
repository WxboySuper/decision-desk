import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Game } from '../sim/engine';
import type { ObserverEvent } from '../sim/observer-types';
import { observerScore } from './observer-audio';
import { playCue, type CueId } from './audio-cues';
import type { TickerItem } from './observer-broadcast-types';
import { bannerFor, type ChyronBanner } from './ObserverChyron';
import type { PartyControls } from './observer-party';
import { tickerForEvent } from './observer-ticker';

export type ObserverStingerKind = Parameters<typeof observerScore.stinger>[0];

/** Pure event-to-ticker and chyron banner mapping shared by general and primary observer desks. */
export function mapObserverFeedEvents(
  game: Game,
  events: ObserverEvent[],
  stationName: string,
  now = Date.now(),
): { items: TickerItem[]; banners: ChyronBanner[] } {
  const items: TickerItem[] = [];
  const banners: ChyronBanner[] = [];
  for (const e of events) {
    const item = tickerForEvent(game, e, stationName);
    if (!item) continue;
    items.push(item);
    if (!item.text) continue;
    if (e.kind === 'deskCall' && e.first) banners.push(bannerFor(e.id, 'FIRST TO CALL', item.text, 'first', now));
    else if (e.kind === 'rivalCall') banners.push(bannerFor(e.id, 'RIVAL CALL', item.text, 'rival', now));
    else if (e.kind === 'raceTooClose') banners.push(bannerFor(e.id, 'TOO CLOSE', item.text, 'close', now));
  }
  return { items, banners };
}

/** Tracks recent ticker items and chyron banners produced from ObserverEvent batches. */
export function useObserverFeed(game: Game, stationName: string) {
  const [recent, setRecent] = useState<TickerItem[]>([]);
  const [banners, setBanners] = useState<ChyronBanner[]>([]);
  const pushEvents = useCallback((events: ObserverEvent[]) => {
    const { items, banners: fresh } = mapObserverFeedEvents(game, events, stationName);
    if (items.length) setRecent(prev => [...prev, ...items].slice(-8));
    if (fresh.length) setBanners(prev => [...prev, ...fresh].slice(-6));
  }, [game, stationName]);
  return { recent, banners, pushEvents };
}

/** Manages observerScore mute subscriptions, gesture start, unmount stop, ducking, stingers, and intensity scaling. */
export function useObserverAudio({
  game,
  duckKey,
  stinger,
  openingTheme = false,
}: {
  game: Game;
  duckKey: string | null | undefined;
  stinger: { key: string; kind?: ObserverStingerKind; cue?: CueId | null } | null;
  openingTheme?: boolean;
}) {
  const musicMuted = useSyncExternalStore(observerScore.subscribe, observerScore.isMusicMuted, observerScore.isMusicMuted);
  const sfxMuted = useSyncExternalStore(observerScore.subscribe, observerScore.isSfxMuted, observerScore.isSfxMuted);

  useEffect(() => { observerScore.setOpeningTheme(openingTheme); }, [openingTheme]);

  useEffect(() => {
    const go = () => { void observerScore.start(); };
    go();
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
      observerScore.stop();
    };
  }, []);

  useEffect(() => {
    if (!duckKey) return;
    observerScore.duck(true);
    return () => observerScore.duck(false);
  }, [duckKey]);

  const stingerKey = stinger?.key ?? null;
  const stingerKind = stinger?.kind ?? null;
  const cue = stinger?.cue ?? null;
  useEffect(() => {
    if (!stingerKey) return;
    if (cue) playCue(cue);
    else if (stingerKind) observerScore.stinger(stingerKind);
  }, [stingerKey, stingerKind, cue]);

  // The arrangement fills out as the night fills up with calls.
  const calledShare = Math.round((game.calls.size / Math.max(1, game.contests.length)) * 20) / 20;
  useEffect(() => { observerScore.setIntensity(0.55 + 0.45 * calledShare); }, [calledShare]);

  const toggleMusic = useCallback(() => observerScore.setMusicMuted(!observerScore.isMusicMuted()), []);
  const toggleSfx = useCallback(() => observerScore.setSfxMuted(!observerScore.isSfxMuted()), []);
  return { musicMuted, sfxMuted, toggleMusic, toggleSfx };
}

/** Handles Space (play/pause) and 1-9 (playback speed) shortcuts when not typing or disabled. */
export function useObserverPlaybackKeys({
  game,
  party,
  disabled,
}: {
  game: Game;
  party?: PartyControls;
  disabled: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      if (disabled) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (party) party.setPlaying(!party.playing);
        else game.setPlaying(!game.playing);
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (party) party.setSpeed(idx);
        else game.setSpeed(idx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, party, disabled]);
}
