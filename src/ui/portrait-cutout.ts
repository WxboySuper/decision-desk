import { applyPortraitMatte, decontaminatePortraitEdges, portraitBounds, portraitInputSize } from './portrait-matte';

const MAX_FILE = 20 * 1024 * 1024;
const abortError = () => new DOMException('Portrait editing cancelled.', 'AbortError');
const canvas = (width: number, height: number) => { const result = document.createElement('canvas'); result.width = width; result.height = height; return result; };

export async function decodePortrait(blob: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  if (!/^image\/(jpeg|png|webp|avif|gif)$/.test(blob.type)) throw new Error('Choose a JPG, PNG, WebP, AVIF, or GIF portrait.');
  if (blob.size > MAX_FILE) throw new Error('Choose a portrait under 20 MB.');
  if (signal?.aborted) throw abortError();
  const url = URL.createObjectURL(blob), image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      const abort = () => { image.src = ''; reject(abortError()); };
      signal?.addEventListener('abort', abort, { once: true });
      const cleanup = () => signal?.removeEventListener('abort', abort);
      image.onload = () => { cleanup(); resolve(); }; image.onerror = () => { cleanup(); reject(new Error('This image could not be opened. Try saving it as a JPG or PNG.')); };
      image.src = url;
    });
    if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error('Choose a portrait smaller than 40 megapixels.');
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function infer(pixels: Float32Array, width: number, height: number, signal: AbortSignal, progress: (text: string) => void) {
  return new Promise<{ matte: Float32Array; width: number; height: number }>((resolve, reject) => {
    if (signal.aborted) { reject(abortError()); return; }
    const worker = new Worker(new URL('./portrait-cutout.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { clearTimeout(timeout); signal.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { finish(); reject(abortError()); };
    const timeout = setTimeout(() => { finish(); reject(new Error('This device is taking too long. Try a smaller portrait, or keep the original.')); }, 180_000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => { finish(); reject(new Error('The portrait tool could not start. Please retry, or keep the original.')); };
    worker.onmessage = event => {
      if (event.data.progress) { progress(event.data.progress); return; }
      finish();
      if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
    };
    worker.postMessage({ pixels, width, height, modelUrl: new URL(`${import.meta.env.BASE_URL}portrait-model/modnet-fp32.onnx`, location.href).href }, [pixels.buffer]);
  });
}

/** Runs locally; the original photo never leaves this browser. Output retains soft alpha. */
export async function removePortraitBackground(original: Blob, signal: AbortSignal, progress: (text: string) => void, force = false): Promise<{ blob: Blob; alreadyTransparent: boolean }> {
  progress('Opening portrait…');
  const image = await decodePortrait(original, signal);
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale));
  const source = canvas(width, height), ctx = source.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height);
  let transparentPixels = 0;
  for (let i = 3; i < rgba.data.length; i += 4) if (rgba.data[i] < 250) transparentPixels++;
  const alreadyTransparent = !force && transparentPixels > width * height * .1;
  if (!alreadyTransparent) {
    const size = portraitInputSize(width, height);
    const input = canvas(size.width, size.height), inputCtx = input.getContext('2d')!;
    inputCtx.drawImage(source, 0, 0, size.width, size.height);
    const rgb = inputCtx.getImageData(0, 0, size.width, size.height).data;
    const plane = size.width * size.height, pixels = new Float32Array(plane * 3);
    for (let i = 0; i < plane; i++) for (let channel = 0; channel < 3; channel++) pixels[channel * plane + i] = rgb[i * 4 + channel] / 127.5 - 1;
    const mask = await infer(pixels, size.width, size.height, signal, progress);
    if (signal.aborted) throw abortError();
    progress('Finishing hair and shoulder edges…');
    const low = canvas(mask.width, mask.height), lowCtx = low.getContext('2d')!, maskPixels = lowCtx.createImageData(mask.width, mask.height);
    for (let i = 0; i < mask.matte.length; i++) {
      const alpha = Math.round(Math.max(0, Math.min(1, mask.matte[i])) * 255);
      maskPixels.data.set([alpha, alpha, alpha, 255], i * 4);
    }
    lowCtx.putImageData(maskPixels, 0, 0);
    const full = canvas(width, height), fullCtx = full.getContext('2d')!;
    fullCtx.imageSmoothingQuality = 'high'; fullCtx.drawImage(low, 0, 0, width, height);
    applyPortraitMatte(rgba.data, fullCtx.getImageData(0, 0, width, height).data);
    decontaminatePortraitEdges(rgba.data, width, height);
    ctx.putImageData(rgba, 0, 0);
  }
  if (signal.aborted) throw abortError();
  const bounds = portraitBounds(rgba.data, width, height);
  const trimmed = canvas(bounds.width, bounds.height);
  trimmed.getContext('2d')!.drawImage(source, bounds.left, bounds.top, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
  const blob = await new Promise<Blob>((resolve, reject) => trimmed.toBlob(result => result ? resolve(result) : reject(new Error('Could not save the cutout. Try another portrait.')), 'image/png'));
  return { blob, alreadyTransparent };
}
