import { takePictureTiming } from '../src/ui/broadcaster-cue';
import type { OverlaySpec, Shot, TakeStep } from '../src/ui/broadcaster-types';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

const shot: Shot = { kind: 'chamber', view: 'president' };
const countdown: OverlaySpec = { kind: 'closing', closeT: 20, mode: 'live' };
const pictureStep: TakeStep = { kind: 'shot', shot };
const graphicStep: TakeStep = { kind: 'overlay', overlay: countdown };

// A take must never change the picture ahead of a graphic in the same take: the picture waits until the
// graphic is off, so no other picture shows before (or through) the countdown, call or card.
ok(takePictureTiming([pictureStep, graphicStep], false) === 'after-graphics', 'a shot taken with a countdown waits until the graphics are off');
ok(takePictureTiming([graphicStep], true) === 'after-graphics', 'an auto-feed take with a countdown waits until the graphics are off, not cut to the feed first');
ok(takePictureTiming([pictureStep], true) === 'now', 'an auto-feed take with no graphics still changes the picture');
ok(takePictureTiming([pictureStep], false) === 'now', 'a plain shot take changes the picture now');
ok(takePictureTiming([graphicStep], false) === 'none', 'a graphic-only take changes no picture');

console.log(`broadcaster take order: ${checks} checks passed`);
