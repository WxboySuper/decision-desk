import {
  clearCue,
  clearGraphics,
  cueAction,
  cueLabels,
  delegateCountLabel,
  dropFeedIds,
  emptyCue,
  hasGraphics,
  isEmptyCue,
  nightCue,
  nominationCue,
  planTake,
  removeBanner,
  removeCrawl,
  removeLowerThird,
  removeOverlay,
  removeShot,
} from '../src/ui/broadcaster-cue';
import type { Cue, CueAction, OverlaySpec, Shot } from '../src/ui/broadcaster-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  }
  return value;
};
const apply = (cue: Cue, action: CueAction) => cueAction(freeze(cue), freeze(action));
const shot: Shot = { kind: 'race', contestId: 'GA-SEN' };
const projection: OverlaySpec = { kind: 'calls', feedIds: ['call-a', 'call-b'], method: 'graphic' };
const correction: OverlaySpec = { kind: 'correction', feedId: 'corr-a', method: 'crawl' };

const empty = emptyCue();
ok(isEmptyCue(empty) && empty.seq === 1 && !hasGraphics(empty), 'empty cue starts at seq 1 and has no graphics');

let cue = apply(empty, { kind: 'shot', shot });
cue = apply(cue, { kind: 'lowerThird', spec: { kind: 'balance', chamber: 'SEN' } });
cue = apply(cue, { kind: 'banner', spec: { tag: 'BREAKING NEWS', text: 'The race is called', tone: 'first' } });
cue = apply(cue, { kind: 'crawl', lines: ['Line one', 'Line two', 'Line three', 'Line four'] });
cue = apply(cue, { kind: 'overlay', overlay: projection, label: 'PROJECTION · GA-SEN' });
ok(cue.shot === shot && cue.lowerThird?.kind === 'balance' && cue.banner?.tag === 'BREAKING NEWS', 'cue actions replace the appropriate slots');
ok(cue.crawl?.length === 4 && cue.overlays[0]?.id === 'cue-1' && cue.seq === 2, 'crawl and overlays append with sequential ids');
ok(hasGraphics(cue) && !isEmptyCue(cue), 'graphics and shot are recognized as occupied');

const sameOverlay = apply(cue, { kind: 'overlay', overlay: { ...projection, feedIds: ['call-a', 'call-b'] }, label: 'duplicate' });
ok(sameOverlay === cue && sameOverlay.seq === 2, 'exact duplicate overlays do not append or advance seq');
const replacedCalls = apply(cue, { kind: 'overlay', overlay: { kind: 'calls', feedIds: ['call-b', 'call-c'], method: 'batch' }, label: 'BATCH · TWO CALLS' });
ok(replacedCalls.overlays.length === 1 && replacedCalls.overlays[0]?.id === 'cue-1', 'overlapping calls replace the existing overlay in place');
ok(replacedCalls.overlays[0]?.label === 'BATCH · TWO CALLS' && replacedCalls.seq === cue.seq, 'calls replacement updates the label and keeps seq');
const distinctOverlay = apply(replacedCalls, { kind: 'overlay', overlay: correction, label: 'CORRECTION' });
ok(distinctOverlay.overlays.map(item => item.id).join(',') === 'cue-1,cue-2' && distinctOverlay.seq === 3, 'new overlays append and advance seq');

const labels = cueLabels(cue, item => item.kind === 'race' ? item.contestId : item.kind === 'chamber' ? item.view : item.kind === 'primary' ? delegateCountLabel(item.party) : item.kind === 'house-state' ? `${item.state} House districts` : item.board);
ok(labels.map(item => item.label).join('|') === 'SHOT · GA-SEN|LOWER THIRD · SENATE BALANCE|BANNER · BREAKING NEWS|CRAWL · 4 LINES|PROJECTION · GA-SEN', 'cue labels follow slots and overlay order with readable text');
ok(labels[4]?.key === 'cue-1', 'overlay label keys are overlay ids');

const all = planTake(cue, 'all');
ok(all.steps.map(step => step.kind).join(',') === 'shot,lowerThird,banner,crawl,overlay', 'TAKE ALL orders shot, graphics, then overlays');
ok(isEmptyCue(all.rest) && all.rest.seq === cue.seq, 'TAKE ALL clears cue content while retaining seq');
const gfx = planTake(cue, 'gfx');
ok(gfx.steps.map(step => step.kind).join(',') === 'lowerThird,banner,crawl,overlay', 'TAKE GFX omits the shot');
ok(gfx.rest.shot === shot && !hasGraphics(gfx.rest), 'TAKE GFX leaves only the shot cued');
const noShot = planTake({ ...cue, shot: null }, 'all');
ok(noShot.steps[0]?.kind === 'lowerThird', 'TAKE ALL works when no shot is cued');

const removals = removeShot(cue);
ok(removals.shot === null && removals.lowerThird === cue.lowerThird, 'removeShot clears only the shot');
ok(removeLowerThird(cue).lowerThird === null && removeBanner(cue).banner === null, 'lower third and banner can be removed individually');
ok(removeCrawl(cue).crawl === null && removeOverlay(cue, 'cue-1').overlays.length === 0, 'crawl and an overlay can be removed individually');
ok(removeOverlay(cue, 'missing') === cue, 'removing a missing overlay is a no-op');
const cleared = clearCue(cue);
ok(isEmptyCue(cleared) && cleared.seq === cue.seq, 'CLEAR empties all cue slots and keeps seq');
const graphicsCleared = clearGraphics(cue);
ok(graphicsCleared.shot === shot && !hasGraphics(graphicsCleared), 'clearGraphics preserves only the shot');
ok(clearGraphics(graphicsCleared) === graphicsCleared, 'clearing already-empty graphics is a no-op');

