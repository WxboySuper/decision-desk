import type {
  BannerSpec,
  Cue,
  CueAction,
  CueOverlay,
  LowerThirdSpec,
  OverlaySpec,
  Shot,
  TakeStep,
} from './broadcaster-types';
import { fmtCloseHour } from './format';

export function pollClosingReadyLabel(mode: 'live' | 'preview' | 'replay'): string {
  return mode === 'live' ? 'Ready countdown (polls close at :00)' : `Ready ${mode} (clock doesn't move)`;
}

export function pollClosingCue(closeT: number, t: number, heldCloseT: number | null): { kind: 'overlay'; overlay: Extract<OverlaySpec, { kind: 'closing' }>; label: string } {
  const mode = closeT === heldCloseT ? 'live' : closeT <= t ? 'replay' : 'preview';
  const name = mode === 'live' ? 'COUNTDOWN' : mode === 'preview' ? 'PREVIEW' : 'REPLAY';
  return { kind: 'overlay', overlay: { kind: 'closing', closeT, mode }, label: `POLLS CLOSING · ${name} · ${fmtCloseHour(closeT)}` };
}

export const primaryPartyName = (party: 'D' | 'R'): string => party === 'D' ? 'Democratic' : 'Republican';

export function delegateCountLabel(party?: 'D' | 'R'): string {
  return party ? `Delegate count · ${primaryPartyName(party)}` : 'Delegate count';
}

export function nightCue(date: string, feedId?: string): { kind: 'overlay'; overlay: Extract<OverlaySpec, { kind: 'night' }>; label: string } {
  return { kind: 'overlay', overlay: feedId ? { kind: 'night', date, feedId } : { kind: 'night', date }, label: `Night card · ${date}` };
}

export function nominationCue(party: 'D' | 'R', index: number, feedId?: string): { kind: 'overlay'; overlay: Extract<OverlaySpec, { kind: 'nomination' }>; label: string } {
  return { kind: 'overlay', overlay: feedId ? { kind: 'nomination', party, index, feedId } : { kind: 'nomination', party, index }, label: `Nomination · ${primaryPartyName(party)}` };
}

export const emptyCue = (): Cue => ({
  shot: null,
  lowerThird: null,
  banner: null,
  overlays: [],
  crawl: null,
  seq: 1,
});

export const cueAction = (cue: Cue, action: CueAction): Cue => {
  switch (action.kind) {
    case 'shot':
      return { ...cue, shot: action.shot };
    case 'lowerThird':
      return { ...cue, lowerThird: action.spec };
    case 'banner':
      return { ...cue, banner: action.spec };
    case 'crawl':
      return { ...cue, crawl: action.lines };
    case 'overlay': {
      const duplicate = cue.overlays.some(item => JSON.stringify(item.overlay) === JSON.stringify(action.overlay));
      if (duplicate) return cue;

      if (action.overlay.kind === 'calls') {
        const incoming = action.overlay;
        const overlappingIndex = cue.overlays.findIndex(item =>
          item.overlay.kind === 'calls' && item.overlay.feedIds.some(id => incoming.feedIds.includes(id)),
        );
        if (overlappingIndex >= 0) {
          const overlays = cue.overlays.slice();
          const previous = overlays[overlappingIndex]!;
          overlays[overlappingIndex] = { ...previous, overlay: incoming, label: action.label };
          return { ...cue, overlays };
        }
      }

      const overlay: CueOverlay = { id: `cue-${cue.seq}`, overlay: action.overlay, label: action.label };
      return { ...cue, overlays: [...cue.overlays, overlay], seq: cue.seq + 1 };
    }
  }
};

const removeSlot = <K extends 'shot' | 'lowerThird' | 'banner' | 'crawl'>(cue: Cue, key: K): Cue =>
  cue[key] === null ? cue : { ...cue, [key]: null };

export const removeShot = (cue: Cue): Cue => removeSlot(cue, 'shot');
export const removeLowerThird = (cue: Cue): Cue => removeSlot(cue, 'lowerThird');
export const removeBanner = (cue: Cue): Cue => removeSlot(cue, 'banner');
export const removeCrawl = (cue: Cue): Cue => removeSlot(cue, 'crawl');

export const removeOverlay = (cue: Cue, id: string): Cue => {
  const overlays = cue.overlays.filter(item => item.id !== id);
  return overlays.length === cue.overlays.length ? cue : { ...cue, overlays };
};

export const clearCue = (cue: Cue): Cue => ({ ...emptyCue(), seq: cue.seq });

