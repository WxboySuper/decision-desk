import { useSyncExternalStore } from 'react';
import { observerScore } from './observer-audio';

/** Sound effects on or off, on the call graphics a player sits through. Shares the observer desk's setting. */
export function CueMuteButton() {
  const muted = useSyncExternalStore(observerScore.subscribe, observerScore.isSfxMuted, observerScore.isSfxMuted);
  return <button type="button" className="btn" aria-pressed={!muted} onClick={() => observerScore.setSfxMuted(!muted, false)}>{muted ? 'Sound off' : 'Sound on'}</button>;
}