let withFeeds = emptyCue();
withFeeds = apply(withFeeds, { kind: 'overlay', overlay: { kind: 'calls', feedIds: ['a', 'b', 'c'], method: 'batch' }, label: 'BATCH' });
withFeeds = apply(withFeeds, { kind: 'overlay', overlay: { kind: 'correction', feedId: 'd', method: 'graphic' }, label: 'CORRECTION' });
withFeeds = apply(withFeeds, { kind: 'overlay', overlay: { kind: 'alert', feedId: 'e' }, label: 'ALERT' });
withFeeds = apply(withFeeds, { kind: 'overlay', overlay: { kind: 'closing', closeT: 90, mode: 'live', feedId: 'f' }, label: 'CLOSING' });
withFeeds = apply(withFeeds, { kind: 'overlay', overlay: { kind: 'closing', closeT: 100, mode: 'preview' }, label: 'PREVIEW' });
const partialDrop = dropFeedIds(freeze(withFeeds), ['b', 'd', 'e', 'f']);
ok(partialDrop.overlays.length === 2 && partialDrop.overlays[0]?.overlay.kind === 'calls', 'feed drops trim calls and remove matching correction, alert, and closing');
if (partialDrop.overlays[0]?.overlay.kind === 'calls') {
  ok(partialDrop.overlays[0].overlay.feedIds.join(',') === 'a,c', 'calls retain feed ids that were not dropped');
}
ok(partialDrop.overlays[1]?.label === 'PREVIEW' && partialDrop.seq === withFeeds.seq, 'closing without a matching feed id remains cued');
const fullDrop = dropFeedIds(partialDrop, ['a', 'c']);
ok(fullDrop.overlays.length === 1 && fullDrop.overlays[0]?.label === 'PREVIEW', 'calls overlay is removed when its last feed id is dropped');
ok(dropFeedIds(withFeeds, []).overlays === withFeeds.overlays, 'empty feed-id drop is a no-op');

// Primary season kinds: delegate shot, night card and nomination overlays.
ok(delegateCountLabel() === 'Delegate count' && delegateCountLabel('D') === 'Delegate count · Democratic' && delegateCountLabel('R') === 'Delegate count · Republican', 'delegate count labels carry the party when one is set');
ok(nightCue('2028-02-03', 'night:2028-02-03').label === 'Night card · 2028-02-03', 'night cue labels the card with its date');
ok(nominationCue('R', 2, 'nominee:R').label === 'Nomination · Republican', 'nomination cue labels the party');
let primaryCue = apply(empty, { kind: 'shot', shot: { kind: 'primary', view: 'delegates', party: 'D' } });
primaryCue = apply(primaryCue, nightCue('2028-02-03', 'night:2028-02-03'));
primaryCue = apply(primaryCue, nominationCue('D', 1, 'nominee:D'));
primaryCue = apply(primaryCue, { kind: 'overlay', overlay: { kind: 'night', date: '2028-02-10' }, label: 'Night card · 2028-02-10' });
const primaryLabels = cueLabels(primaryCue, item => item.kind === 'primary' ? delegateCountLabel(item.party) : item.kind === 'race' ? item.contestId : item.kind === 'chamber' ? item.view : item.kind === 'house-state' ? `${item.state} House districts` : item.board);
ok(primaryLabels[0]?.label === 'SHOT · Delegate count · Democratic', 'cue labels read the delegate shot through the label callback');
ok(primaryLabels.map(item => item.label).includes('Night card · 2028-02-03') && primaryLabels.map(item => item.label).includes('Nomination · Democratic'), 'cue labels carry night and nomination overlay labels');
const primaryTake = planTake(primaryCue, 'all');
ok(primaryTake.steps.map(step => step.kind).join(',') === 'shot,overlay,overlay,overlay', 'TAKE ALL plans the delegate shot then night and nomination overlays');
const plannedShot = primaryTake.steps[0];
ok(plannedShot?.kind === 'shot' && plannedShot.shot.kind === 'primary', 'planned shot is the delegate count');
const plannedNight = primaryTake.steps[1];
const plannedNomination = primaryTake.steps[2];
ok(plannedNight?.kind === 'overlay' && plannedNight.overlay.kind === 'night' && plannedNomination?.kind === 'overlay' && plannedNomination.overlay.kind === 'nomination', 'planned overlays keep night and nomination kinds');
const primaryGfx = planTake(primaryCue, 'gfx');
ok(primaryGfx.steps.map(step => step.kind).join(',') === 'overlay,overlay,overlay' && primaryGfx.rest.shot?.kind === 'primary', 'TAKE GFX leaves the delegate shot cued');
const droppedPrimary = dropFeedIds(freeze(primaryCue), ['night:2028-02-03', 'nominee:D']);
ok(droppedPrimary.overlays.length === 1 && droppedPrimary.overlays[0]?.label === 'Night card · 2028-02-10', 'feed drops remove matching night and nomination overlays and keep one without a feed id');
ok(dropFeedIds(primaryCue, ['missing']) === primaryCue, 'dropping an unknown feed id from primary overlays is a no-op');

console.log(`broadcaster cue tests passed (${checks} checks)`);