export const clearGraphics = (cue: Cue): Cue => {
  if (cue.lowerThird === null && cue.banner === null && cue.overlays.length === 0 && cue.crawl === null) return cue;
  return { ...cue, lowerThird: null, banner: null, overlays: [], crawl: null };
};

export const isEmptyCue = (cue: Cue): boolean =>
  cue.shot === null && cue.lowerThird === null && cue.banner === null && cue.overlays.length === 0 && cue.crawl === null;

export const hasGraphics = (cue: Cue): boolean =>
  cue.lowerThird !== null || cue.banner !== null || cue.overlays.length > 0 || cue.crawl !== null;

const lowerThirdLabel = (spec: LowerThirdSpec): string => {
  if (spec.kind === 'auto') return 'AUTO';
  if (spec.kind === 'off') return 'OFF';
  if (spec.kind === 'balance') {
    const names: Record<typeof spec.chamber, string> = {
      PRES: 'PRESIDENT BALANCE', SEN: 'SENATE BALANCE', HOU: 'HOUSE BALANCE', GOV: 'GOVERNOR BALANCE',
    };
    return names[spec.chamber];
  }
  return `RACE · ${spec.contestId}`;
};

const bannerLabel = (spec: BannerSpec): string => spec.tag.trim() || spec.text.trim() || 'BANNER';

export const cueLabels = (
  cue: Cue,
  labelShot: (shot: Shot) => string,
): { key: 'shot' | 'lowerThird' | 'banner' | 'crawl' | string; label: string }[] => {
  const labels: { key: 'shot' | 'lowerThird' | 'banner' | 'crawl' | string; label: string }[] = [];
  if (cue.shot) {
    const shotText = labelShot(cue.shot);
    labels.push({ key: 'shot', label: `SHOT · ${cue.shot.kind === 'primary' && !shotText ? delegateCountLabel(cue.shot.party) : shotText}` });
  }
  if (cue.lowerThird) labels.push({ key: 'lowerThird', label: `LOWER THIRD · ${lowerThirdLabel(cue.lowerThird)}` });
  if (cue.banner) labels.push({ key: 'banner', label: `BANNER · ${bannerLabel(cue.banner)}` });
  if (cue.crawl) labels.push({ key: 'crawl', label: `CRAWL · ${cue.crawl.length} LINES` });
  for (const overlay of cue.overlays) labels.push({ key: overlay.id, label: overlay.label });
  return labels;
};

export const planTake = (cue: Cue, mode: 'all' | 'gfx'): { steps: TakeStep[]; rest: Cue } => {
  const steps: TakeStep[] = [];
  if (mode === 'all' && cue.shot) steps.push({ kind: 'shot', shot: cue.shot });
  if (cue.lowerThird) steps.push({ kind: 'lowerThird', spec: cue.lowerThird });
  if (cue.banner) steps.push({ kind: 'banner', spec: cue.banner });
  if (cue.crawl) steps.push({ kind: 'crawl', lines: cue.crawl });
  for (const item of cue.overlays) steps.push({ kind: 'overlay', overlay: item.overlay });

  const rest = mode === 'all' ? clearCue(cue) : clearGraphics(cue);
  return { steps, rest };
};

export const dropFeedIds = (cue: Cue, ids: readonly string[]): Cue => {
  if (ids.length === 0 || cue.overlays.length === 0) return cue;
  const dropped = new Set(ids);
  let changed = false;
  const overlays = cue.overlays.flatMap(item => {
    const overlay: OverlaySpec = item.overlay;
    if (overlay.kind === 'calls') {
      const feedIds = overlay.feedIds.filter(id => !dropped.has(id));
      if (feedIds.length === overlay.feedIds.length) return [item];
      changed = true;
      return feedIds.length ? [{ ...item, overlay: { ...overlay, feedIds } }] : [];
    }
    if ((overlay.kind === 'correction' || overlay.kind === 'alert' || overlay.kind === 'closing' ||
        overlay.kind === 'night' || overlay.kind === 'nomination') &&
        overlay.feedId !== undefined && dropped.has(overlay.feedId)) {
      changed = true;
      return [];
    }
    return [item];
  });
  return changed ? { ...cue, overlays } : cue;
};

/** When a take's picture changes relative to the graphics in the same take: `now` (before them), `after-graphics`
 *  (only once they are off) or `none` (the take has no picture change). */
export function takePictureTiming(steps: readonly TakeStep[], auto: boolean): 'none' | 'now' | 'after-graphics' {
  // Today an auto-feed take changes the picture straight away, ahead of its graphics.
  if (auto) return 'now';
  if (!steps.some(step => step.kind === 'shot')) return 'none';
  return steps.some(step => step.kind === 'overlay') ? 'after-graphics' : 'now';
}
