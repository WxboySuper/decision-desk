export const FRAME_W = 1600;
export const FRAME_H = 900;

/** Scale of the 1600x900 picture in a box. The picture is always 16:9; a box of another shape letterboxes it. */
export function fitFrame(boxW: number, boxH: number) {
  return { scale: Math.min(boxW / FRAME_W, boxH / FRAME_H), width: FRAME_W, height: FRAME_H };
}
