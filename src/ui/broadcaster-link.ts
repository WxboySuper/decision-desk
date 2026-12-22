import type { AirPatch, BroadcastAcceptedOp, BroadcastProgramOp, BroadcastRole, BroadcastStage, Picture } from '../shared/broadcast';
import type { NightEvent } from './broadcast-graphics-types';
import type { OverlaySpec, TakeStep, TransitionKind } from './broadcaster-types';

/** How a control room talks to a shared broadcast room. Without one, the control room runs solo.
 *
 *  Every browser in the room (crew and viewers) runs the same seeded night and rebuilds the broadcast by replaying
 *  the room's ordered log of accepted ops at the sim minute each was stamped. So an action never changes the
 *  picture directly: it is sent, the room accepts it, and everyone applies it together. */
export type DeskLink = {
  role: BroadcastRole;
  /** Send an op to the room. Rejections surface through `onError`. */
  send(op: BroadcastProgramOp): void;
  /** Accepted program ops, in room order. */
  ops: readonly BroadcastAcceptedOp[];
  /** The full log has arrived (a late joiner replays it before anything else). */
  logReady: boolean;
  /** The room's sim minute at this browser's playout time. */
  targetT(): number;
  /** Room wall time (ms) at playout: compare with an op's `effectiveMs` to tell old ops from new ones. */
  playoutNow(): number;
  /** Closing closeTs the room clock has released (played through at a hold), so browsers mark them handled. */
  releasedClosings?(): readonly number[];
  live: boolean;
  playing: boolean;
  speedIdx: number;
  /** A crew member's name, for pitches. */
  memberName?: (memberId: string) => string | undefined;
};

/** An op older than this when it is applied is caught up quietly: its effects without its animations. */
export const QUIET_AFTER_MS = 6_000;

/** Primary ops stop at the first stage change. Night ops start after the last one, which enters night. */
export function opsForStage<T extends { op: { kind: string } }>(ops: readonly T[], stage: BroadcastStage): T[] {
  const changes = ops.flatMap((entry, index) => entry.op.kind === 'next-stage' ? [index] : []);
  if (!changes.length) return stage === 'convention' || stage === 'recap' ? [] : [...ops];
  if (stage === 'primaries') return ops.slice(0, changes[0]);
  if (stage === 'night') return ops.slice(changes[changes.length - 1]! + 1);
  return [];
}

/** Which control-room views each crew job gets. Anchor, desk and viewer have their own screens. */
export const ROLE_VIEWS = {
  director: ['prep', 'director', 'rail', 'graphics', 'autofeed'],
  graphics: ['graphics', 'rail'],
  producer: ['prep', 'director', 'rail', 'autofeed'],
  anchor: [], desk: [], viewer: [],
} as const satisfies Record<BroadcastRole, readonly string[]>;

/** What each crew job airs itself. The director airs everything; anything else in a crew member's TAKE is pitched
 *  to the director. */
export function airsItself(role: BroadcastRole, kind: TakeStep['kind']): boolean {
  if (role === 'director') return true;
  if (role === 'graphics') return kind === 'lowerThird' || kind === 'crawl';
  if (role === 'producer') return kind === 'banner';
  return false;
}

/** One TAKE as a room op. `overlayTx` gives each graphic's resolved transition; `eventFor` attaches an event card's
 *  payload so browsers that never saw that event (they're sampled locally) can still play it. */
export function takeToOp(steps: TakeStep[], opts: {
  auto?: boolean;
  transition?: TransitionKind;
  overlayTx: (overlay: OverlaySpec) => TransitionKind;
  eventFor: (id: string) => NightEvent | undefined;
}): Extract<BroadcastProgramOp, { kind: 'take' }> | null {
  let picture: Picture | undefined = opts.auto ? { kind: 'auto' } : undefined;
  const graphics: AirPatch = {};
  for (const step of steps) {
    if (step.kind === 'shot') picture = { kind: 'manual', shot: step.shot };
    else if (step.kind === 'lowerThird') graphics.lowerThird = step.spec;
    else if (step.kind === 'banner') graphics.banner = step.spec;
    else if (step.kind === 'crawl') graphics.crawl = { kind: 'written', lines: step.lines.slice(0, 8).map(line => line.slice(0, 160)) };
    else {
      const spec = step.overlay.kind === 'event' ? { ...step.overlay, event: opts.eventFor(step.overlay.eventId) } : step.overlay;
      (graphics.overlays ??= []).push({ spec, transition: opts.overlayTx(step.overlay) });
    }
  }
  const hasGraphics = Object.keys(graphics).length > 0;
  if (!picture && !hasGraphics) return null;
  return {
    kind: 'take',
    ...(picture ? { picture, ...(opts.transition ? { transition: opts.transition } : {}) } : {}),
    ...(hasGraphics ? { graphics } : {}),
  };
}

/** A TAKE op back into the control room's steps. */
export function opToSteps(op: Extract<BroadcastProgramOp, { kind: 'take' }>): {
  auto: boolean;
  steps: TakeStep[];
  /** Transition per overlay step, by position among the overlays. */
  overlayTx: TransitionKind[];
  crawl: 'auto' | 'off' | null;
} {
  const steps: TakeStep[] = [];
  if (op.picture?.kind === 'manual') steps.push({ kind: 'shot', shot: op.picture.shot });
  const g = op.graphics;
  if (g?.lowerThird) steps.push({ kind: 'lowerThird', spec: g.lowerThird });
  if (g?.banner) steps.push({ kind: 'banner', spec: g.banner });
  if (g?.crawl?.kind === 'written') steps.push({ kind: 'crawl', lines: g.crawl.lines });
  for (const { spec } of g?.overlays ?? []) steps.push({ kind: 'overlay', overlay: spec });
  return {
    auto: op.picture?.kind === 'auto',
    steps,
    overlayTx: (g?.overlays ?? []).map(item => item.transition),
    crawl: g?.crawl && g.crawl.kind !== 'written' ? g.crawl.kind : null,
  };
}
