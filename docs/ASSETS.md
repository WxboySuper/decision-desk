# Asset provenance and licences

This repository ships original, project-authored broadcast artwork. Every remaining third-party asset is listed
below with its source and licence. Assets without a clear redistribution licence are removed rather than shipped.

## Project-authored assets

These files are authored for Decision Desk Simulator and are distributed under the same licence as the rest of the
project:

| Asset | Notes |
| --- | --- |
| `public/broadcast/decision-desk-mark.svg`, `public/icon.svg`, `assets/icon.svg` | Original Decision Desk monogram (stem, bowl and signal dot). `assets/icon.svg` is the same mark used as the source for desktop icons. No network artwork or trade dress. |
| `desktop/src-tauri/icons/*` | Project-authored Windows/macOS desktop icons regenerated from `public/icon.svg` with `tauri icon` (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`). The 32px size stays legible with the dark tile, white stem, cyan bowl and gold dot. |
| `src/ui/studio-command.css`, `src/ui/studio-boards.css`, `src/ui/bcr-studio-*.css` | Token palette, signal-grid fields, glass panels and all broadcast board layouts. No external images or background textures. |
| `src/ui/observer-audio.ts` | Synthesized snare, bass drum, cymbals and the original score arrangement. |
| `src/sim/*`, `src/ui/geo.json`, `public/broadcast/counties-geographic.json`, `public/broadcast/house-*.json` | Simulator code and derived map/statistical data built from the public sources listed below. |

## Third-party assets

### Fonts (all SIL Open Font License 1.1)

| Bundled file / package | Family and source | Licence | Licence file |
| --- | --- | --- | --- |
| `public/broadcast/anton.ttf` | Anton Regular, The Anton Project Authors (`https://github.com/googlefonts/AntonFont.git`) | SIL OFL 1.1 | `public/broadcast/anton-license.txt` |
| `public/broadcast/broadcast-bold.ttf` | Barlow Condensed Bold, The Barlow Project Authors (`https://github.com/jpt/barlow`) | SIL OFL 1.1 | `public/broadcast/broadcast-font-license.txt` |
| `public/broadcast/presidential-condensed.ttf` | Roboto Condensed, The Roboto Project Authors (`https://github.com/googlefonts/roboto-classic`) | SIL OFL 1.1 | `public/broadcast/presidential-font-license.txt` |
| `@fontsource/inter` (npm 5.3.2, emitted into the build) | Inter, The Inter Project Authors (`https://github.com/rsms/inter`) | SIL OFL 1.1 | `public/fonts/inter-license.txt` |
| `@fontsource/ibm-plex-mono` (npm 5.3.2, emitted into the build) | IBM Plex Mono, IBM Corp. | SIL OFL 1.1 | `public/fonts/ibm-plex-mono-license.txt` |

### Audio

| Bundled files | Work and source | Licence | Attribution |
| --- | --- | --- | --- |
| `public/audio/cues/*.mp3` | House: Mini news jingle by code_box, CC0 ([Freesound 670625](https://freesound.org/people/code_box/sounds/670625/)); Governor: News End Signature by mansardian, CC BY 4.0 ([Freesound 61322](https://freesound.org/people/mansardian/sounds/61322/)); Senate and President: Race call A by Thejack288, CC0 ([Freesound 156060](https://freesound.org/people/Thejack288/sounds/156060/)); President 270: orchestral news jingle by Jay_You, CC BY 4.0 ([Freesound 460424](https://freesound.org/people/Jay_You/sounds/460424/)); Congress majority: Cheesy morning news tune by Tuben, CC0 ([Freesound 272044](https://freesound.org/people/Tuben/sounds/272044/)); polls close: Breaking News Intro by LulSayer, CC BY 4.0 ([Freesound 725056](https://freesound.org/people/LulSayer/sounds/725056/)) | CC0 or CC BY 4.0 as listed | Freesound files are HQ preview encodes; credits also appear in the observer panel and `public/audio/CREDITS.md`. |
| `public/audio/music/*.mp3` | Beyond the Clouds by Matthew Pablo (CC BY 3.0, [OpenGameArt](https://opengameart.org/content/epic-news-theme-beyond-the-clouds-v2)); Miami Viceroy and Tech Live by Kevin MacLeod (CC BY 4.0, [incompetech](https://incompetech.com)); Food and Drug, Float and Fly, Smooth Science Groove by outerandeventhorizon (CC0, Freesound 488807, 488808, 474906); menu loop by its-slava (CC BY 4.0, Freesound 814256); news beat by HoBoTrails (CC0, Freesound 425001); sport news by Luis Humanoide (CC BY 4.0, Freesound 769113); Unpretentious Reveal by Sondre Drakensson (CC0, Freesound 529380) | CC0, CC BY 3.0 or CC BY 4.0 per track | Freesound files are HQ preview encodes; full links and terms are in `public/audio/music/CREDITS.md`. |
| `public/audio/orchestra/**` (132 single-note MP3 files: flute, French horn, string ensemble, timpani, trumpet, tuba) | FluidR3 GM SoundFont by Frank Wen, rendered by the MIDI.js Soundfonts project (`https://github.com/gleitz/midi-js-soundfonts`) | Creative Commons Attribution 3.0 US (`https://creativecommons.org/licenses/by/3.0/us/`) | Required; shown in `public/audio/orchestra/CREDITS.md`, the README and the observer credits panel. |

### Portrait background removal

| Bundled file / package | Source | Licence | Notes |
| --- | --- | --- | --- |
| `public/portrait-model/modnet-fp32.onnx` (25,888,640 bytes) | MODNet fp32 ONNX conversion by Xenova (`https://huggingface.co/Xenova/modnet`), original authors Zhanghan Ke, Jiayu Sun, Kaican Li, Qiong Yan and Rynson W. H. Lau (`https://github.com/ZHKKKe/MODNet`) | Apache-2.0 | `public/portrait-model/LICENSE-MODNet.txt`, details in `public/portrait-model/SOURCE.md`. |
| `onnxruntime-web` 1.31.1 (npm, emitted WASM assets) | Microsoft ONNX Runtime (`https://github.com/microsoft/onnxruntime`) | MIT | `public/portrait-model/LICENSE-ONNX-RUNTIME.txt`. |

### Map, boundary and election data

| Data in this repository | Source | Licence | Notes |
| --- | --- | --- | --- |
| `src/ui/geo.json`, `src/sim/counties.json`, `public/broadcast/counties-geographic.json` | U.S. county and state boundaries from `topojson/us-atlas` (`us-atlas` 3.0.1, `https://github.com/topojson/us-atlas`); county populations and names from `plotly/datasets` (`https://github.com/plotly/datasets`); historical county presidential results from `tonmcg/US_County_Level_Election_Results_08-24` (`https://github.com/tonmcg/US_County_Level_Election_Results_08-24`) | ISC (`us-atlas`), MIT (`plotly/datasets`, `tonmcg` repository metadata) | Rebuilt by `scripts/build-counties.mjs`. `tonmcg` compiles results from public reporting; its repository declares MIT in GitHub metadata. Keep attribution when regenerating. |
| `public/broadcast/house-districts-119.json`, `public/broadcast/house-counties-119/*.json`, `src/sim/house-counties-119.json` | U.S. Census Bureau 2025 cartographic boundary files for the 119th Congress (`https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html`) | U.S. Government public data (public domain) | Rebuilt by `scripts/build-house-districts.py`, `scripts/build-house-counties.py` and `scripts/build-house-county-index.mjs`; see the adjacent `.SOURCE.md` files. |
| `src/ui/house-cities.json` | U.S. Census Bureau 2024 Gazetteer national places file (`https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/`) | U.S. Government public data (public domain) | Rebuilt by `scripts/build-house-cities.py`; see `public/broadcast/house-cities.SOURCE.md`. |

### Runtime and build dependencies

Application dependencies are installed from npm and their licences are reproduced in their packages and
`package-lock.json`: React and React DOM (MIT), `onnxruntime-web` (MIT), `@fontsource/inter` and
`@fontsource/ibm-plex-mono` (SIL OFL 1.1). Build and test dependencies include Vite (MIT), TypeScript (Apache-2.0),
`topojson-client` (ISC), `us-atlas` (ISC), `tsx` (MIT), `ws` (MIT) and Wrangler (Apache-2.0/MIT).

## Removed assets

The following assets were removed in issue #205 because they were derived from a real network's artwork, were
reference-only material, or lacked a clear redistribution licence:

- `public/broadcast/election-mark.svg` (star/ribbon mark), `desk-mark.svg`, `flag-texture.svg`,
  `presidential-stars.svg`, `map-stars.svg` — replaced by the original Decision Desk mark and token-built fields.
- `public/broadcast/ohio.png` — origin could not be verified.
- `public/broadcast/presidential-white-house.jpg` and `presidential-assets.txt` — removed with the old projection
  intro artwork and its reference notes.
- `tests/assets/map-reference/` — reference images downloaded for comparison against network footage; included
  real candidate/campaign imagery with no clear redistribution licence.
- `tests/assets/state-projection/` — development-preview portraits copied from a local workspace; not a cleared
  portrait pool.

No remaining third-party asset lacks a clear redistribution licence. The two audio sets require attribution; the
credit must stay visible in the observer broadcast credits panel, `CREDITS.md` files and README while those files
are shipped.
