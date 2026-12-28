import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Light theme cleanup (docs/ui-standard.md, PR 7). Each check pins one surface that was dark-only, half-themed or
// under 4.5:1 in light theme (or, for the build tag, in both themes). The screenshots of each fix are in the PR.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// 1. The local music panel and its toast take the light token set. The panel's rules read --sc-* tokens, and only
//    .kit-theme roots get the light set, so without the class the panel stays on the dark root tokens in light theme.
const music = read('src/ui/LocalMusicPanel.tsx');
assert.match(music, /className="lm-panel kit-theme"/, 'the local music panel carries kit-theme');
assert.match(music, /className="lm-toast kit-theme"/, 'the local music toast carries kit-theme');

// 2. The desktop update banner, toggle and panel take the light set in light theme. The on-air variant (broadcast
//    route) stays dark, so kit-theme is added only when the root is not on air.
const updates = read('src/ui/DesktopUpdates.tsx');
assert.match(
  updates,
  /className=\{'du-root' \+ \(broadcast \? ' du-on-air' : ' kit-theme'\)\}/,
  'the desktop update root carries kit-theme except on the on-air route',
);

// 3. The build tag in the desk heading is readable. Its opacity was 0.45, which put it at 1.9:1 in light and 2.7:1
//    in dark. Full opacity with the muted token is 5.3:1 in light and well over 4.5:1 in dark.
const lab = read('src/ui/lab.css');
const buildTag = lab.match(/\.build-tag\s*\{([^}]*)\}/)?.[1] ?? '';
assert.ok(buildTag, 'the build tag has a rule in lab.css');
const opacity = buildTag.match(/opacity:\s*([\d.]+)/);
assert.ok(!opacity || Number(opacity[1]) >= 1, `the build tag is not faded (opacity ${opacity?.[1] ?? 'unset'})`);
assert.match(buildTag, /color:\s*var\(--sc-text-muted\)/, 'the build tag uses the muted text token');

// 4. The control room's seconds read in light theme. The .bcr-secs rule fades them to 0.7 opacity, which put "00s" at
//    2.8:1 on the light control room. The light scope sets full opacity; dark theme keeps its fade.
const control = read('src/ui/control-room-standard.css');
assert.match(
  control,
  /html\[data-theme="light"\] \.bcr-app \.bcr-secs\s*\{[^}]*opacity:\s*1\b/,
  'the control room seconds are fully opaque in light theme',
);

console.log('light theme cleanup checks: 4 groups passed');
