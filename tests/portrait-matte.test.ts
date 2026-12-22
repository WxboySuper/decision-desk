import { applyPortraitMatte, decontaminatePortraitEdges, portraitBounds, portraitInputSize } from '../src/ui/portrait-matte';

let checks = 0;
function assert(condition: unknown, message: string) { checks++; if (!condition) throw new Error(message); }
function equal(actual: unknown, expected: unknown, message: string) { assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`); }
function throws(action: () => unknown, message: string) { let didThrow = false; try { action(); } catch { didThrow = true; } assert(didThrow, message); }

function pixels(width: number, height: number, alpha: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([92, 131, 187, alpha(x, y)], (y * width + x) * 4);
  return data;
}

// Preserve the original RGB, semi-transparent hair, and existing cutout alpha.
const source = new Uint8ClampedArray([11, 22, 33, 255, 44, 55, 66, 128, 77, 88, 99, 0, 12, 34, 56, 255]);
const mask = new Uint8ClampedArray([25, 25, 25, 255, 128, 128, 128, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
const maskBefore = Array.from(mask);
applyPortraitMatte(source, mask);
equal(Array.from(source), [11, 22, 33, 25, 44, 55, 66, 64, 77, 88, 99, 0, 12, 34, 56, 255], 'Soft alpha must multiply, not replace or threshold original alpha');
equal(Array.from(mask), maskBefore, 'Applying the mask must not mutate the mask');
const fringe = pixels(7, 1, () => 255);
const fringeMask = pixels(7, 1, () => 255);
const edgeValues = [0, 1, 12, 64, 127, 254, 255];
edgeValues.forEach((value, i) => { fringeMask[i * 4] = value; });
applyPortraitMatte(fringe, fringeMask);
equal(edgeValues.map((_, i) => fringe[i * 4 + 3]), edgeValues, 'Hair-edge opacity levels must remain continuous');
throws(() => applyPortraitMatte(new Uint8ClampedArray(4), new Uint8ClampedArray(8)), 'Mismatched buffers must be rejected');
throws(() => applyPortraitMatte(new Uint8ClampedArray(0), new Uint8ClampedArray(0)), 'Empty masks must be rejected');
throws(() => applyPortraitMatte(new Uint8ClampedArray(3), new Uint8ClampedArray(3)), 'Incomplete RGBA pixels must be rejected');

// Cropping retains a breathing margin and clamps it to the original canvas.
equal(portraitBounds(pixels(100, 80, (x, y) => x >= 30 && x <= 59 && y >= 20 && y <= 69 ? 255 : 0), 100, 80),
  { left: 28, top: 18, width: 34, height: 54 }, 'Crop bounds must include the foreground and surrounding margin');
equal(portraitBounds(pixels(40, 32, () => 255), 40, 32), { left: 0, top: 0, width: 40, height: 32 }, 'An edge-to-edge portrait must stay within the image');
const softHair = pixels(100, 100, (x, y) => x >= 40 && x <= 59 && y >= 20 && y <= 79 ? 255 : x === 35 && y === 19 ? 13 : 0);
equal(portraitBounds(softHair, 100, 100), { left: 33, top: 17, width: 29, height: 65 }, 'Low-opacity hair outside the solid silhouette must remain in the crop');
equal(portraitBounds(pixels(20, 20, (x, y) => x <= 9 && y <= 9 ? 255 : 0), 20, 20),
  { left: 0, top: 0, width: 11, height: 11 }, 'Foreground touching top and left edges must not produce negative coordinates');
throws(() => portraitBounds(pixels(100, 100, () => 0), 100, 100), 'An empty segmentation must not be saved');
throws(() => portraitBounds(pixels(100, 100, (x, y) => x === 50 && y === 50 ? 255 : 0), 100, 100), 'A stray segmentation speck must not become a giant portrait');
throws(() => portraitBounds(pixels(100, 100, () => 20), 100, 100), 'A transparent haze without a solid person must be rejected');
throws(() => portraitBounds(new Uint8ClampedArray(4), 10, 10), 'Incomplete image buffers must be rejected before scanning');
throws(() => portraitBounds(new Uint8ClampedArray(8), 1, 1), 'Mismatched image dimensions must be rejected');

// Preserve sensible model dimensions even for very small or unusually wide images.
equal(portraitInputSize(512, 512), { width: 512, height: 512 }, 'A model-sized square stays unchanged');
equal(portraitInputSize(1000, 2000), { width: 512, height: 1024 }, 'A tall portrait respects the model long-edge cap');
equal(portraitInputSize(2000, 1000), { width: 1024, height: 512 }, 'A landscape photo respects the model long-edge cap');
for (const [width, height] of [[1, 1], [1, 10000], [10000, 1], [12, 27], [720, 1280], [1000000, 1000000], [Number.MAX_SAFE_INTEGER, 1]]) {
  const output = portraitInputSize(width, height);
  assert(Number.isFinite(output.width) && Number.isFinite(output.height), 'Output dimensions must be finite');
  assert(output.width >= 32 && output.height >= 32 && output.width <= 1024 && output.height <= 1024, 'Output dimensions must be bounded for memory safety');
  assert(output.width % 32 === 0 && output.height % 32 === 0, 'Model dimensions must be divisible by 32');
}
for (const [width, height] of [[0, 1], [1, 0], [-1, 10], [10, -1], [NaN, 10], [10, Infinity]]) {
  throws(() => portraitInputSize(width, height), 'Invalid input dimensions must be rejected');
  throws(() => portraitBounds(new Uint8ClampedArray(4), width, height), 'Invalid crop dimensions must be rejected');
}

// A pale-haired subject photographed against a red background should lose the
// pink edge tint while retaining the exact softness and all opaque detail.
const pinkFringe = pixels(100, 100, (x, y) => x >= 40 && x <= 59 && y >= 20 && y <= 79 ? 255 : 0);
for (let i = 0; i < pinkFringe.length; i += 4) pinkFringe.set([230, 225, 200], i);
const lowEdge = (30 * 100 + 39) * 4, highEdge = (35 * 100 + 39) * 4, distant = (40 * 100 + 36) * 4;
pinkFringe.set([230, 140, 140, 40], lowEdge);
pinkFringe.set([230, 140, 140, 210], highEdge);
pinkFringe.set([230, 140, 140, 80], distant);
const beforeCleanup = new Uint8ClampedArray(pinkFringe);
decontaminatePortraitEdges(pinkFringe, 100, 100);
assert(pinkFringe[lowEdge + 1] > beforeCleanup[lowEdge + 1] && pinkFringe[lowEdge + 2] > beforeCleanup[lowEdge + 2], 'Pink hair fringes must move toward the nearby neutral foreground color');
assert(pinkFringe[lowEdge + 1] - 140 > pinkFringe[highEdge + 1] - 140, 'Low-opacity edges must receive stronger color cleanup');
equal(Array.from(pinkFringe.slice(distant, distant + 4)), Array.from(beforeCleanup.slice(distant, distant + 4)), 'Distant translucent details must not borrow unrelated foreground colors');
assert(Array.from({ length: 10000 }, (_, i) => pinkFringe[i * 4 + 3] === beforeCleanup[i * 4 + 3]).every(Boolean), 'Color cleanup must preserve every alpha byte');
assert(Array.from({ length: 10000 }, (_, i) => beforeCleanup[i * 4 + 3] !== 255 || [0, 1, 2].every(channel => pinkFringe[i * 4 + channel] === beforeCleanup[i * 4 + channel])).every(Boolean), 'Fully opaque faces, clothes, and hair must retain every RGB byte');
assert(Array.from({ length: 10000 }, (_, i) => beforeCleanup[i * 4 + 3] !== 0 || [0, 1, 2].every(channel => pinkFringe[i * 4 + channel] === beforeCleanup[i * 4 + channel])).every(Boolean), 'Fully transparent pixels must not be recolored');

const bottomRightSeed = pixels(10, 10, () => 0);
bottomRightSeed.set([180, 190, 200, 255], (9 * 10 + 9) * 4);
bottomRightSeed.set([255, 80, 80, 50], (8 * 10 + 8) * 4);
decontaminatePortraitEdges(bottomRightSeed, 10, 10);
assert(bottomRightSeed[(8 * 10 + 8) * 4 + 1] > 80, 'Reverse-pass propagation must reach edges above and left of a foreground seed');
const noRowWrap = pixels(10, 10, () => 0);
noRowWrap.set([20, 230, 40, 255], 9 * 4);
noRowWrap.set([230, 20, 40, 100], 10 * 4);
decontaminatePortraitEdges(noRowWrap, 10, 10);
equal(Array.from(noRowWrap.slice(10 * 4, 11 * 4)), [230, 20, 40, 100], 'Nearest-color search must not wrap across image rows');

for (const alpha of [0, 128, 245, 255]) {
  const flat = pixels(13, 17, () => alpha), copy = Array.from(flat);
  decontaminatePortraitEdges(flat, 13, 17);
  equal(Array.from(flat), copy, 'Images without both soft edges and confident foreground must remain unchanged');
}
throws(() => decontaminatePortraitEdges(new Uint8ClampedArray(4), 10, 10), 'Color cleanup must reject incomplete image buffers');
throws(() => decontaminatePortraitEdges(new Uint8ClampedArray(0), 0, 0), 'Color cleanup must reject empty images');
throws(() => decontaminatePortraitEdges(new Uint8ClampedArray(4), 1, Infinity), 'Color cleanup must reject invalid dimensions before scanning');

console.log(`Portrait matte: ${checks} checks passed for soft edges, alpha preservation, color cleanup, safe crops, dimensions, and invalid masks.`);
