import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The desktop update banner floated over Next turn and Controls. It must reserve its own strip.
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const css = read('../src/ui/desktop-updates.css');
assert.match(read('../src/ui/DesktopUpdates.tsx'), /--du-strip/, 'the banner publishes its height');
assert.match(css, /du-strip-open body\s*\{[^}]*padding-top:\s*var\(--du-strip\)/, 'the page makes room for the banner');
for (const root of ['.desk-standard', '.studio-app', '.primary-app', '.bcr-app', '.app']) {
  assert.ok(css.includes('.du-strip-open ' + root), root + ' shrinks by the strip height');
}
// The on-air corner notice lost to the later .du-banner rule and floated over the control room tabs.
assert.match(css, /\.du-banner\.du-banner-on-air\s*\{[^}]*position:\s*static/, 'the on-air notice stays in its corner');
console.log('desktop-banner-strip: ok');
