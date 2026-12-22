# Third-party notices

Decision Desk Simulator is licensed under the GNU Affero General Public License v3.0 (see [LICENSE](LICENSE)).
This file lists third-party assets and components distributed with the project and the licences under which they
are used. Full sources, checksums and licence file paths are in [docs/ASSETS.md](docs/ASSETS.md) and the
`*.SOURCE.md` files next to the generated data.

## Bundled fonts

All bundled fonts are licensed under the SIL Open Font License 1.1 and ship with their licence texts.

| File or package | Family | Copyright / source | Licence file |
| --- | --- | --- | --- |
| `public/broadcast/anton.ttf` | Anton Regular | The Anton Project Authors, https://github.com/googlefonts/AntonFont.git | `public/broadcast/anton-license.txt` |
| `public/broadcast/broadcast-bold.ttf` | Barlow Condensed Bold | The Barlow Project Authors, https://github.com/jpt/barlow | `public/broadcast/broadcast-font-license.txt` |
| `public/broadcast/presidential-condensed.ttf` | Roboto Condensed | The Roboto Project Authors, https://github.com/googlefonts/roboto-classic | `public/broadcast/presidential-font-license.txt` |
| `@fontsource/inter` 5.3.2 (emitted into the build) | Inter | The Inter Project Authors, https://github.com/rsms/inter | `public/fonts/inter-license.txt` |
| `@fontsource/ibm-plex-mono` 5.3.2 (emitted into the build) | IBM Plex Mono | IBM Corp., https://github.com/IBM/plex | `public/fonts/ibm-plex-mono-license.txt` |

## Bundled audio

| File or folder | Work | Author / source | Licence | Attribution |
| --- | --- | --- | --- | --- |
| `public/audio/music/news-theme.mp3`, `public/audio/music/dangerous.mp3` | "News Theme" and "Dangerous" | Kevin MacLeod, https://incompetech.com | Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/ | Required. Shown in `public/audio/music/CREDITS.md`, the README and the observer credits panel. |
| `public/audio/orchestra/**` (132 single-note MP3 files) | Flute, French horn, string ensemble, timpani, trumpet and tuba samples | FluidR3 GM SoundFont by Frank Wen, rendered by MIDI.js Soundfonts, https://github.com/gleitz/midi-js-soundfonts | Creative Commons Attribution 3.0 US, https://creativecommons.org/licenses/by/3.0/us/ | Required. Shown in `public/audio/orchestra/CREDITS.md`, the README and the observer credits panel. |

The observer broadcast's snare, bass drum, cymbals and original arrangements are synthesized by
`src/ui/observer-audio.ts`.

## Portrait background removal

| File or package | Source | Licence | Licence file |
| --- | --- | --- | --- |
| `public/portrait-model/modnet-fp32.onnx` | MODNet fp32 ONNX conversion by Xenova, original authors Zhanghan Ke, Jiayu Sun, Kaican Li, Qiong Yan and Rynson W. H. Lau, https://github.com/ZHKKKe/MODNet and https://huggingface.co/Xenova/modnet | Apache-2.0 | `public/portrait-model/LICENSE-MODNet.txt` (details in `public/portrait-model/SOURCE.md`) |
| `onnxruntime-web` 1.31.1 (npm, emitted WASM assets) | Microsoft ONNX Runtime, https://github.com/microsoft/onnxruntime | MIT | `public/portrait-model/LICENSE-ONNX-RUNTIME.txt` |

## Map and election data

| Data | Source | Licence | Notes |
| --- | --- | --- | --- |
| `src/ui/geo.json`, `src/sim/counties.json`, `public/broadcast/counties-geographic.json` | `topojson/us-atlas` 3.0.1 (https://github.com/topojson/us-atlas), `plotly/datasets` (https://github.com/plotly/datasets) and `tonmcg/US_County_Level_Election_Results_08-24` (https://github.com/tonmcg/US_County_Level_Election_Results_08-24) | ISC (`us-atlas`), MIT (`plotly/datasets`, `tonmcg` repository metadata) | Rebuilt by `scripts/build-counties.mjs`. Keep attribution when regenerating. |
| `public/broadcast/house-districts-119.json`, `public/broadcast/house-counties-119/*.json`, `src/sim/house-counties-119.json` | U.S. Census Bureau 2025 cartographic boundary files for the 119th Congress | U.S. Government public data (public domain) | See the adjacent `.SOURCE.md` files and the build scripts in `scripts/`. |
| `src/ui/house-cities.json` | U.S. Census Bureau 2024 Gazetteer national places file | U.S. Government public data (public domain) | See `public/broadcast/house-cities.SOURCE.md`. |

## Application and build dependencies

Dependencies are installed from npm with their versions pinned in `package-lock.json` and
`desktop/package-lock.json`; each package carries its own licence text, and the Rust dependencies in
`desktop/src-tauri/Cargo.lock` carry theirs in their packages. Main dependencies:

- React and React DOM: MIT
- `onnxruntime-web`: MIT
- `@fontsource/inter`, `@fontsource/ibm-plex-mono`: SIL OFL 1.1
- `topojson-client`, `us-atlas`: ISC
- Vite, `tsx`, `ws`, `@vitejs/plugin-react`: MIT
- TypeScript: Apache-2.0
- Wrangler: Apache-2.0 / MIT
- Tauri and its plugins: Apache-2.0 / MIT
- `@tauri-apps/cli`: Apache-2.0 / MIT

If you redistribute a build, keep the licence texts that apply to the dependencies it bundles.
