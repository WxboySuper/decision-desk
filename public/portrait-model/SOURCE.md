# Portrait background removal assets

## MODNet portrait model

- Model: MODNet photographic portrait matting, fp32 ONNX conversion by Xenova.
- Original authors: Zhanghan Ke, Jiayu Sun, Kaican Li, Qiong Yan, and Rynson W. H. Lau.
- Original project: https://github.com/ZHKKKe/MODNet
- Paper: https://arxiv.org/abs/2011.11961
- Conversion/model card: https://huggingface.co/Xenova/modnet
- Download source: https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx
- Bundled file: `modnet-fp32.onnx` (the downloaded model is unchanged).
- Exact size: **25,888,640 bytes**, below the 25 MiB static-asset limit.
- Pinned SHA-256: `07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9`.
- License: Apache-2.0. See `LICENSE-MODNet.txt`. The original project's license statement explicitly covers its code and models; Xenova's model card also identifies Apache-2.0.

Verify the size and checksum whenever replacing or restoring this asset. Do not silently update the bundled model from the moving `main` URL. The pinned checksum identifies the exact model used here.

The browser prepares RGB float32 NCHW input named `input`, normalized to `[-1, 1]`. The output `output` is a continuous alpha matte, not logits. Its soft values must be retained for hair edges rather than thresholded into a binary mask. Reference preprocessing: https://huggingface.co/Xenova/modnet/blob/main/preprocessor_config.json

## ONNX Runtime Web

- Runtime: `onnxruntime-web`, pinned in the application package and lockfile.
- Version at integration: **1.31.1**.
- Project: https://github.com/microsoft/onnxruntime
- License source: https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/LICENSE
- License: MIT. See `LICENSE-ONNX-RUNTIME.txt`.

The application imports the WASM-only runtime and its matching `.mjs` and `.wasm` assets from that installed package. Vite emits those assets into the build. Keep these files from the same package version: mixing runtime and WASM versions can prevent initialization.

## Deployment and privacy

The model is served from this application's `portrait-model/` path. Runtime assets are served from the application's built assets. Portrait processing happens in a dedicated browser worker; the uploaded photo is not sent to a background-removal service. Assets load only when the user requests background removal.

The worker uses one CPU thread without requiring `SharedArrayBuffer`, cross-origin isolation headers, or WebGPU. Include the model and both license files in deployments. Do not replace local asset paths with an unpinned third-party CDN.

Automatic matting can miss difficult hair, translucent details, or low-contrast edges. Preserve the original image and let the player inspect the cutout before saving it.

Runtime deployment reference: https://onnxruntime.ai/docs/tutorials/web/deploy.html
