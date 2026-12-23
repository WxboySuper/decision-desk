import { useSyncExternalStore } from 'react';

/** One-shot request, made by the race list sidebar, for the live board map to zoom into a state. */
export interface MapZoomRequest { state: string; districtId?: string; n: number; at: number }

let current: MapZoomRequest | null = null;
const listeners = new Set<() => void>();

export function requestMapZoom(state: string) {
  current = { state, n: (current?.n ?? 0) + 1, at: Date.now() };
  listeners.forEach(listener => listener());
}
/** Open the county pieces inside a House district without opening the analysis drawer. */
export function requestHouseDistrictZoom(state: string, districtId: string) {
  current = { state, districtId, n: (current?.n ?? 0) + 1, at: Date.now() };
  listeners.forEach(listener => listener());
}
export function getMapZoomRequest(): MapZoomRequest | null { return current; }
export function useMapZoomRequest(): MapZoomRequest | null {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => current, () => null);
}
/** The office picked in the race list, so the board beside it shows the same one. */
export type BoardKindRequest = { kind: 'PRES' | 'SEN' | 'HOU' | 'GOV'; at: number };
let boardKind: BoardKindRequest | null = null;
export function requestBoardKind(kind: BoardKindRequest['kind']) {
  boardKind = { kind, at: Date.now() };
  listeners.forEach(listener => listener());
}
export function getBoardKindRequest(): BoardKindRequest | null { return boardKind; }
export function useBoardKindRequest(): BoardKindRequest | null {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => boardKind, () => null);
}
/** A request is only honored right after it is made, so a remounted map never replays an old one. */
export const ZOOM_REQUEST_MAX_AGE_MS = 1500;
