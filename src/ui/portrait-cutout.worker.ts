import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import wasmModuleUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

// One CPU thread works without cross-origin isolation, including Safari. The entire
// session lives off the UI thread; cancelling the editor terminates it immediately.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(wasmModuleUrl, self.location.href).href };

self.onmessage = async (event: MessageEvent<{ pixels: Float32Array; width: number; height: number; modelUrl: string }>) => {
  let session: ort.InferenceSession | undefined;
  try {
    const response = await fetch(event.data.modelUrl, { cache: 'force-cache' });
    if (!response.ok) throw new Error('Could not load the portrait tool. Check your connection and try again.');
    const length = Number(response.headers.get('content-length')) || 25888640;
    let model: ArrayBuffer;
    if (response.body) {
      const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        chunks.push(value); loaded += value.byteLength;
        self.postMessage({ progress: `Loading portrait tool… ${Math.min(100, Math.round(loaded / length * 100))}%` });
      }
      const bytes = new Uint8Array(loaded); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      model = bytes.buffer;
    } else model = await response.arrayBuffer();
    self.postMessage({ progress: 'Separating the person from the background…' });
    session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const { pixels, width, height } = event.data;
    const input = new ort.Tensor('float32', pixels, [1, 3, height, width]);
    const outputs = await session.run({ input });
    const output = outputs.output;
    const matte = new Float32Array(output.data as Float32Array);
    self.postMessage({ matte, width: output.dims[3], height: output.dims[2] }, { transfer: [matte.buffer] });
    input.dispose(); output.dispose();
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Background removal could not finish. Try again or keep the original.' });
  } finally { await session?.release(); }
};
