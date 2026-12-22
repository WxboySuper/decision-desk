/** Keep soft hair edges and any transparency supplied by the player. */
export function applyPortraitMatte(rgba: Uint8ClampedArray, matte: Uint8ClampedArray) {
  if (!rgba.length || rgba.length % 4 || rgba.length !== matte.length) throw new Error('Portrait and mask sizes do not match.');
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = Math.round(rgba[i] * matte[i - 3] / 255);
}

/** Reduce old-background color in soft edges without changing the matte or opaque detail.
 * Call only for newly inferred cutouts, never for an already-transparent upload.
 */
export function decontaminatePortraitEdges(rgba: Uint8ClampedArray, width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || rgba.length !== width * height * 4) throw new Error('Invalid portrait dimensions.');
  const count = width * height;
  const radius = Math.max(2, Math.min(32, Math.round(Math.min(width, height) * .02)));
  const radiusSquared = radius * radius;
  const nearest = new Int32Array(count); nearest.fill(-1);
  const distance = new Uint16Array(count); distance.fill(radiusSquared + 1);
  let seeds = 0, edges = 0;
  for (let i = 0; i < count; i++) {
    const alpha = rgba[i * 4 + 3];
    if (alpha >= 245) { nearest[i] = i; distance[i] = 0; seeds++; }
    else if (alpha > 0) edges++;
  }
  if (!seeds || !edges) return;

  // Two bounded chamfer passes propagate a nearby opaque foreground color. Each
  // pixel visits at most eight neighbors; work does not grow with the search area.
  const consider = (index: number, x: number, y: number, neighbor: number) => {
    const seed = nearest[neighbor];
    if (seed < 0) return;
    const dx = seed % width - x, dy = Math.floor(seed / width) - y;
    const squared = dx * dx + dy * dy;
    if (squared < distance[index]) { distance[index] = squared; nearest[index] = seed; }
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!distance[i]) continue;
    if (x > 0) consider(i, x, y, i - 1);
    if (y > 0) {
      if (x > 0) consider(i, x, y, i - width - 1);
      consider(i, x, y, i - width);
      if (x + 1 < width) consider(i, x, y, i - width + 1);
    }
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x;
    if (!distance[i]) continue;
    if (x + 1 < width) consider(i, x, y, i + 1);
    if (y + 1 < height) {
      if (x + 1 < width) consider(i, x, y, i + width + 1);
      consider(i, x, y, i + width);
      if (x > 0) consider(i, x, y, i + width - 1);
    }
  }
  for (let i = 0; i < count; i++) {
    const pixel = i * 4, alpha = rgba[pixel + 3], seed = nearest[i];
    if (alpha === 0 || alpha >= 245 || seed < 0 || distance[i] > radiusSquared) continue;
    // Fine, nearly transparent hair receives stronger cleanup. Confident hair
    // detail stays close to its original RGB; alpha remains exactly unchanged.
    const strength = .85 * Math.sqrt(1 - alpha / 245);
    for (let channel = 0; channel < 3; channel++) rgba[pixel + channel] = Math.round(rgba[pixel + channel] * (1 - strength) + rgba[seed * 4 + channel] * strength);
  }
}

export function portraitInputSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error('Invalid portrait dimensions.');
  const scale = Math.min(512 / Math.min(width, height), 1024 / Math.max(width, height));
  return { width: Math.max(32, Math.round(width * scale / 32) * 32), height: Math.max(32, Math.round(height * scale / 32) * 32) };
}

export function portraitBounds(rgba: Uint8ClampedArray, width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || rgba.length !== width * height * 4) throw new Error('Invalid portrait dimensions.');
  let left = width, top = height, right = -1, bottom = -1, solid = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const alpha = rgba[(y * width + x) * 4 + 3];
    if (alpha > 12) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    if (alpha > 127) solid++;
  }
  if (right < left || solid < width * height * .005) throw new Error('No clear person found. Try a closer portrait, or keep the original.');
  const pad = Math.ceil(Math.max(width, height) * .015);
  left = Math.max(0, left - pad); top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad); bottom = Math.min(height - 1, bottom + pad);
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}
