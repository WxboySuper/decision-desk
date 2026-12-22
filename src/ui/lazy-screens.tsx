import { lazy, Suspense, type ReactNode } from 'react';

/** Loading block shown while a lazily loaded screen or dialog is fetched. Uses the same `.geoload`
 *  styling as the map and multiplayer loading states: muted text on the page background. */
export function LoadingFallback({ label = 'Loading…' }: { label?: string }) {
  return <div className="geoload" role="status">{label}</div>;
}

/** Suspense boundary for lazy screens and dialogs. Keeps the surrounding UI in place while one chunk loads. */
export function LazyBoundary({ label = 'Loading…', children }: { label?: string; children: ReactNode }) {
  return <Suspense fallback={<LoadingFallback label={label} />}>{children}</Suspense>;
}

export const LazyPrimaryDesk = lazy(() => import('./PrimaryDesk').then(m => ({ default: m.PrimaryDesk })));
export const LazyCycleDesk = lazy(() => import('./CycleDesk').then(m => ({ default: m.CycleDesk })));
export const LazyLabPanel = lazy(() => import('./LabPanel').then(m => ({ default: m.LabPanel })));
export const LazyReport = lazy(() => import('./Report').then(m => ({ default: m.Report })));
export const LazyContingentElection = lazy(() => import('./ContingentElection').then(m => ({ default: m.ContingentElection })));
export const LazyObserverDesk = lazy(() => import('./ObserverDesk').then(m => ({ default: m.ObserverDesk })));
export const LazyObserverHarness = lazy(() => import('./ObserverHarness').then(m => ({ default: m.ObserverHarness })));
export const LazyBroadcasterRoute = lazy(() => import('./BroadcasterDesk').then(m => ({ default: m.BroadcasterRoute })));
export const LazyProducedGeneral = lazy(() => import('./BroadcasterCycle').then(m => ({ default: m.ProducedGeneral })));
export const LazyBroadcastRoomRoute = lazy(() => import('./BroadcastRoom').then(m => ({ default: m.BroadcastRoomRoute })));
export const LazyBroadcastOutput = lazy(() => import('./BroadcastOutput').then(m => ({ default: m.BroadcastOutput })));
export const LazyObserverAudioHarness = lazy(() => import('./ObserverAudioHarness').then(m => ({ default: m.ObserverAudioHarness })));
export const LazyMpGame = lazy(() => import('./mp/MpGame').then(m => ({ default: m.MpGame })));
export const LazyWatchGame = lazy(() => import('./mp/WatchGame').then(m => ({ default: m.WatchGame })));
export const LazyWatchCycleGame = lazy(() => import('./mp/WatchCycleGame').then(m => ({ default: m.WatchCycleGame })));
export const LazySavesDialog = lazy(() => import('./SavesDialog').then(m => ({ default: m.SavesDialog })));
export const LazyTutorial = lazy(() => import('./Tutorial').then(m => ({ default: m.Tutorial })));
export const LazyHowToPlay = lazy(() => import('./Tutorial').then(m => ({ default: m.HowToPlay })));
export const LazyPortraitEditor = lazy(() => import('./PortraitEditor').then(m => ({ default: m.PortraitEditor })));
