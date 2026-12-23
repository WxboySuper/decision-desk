export const FRAME_W = 1600;
export const FRAME_H = 900;

/** Scale of the 1600x900 picture in a box. `fill` grows the frame to the box, so a full-screen animation leaves no margins. */
export function fitFrame(boxW: number, boxH: number, fill = false) {
  const scale = Math.min(boxW / FRAME_W, boxH / FRAME_H);
  return fill && scale > 0 ? { scale, width: boxW / scale, height: boxH / scale } : { scale, width: FRAME_W, height: FRAME_H };
}
