import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Every build gets a unique id. It is baked into the app and also published as /version.json, so an open tab can
// notice that a newer version has been deployed and offer a refresh.
const BUILD_ID = Date.now().toString(36);
// The human-readable build number belongs to CI (GitHub's run number); nobody edits it by hand. Local builds say "dev".
const BUILD_NUMBER = process.env.BUILD_NUMBER || 'dev';
const BUILD_SHA = (process.env.BUILD_SHA || '').slice(0, 7);
// Desktop builds use the same source but load from Tauri and call the live Worker for rooms.
const DESKTOP_BUILD = process.env.DESKTOP_BUILD === 'true';
const DESKTOP_API_ORIGIN = process.env.DESKTOP_API_ORIGIN || 'https://decision-desk-simulator.alex-miller-6464.workers.dev';

export default defineConfig({
  ...(DESKTOP_BUILD ? { build: { outDir: 'desktop/dist', emptyOutDir: true } } : {}),
  plugins: [
    react(),
    {
      name: 'emit-version-json',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID, number: BUILD_NUMBER, sha: BUILD_SHA }) });
      },
    },
  ],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID), __BUILD_NUMBER__: JSON.stringify(BUILD_NUMBER), __BUILD_SHA__: JSON.stringify(BUILD_SHA),
    __DESKTOP_API_ORIGIN__: JSON.stringify(DESKTOP_BUILD ? DESKTOP_API_ORIGIN : ''),
  },
});
