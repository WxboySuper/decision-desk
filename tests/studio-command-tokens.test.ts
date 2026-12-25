// Studio Command token contract: the shared stylesheet declares every token in the design brief, every declared
// text/background pair meets WCAG AA contrast, and the fonts are bundled locally with no CDN dependency.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string) => readFileSync(root + path, 'utf8');
const css = read('src/ui/studio-command.css');
const docs = read('docs/studio-command.md');

// ---------- parse the declared tokens ----------
const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
const tokens: Record<string, string> = {};
const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1];
assert.ok(rootBlock, 'studio-command.css declares a :root token block');
for (const match of rootBlock.matchAll(/(--sc-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
  const name = match[1];
  assert.equal(tokens[name], undefined, `token ${name} is declared once`);
  tokens[name] = normalize(match[2]);
}

// ---------- the design brief table matches the stylesheet ----------
const docTokens: Record<string, string> = {};
for (const line of docs.split(/\r?\n/)) {
  const match = /^\|\s*`(--sc-[a-z0-9-]+)`\s*\|\s*`([^`]+)`\s*\|/.exec(line);
  if (match) docTokens[match[1]] = normalize(match[2]);
}
assert.deepEqual(
  Object.keys(docTokens).sort(),
  Object.keys(tokens).sort(),
  'docs/studio-command.md token table lists every token and no extras',
);
for (const [name, value] of Object.entries(tokens)) {
  assert.equal(docTokens[name], value, `docs token table value for ${name}`);
}

// ---------- required palette values from issue #187 ----------
const required: Record<string, string> = {
  '--sc-canvas': '#070B14',
  '--sc-blue': '#2563EB',
  '--sc-red': '#DC2626',
  '--sc-violet': '#8B5CF6',
  '--sc-gold': '#F59E0B',
  '--sc-cyan': '#06B6D4',
};
for (const [name, value] of Object.entries(required)) {
  assert.equal(tokens[name], value, `required palette token ${name}`);
}

// ---------- contrast math (WCAG 2.1 relative luminance) ----------
type Rgb = [number, number, number];
function parseHex(hex: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  assert.ok(m, `expected a 6-digit hex color, got ${hex}`);
  const n = m[1];
  return [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16)) as Rgb;
}
function parseRgba(value: string): [number, number, number, number] {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value);
  assert.ok(m, `expected an rgb/rgba color, got ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}
function composite(over: string, behindHex: string): Rgb {
  const [r, g, b, a] = parseRgba(over);
  const bg = parseHex(behindHex);
  return [r, g, b].map((c, i) => Math.round(c * a + bg[i] * (1 - a))) as Rgb;
}
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}
function contrast(fg: Rgb, bg: Rgb): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const ratioText = (n: number) => n.toFixed(2);
const colorOf = (name: string): Rgb => parseHex(tokens[name]);
const checkPair = (fgName: string, bgName: string, fg: Rgb, bg: Rgb, min = 4.5) => {
  const ratio = contrast(fg, bg);
  assert.ok(
    ratio >= min,
    `${fgName} on ${bgName} must reach ${min}:1, got ${ratioText(ratio)}:1`,
  );
  return ratio;
};

// Every text token and -text variant must reach 4.5:1 on all three solid dark surfaces.
const textTokens = [
  '--sc-text', '--sc-text-secondary', '--sc-text-muted',
  '--sc-blue-text', '--sc-red-text', '--sc-violet-text', '--sc-gold-text', '--sc-cyan-text',
  '--sc-good', '--sc-warn', '--sc-bad',
];
const surfaces = ['--sc-canvas', '--sc-surface', '--sc-surface-raised'];
const contrastReport: string[] = [];
for (const fgName of textTokens) {
  const fg = colorOf(fgName);
  for (const bgName of surfaces) {
    const ratio = checkPair(fgName, bgName, fg, colorOf(bgName));
    contrastReport.push(`${fgName} on ${bgName}: ${ratioText(ratio)}:1`);
  }
}

// Glass panels: check the effective composite of each glass fill over the canvas.
for (const glassName of ['--sc-glass', '--sc-glass-strong']) {
  const glass = composite(tokens[glassName], tokens['--sc-canvas']);
  const glassHex = `#${glass.map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  assert.match(tokens[glassName], /^rgba\(/, `${glassName} is translucent`);
  for (const fgName of textTokens) {
    const ratio = checkPair(fgName, `${glassName} over canvas (${glassHex})`, colorOf(fgName), glass);
    contrastReport.push(`${fgName} on ${glassName} over canvas: ${ratioText(ratio)}:1`);
  }
}

// Ink tokens on their bright fills.
const inkPairs = [
  ['--sc-ink-on-blue', '--sc-blue'],
  ['--sc-ink-on-red', '--sc-red'],
  ['--sc-ink-on-violet', '--sc-violet'],
  ['--sc-ink-on-gold', '--sc-gold'],
  ['--sc-ink-on-cyan', '--sc-cyan'],
];
for (const [inkName, fillName] of inkPairs) {
  const ratio = checkPair(inkName, fillName, colorOf(inkName), colorOf(fillName));
  contrastReport.push(`${inkName} on ${fillName}: ${ratioText(ratio)}:1`);
}

// Semantic alert fills carry canvas-dark ink when they are used as compact status chips.
for (const [inkName, fillName] of [
  ['--sc-canvas', '--sc-good'],
  ['--sc-canvas', '--sc-warn'],
  ['--sc-canvas', '--sc-bad'],
]) {
  const ratio = checkPair(inkName, fillName, colorOf(inkName), colorOf(fillName));
  contrastReport.push(`${inkName} on ${fillName}: ${ratioText(ratio)}:1`);
}

// The raw fills are fills, not small text on dark surfaces: this is why the -text variants exist.
assert.ok(contrast(colorOf('--sc-blue'), colorOf('--sc-canvas')) < 4.5, 'raw blue is below 4.5:1 on canvas');
assert.ok(contrast(colorOf('--sc-red'), colorOf('--sc-canvas')) < 4.5, 'raw red is below 4.5:1 on canvas');
assert.ok(contrast(colorOf('--sc-violet'), colorOf('--sc-surface')) < 4.5, 'raw violet is below 4.5:1 on card');
// No white-on-gold / white-on-cyan / white-on-violet small text.
assert.ok(contrast(parseHex('#FFFFFF'), colorOf('--sc-gold')) < 4.5, 'white on gold is not text-safe');
assert.ok(contrast(parseHex('#FFFFFF'), colorOf('--sc-cyan')) < 4.5, 'white on cyan is not text-safe');
assert.ok(contrast(parseHex('#FFFFFF'), colorOf('--sc-violet')) < 4.5, 'white on violet is not text-safe');

// ---------- global base wiring ----------
assert.match(css, /@font-face\s*\{[\s\S]*?font-family:\s*'Barlow Condensed'[\s\S]*?url\('\/broadcast\/broadcast-bold\.ttf'\)/, 'Barlow Condensed reuses the bundled broadcast-bold.ttf');
assert.match(css, /:root\[data-theme\]\s+body\s*\{[\s\S]*?background-color:\s*var\(--sc-canvas\)/, 'body canvas uses --sc-canvas in both themes');
assert.match(css, /:root\[data-theme\]\s+body\s*\{[\s\S]*?font-family:\s*var\(--sc-font-ui\)/, 'body base font is Inter via --sc-font-ui');
assert.match(css, /:root\[data-theme\]\s+body\s*\{[\s\S]*?font-variant-numeric:\s*tabular-nums/, 'body uses tabular numbers');
assert.match(css, /h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\s*\{[\s\S]*?font-family:\s*var\(--sc-font-display\)[\s\S]*?font-weight:\s*700[\s\S]*?text-transform:\s*uppercase/, 'base headings are Barlow Condensed bold uppercase');
assert.match(css, /code,\s*kbd,\s*samp,\s*pre,\s*time,\s*\.sc-number\s*\{[\s\S]*?font-family:\s*var\(--sc-font-mono\)[\s\S]*?font-variant-numeric:\s*tabular-nums/, 'numeric base uses IBM Plex Mono tabular figures');
assert.doesNotMatch(css, /https?:\/\/|@import\s+url|fonts\.googleapis|cdn\./i, 'shared stylesheet has no remote font or CDN URL');

const main = read('src/main.tsx');
const localFontCss = [
  '@fontsource/inter/latin-400.css', '@fontsource/inter/latin-500.css',
  '@fontsource/inter/latin-600.css', '@fontsource/inter/latin-700.css',
  '@fontsource/ibm-plex-mono/latin-400.css', '@fontsource/ibm-plex-mono/latin-500.css',
  '@fontsource/ibm-plex-mono/latin-600.css', '@fontsource/ibm-plex-mono/latin-700.css',
];
for (const path of localFontCss) {
  assert.ok(main.includes(`'${path}'`), `main.tsx imports local font stylesheet ${path}`);
}
assert.ok(main.includes("'./ui/studio-command.css'"), 'main.tsx imports the shared Studio Command stylesheet');
assert.ok(main.indexOf("'./ui/studio-command.css'") > main.indexOf("'./ui/local-music.css'"), 'Studio Command base loads after the legacy stylesheets');
assert.doesNotMatch(main, /https?:\/\//, 'main.tsx font imports are local, never a CDN');
assert.doesNotMatch(read('node_modules/@fontsource/inter/latin-400.css'), /https?:\/\//, 'local Inter package uses relative font files');
assert.doesNotMatch(read('node_modules/@fontsource/ibm-plex-mono/latin-400.css'), /https?:\/\//, 'local IBM Plex Mono package uses relative font files');

const pkg = JSON.parse(read('package.json'));
assert.ok(pkg.dependencies['@fontsource/inter'], 'package.json depends on @fontsource/inter');
assert.ok(pkg.dependencies['@fontsource/ibm-plex-mono'], 'package.json depends on @fontsource/ibm-plex-mono');
assert.equal(pkg.dependencies['@fontsource/barlow-condensed'], undefined, 'Barlow Condensed is reused from public/broadcast, not duplicated');
for (const license of [
  'public/broadcast/broadcast-font-license.txt',
  'public/fonts/inter-license.txt',
  'public/fonts/ibm-plex-mono-license.txt',
]) {
  assert.ok(existsSync(root + license), `font license file exists: ${license}`);
  assert.match(read(license), /SIL OPEN FONT LICENSE/i, `${license} is the OFL text`);
}

// ---------- broadcaster (#188) restyle: scoped stylesheets, tokens only, no network artwork ----------
const broadcasterSheets = [
  'src/ui/bcr-studio-chrome.css',
  'src/ui/bcr-studio-maps.css',
  'src/ui/bcr-studio-chyrons.css',
  'src/ui/bcr-studio-projections.css',
  'src/ui/bcr-studio-delegates.css',
];
let lastImport = main.indexOf("'./ui/studio-command.css'");
assert.ok(lastImport > 0, 'main.tsx imports Studio Command base');
for (const sheet of broadcasterSheets) {
  const cssText = read(sheet);
  assert.ok(cssText.length > 200, `${sheet} has real broadcaster styles`);
  const importName = `'./ui/${sheet.replace('src/ui/', '')}'`;
  const at = main.indexOf(importName);
  assert.ok(at > lastImport, `${sheet} loads after Studio Command tokens`);
  lastImport = at;
  assert.ok(
    /\.bcr-(?:app|frame|cycle-frame)\b/.test(cssText),
    `${sheet} is scoped to the broadcaster control room or its on-air frame`,
  );
  assert.doesNotMatch(cssText, /https?:\/\/|@import\s+url|\/broadcast\/(?:election-mark|flag-texture|presidential-stars|map-stars)/i,
    `${sheet} uses no remote asset or legacy network pattern artwork`);
  // Attribute selectors match fills emitted by the shared map/chamber artwork; they are not colour declarations.
  const declarations = cssText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\[[^\]]*\]/g, '');
  assert.doesNotMatch(declarations, /#[0-9a-f]{3,8}\b/i, `${sheet} declares no raw hex colour`);
  assert.match(cssText, /var\(--sc-[a-z0-9-]+\)/, `${sheet} uses the shared --sc-* tokens`);
}
// Broadcaster on-air artwork is isolated to .bcr-frame; control-room chrome to .bcr-app.
const chromeCss = read('src/ui/bcr-studio-chrome.css');
assert.match(chromeCss, /^\.bcr-app\s*\{/m, 'control-room chrome variables are scoped to .bcr-app');
assert.ok(!/\.observer-app\s+\.convention-broadcast/.test(read('src/ui/bcr-studio-delegates.css')), 'convention styles stay broadcaster-scoped');
const mapsCss = read('src/ui/bcr-studio-maps.css');
assert.match(mapsCss, /\.bcr-frame\s+\.bc-header/, 'broadcast header banner is broadcaster-only');
assert.doesNotMatch(read('src/ui/primary.css'), /\.bcr-app/, 'shared primary stylesheet is untouched by broadcaster scoping');

// ---------- observer viewer restyle ----------
const observerCss = read('src/ui/observer.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/#root\b/g, '');
assert.doesNotMatch(observerCss, /#[0-9a-f]{3,8}\b/i, 'observer.css declares no raw hex colour');
assert.match(observerCss, /:not\(\.bcr-frame\):not\(\.bcr-cycle-frame\) > \.observer-bar/, 'viewer bar chrome leaves the broadcaster frames alone');

// ---------- menus, setup, lobbies, crew rooms, settings, tutorial and dialogs (#191) restyle ----------
const menuSheets = [
  'src/ui/sc-menus-common.css',
  'src/ui/sc-setup.css',
  'src/ui/sc-lobby.css',
  'src/ui/sc-rooms.css',
  'src/ui/sc-settings.css',
  'src/ui/sc-tutorial.css',
  'src/ui/sc-dialogs.css',
];
lastImport = main.indexOf("'./ui/studio-command.css'");
assert.ok(lastImport > 0, 'main.tsx imports Studio Command base');
let menuCss = '';
for (const sheet of menuSheets) {
  const cssText = read(sheet);
  menuCss += `\n${cssText}`;
  assert.ok(cssText.length > 200, `${sheet} has real menu, overlay or dialog styles`);
  const importName = `'./ui/${sheet.replace('src/ui/', '')}'`;
  const at = main.indexOf(importName);
  assert.ok(at > lastImport, `${sheet} loads after Studio Command tokens and the earlier screen sheets`);
  lastImport = at;
  assert.doesNotMatch(cssText, /https?:\/\/|@import\s+url|fonts\.googleapis|cdn\./i,
    `${sheet} uses no remote asset or CDN dependency`);
  assert.doesNotMatch(cssText, /\/broadcast\/(?:election-mark|flag-texture|presidential-stars|map-stars|desk-mark\.svg)/i,
    `${sheet} uses no legacy network pattern artwork`);
  // Attribute selectors such as [data-party=D] are not colour declarations.
  const declarations = cssText.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[[^\]]*\]/g, '');
  assert.doesNotMatch(declarations, /#[0-9a-f]{3,8}\b/i, `${sheet} declares no raw hex colour`);
  assert.match(cssText, /var\(--sc-[a-z0-9-]+\)/, `${sheet} uses the shared --sc-* tokens`);
  // Scope guard: every rule in these sheets sits under :root[data-theme] body and an in-scope surface.
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const line of stripped.split(/\r?\n/)) {
    if (!/^[^\s@}]/.test(line)) continue;
    assert.ok(line.startsWith(':root[data-theme] body'), `${sheet} selector is rooted in :root[data-theme] body: ${line.slice(0, 80)}`);
  }
}
// Every in-scope screen has its own restyle and shares the new Decision Desk mark (#205), never the old mark shapes.
for (const [sheet, pattern, label] of [
  ['src/ui/sc-setup.css', /\.setup \.desk-setup-shell/, 'start screen and setup shell'],
  ['src/ui/sc-lobby.css', /\.setup \.plist li b/, 'with-friends lobby and player list'],
  ['src/ui/sc-rooms.css', /\.sc-room-screen \.bcr-resume-card/, 'crew room entry cards'],
  ['src/ui/sc-settings.css', /\.menu\s*\{/, 'settings menus'],
  ['src/ui/sc-settings.css', /\.lm-panel\s*\{/, 'local music panel'],
  ['src/ui/sc-settings.css', /\.du-panel\s*\{/, 'desktop update panel'],
  ['src/ui/sc-settings.css', /\.du-banner\s*\{/, 'desktop update banner'],
  ['src/ui/sc-settings.css', /\.du-channels\s*\{/, 'desktop update channel picker'],
  ['src/ui/sc-tutorial.css', /\.tutorial \.tutorial-coach/, 'tutorial coach'],
  ['src/ui/sc-dialogs.css', /\.modal \.modalcard/, 'dialogs and report modals'],
] as const) {
  assert.match(read(sheet), pattern, `${sheet} restyles the ${label}`);
}
assert.match(read('src/ui/DeskMark.tsx'), /src="\/broadcast\/decision-desk-mark\.svg"/,
  'DeskMark renders the shared Decision Desk mark SVG from #205');
assert.ok(existsSync(root + 'public/broadcast/decision-desk-mark.svg'), 'the shared Decision Desk mark SVG exists');
assert.doesNotMatch(menuCss, /conic-gradient\(from 45deg|clip-path:\s*polygon\(50% 0|☆|★/,
  'menu surfaces use the new Decision Desk mark, not star or conic-gradient artwork');
const tutorialSource = read('src/ui/Tutorial.tsx');
assert.doesNotMatch(tutorialSource, /☆/, 'tutorial brand and welcome use the Decision Desk mark, not a star glyph');

// Names of any length stay on one line or wrap only at spaces, never mid-word.
for (const [sheet, pattern, label] of [
  ['src/ui/sc-lobby.css', /\.setup \.plist li b\s*\{(?=[^}]*white-space:\s*nowrap)(?=[^}]*overflow-wrap:\s*normal)[^}]*\}/s, 'lobby player names'],
  ['src/ui/sc-tutorial.css', /\.tutorial \.cand \.cname\s*\{(?=[^}]*white-space:\s*nowrap)(?=[^}]*overflow-wrap:\s*normal)[^}]*\}/s, 'tutorial candidate names'],
  ['src/ui/sc-tutorial.css', /\.tutorial \.tutorial-evidence-grid article > b\s*\{(?=[^}]*white-space:\s*nowrap)(?=[^}]*overflow-wrap:\s*normal)[^}]*\}/s, 'tutorial leader surname'],
  ['src/ui/sc-dialogs.css', /\.modal \.contingent-finalist b\s*\{(?=[^}]*white-space:\s*nowrap)(?=[^}]*overflow-wrap:\s*normal)[^}]*\}/s, 'contingent finalist names'],
] as const) {
  assert.match(read(sheet), pattern, `${sheet} keeps ${label} from breaking mid-word`);
}
assert.doesNotMatch(menuCss, /overflow-wrap:\s*anywhere|word-break:\s*(?:break-all|break-word)|hyphens:\s*auto/,
  'menu sheets never break names or labels mid-word');
assert.match(read('src/ui/sc-setup.css'), /\.ds-seg button\s*\{[^}]*overflow-wrap:\s*normal/,
  'setup segmented controls cancel the legacy overflow-wrap:anywhere rule');
assert.match(read('src/ui/sc-menus-common.css'), /\.account-chip \.btn\s*\{[^}]*text-overflow:\s*ellipsis/,
  'account names clip with an ellipsis instead of wrapping mid-word');

// New mixed-surface contrast pairs introduced by #191 (color-mix fills an element sits on).
const mixRgb = (fg: Rgb, bg: Rgb, fgPct: number): Rgb =>
  [0, 1, 2].map(i => Math.round(fg[i] * fgPct + bg[i] * (1 - fgPct))) as Rgb;
const mixedPairs: Array<[string, string, Rgb, Rgb]> = [
  ['--sc-text on cyan 14% over --sc-surface-raised', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.14)],
  ['--sc-text-secondary on cyan 14% over --sc-surface-raised', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.14)],
  ['--sc-text-muted on cyan 14% over --sc-surface-raised', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.14)],
  ['--sc-cyan-text on cyan 14% over --sc-surface-raised', '--sc-cyan-text', colorOf('--sc-cyan-text'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.14)],
  ['--sc-text on cyan 12% over --sc-surface-raised', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.12)],
  ['--sc-text-secondary on cyan 12% over --sc-surface-raised', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface-raised'), 0.12)],
  ['--sc-text-secondary on cyan 9% over --sc-surface', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-cyan'), colorOf('--sc-surface'), 0.09)],
  ['--sc-text on gold 10% over --sc-surface-raised', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface-raised'), 0.10)],
  ['--sc-text-secondary on gold 10% over --sc-surface-raised', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface-raised'), 0.10)],
  ['--sc-gold-text on gold 10% over --sc-surface-raised', '--sc-gold-text', colorOf('--sc-gold-text'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface-raised'), 0.10)],
  ['--sc-text on gold 12% over --sc-surface', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface'), 0.12)],
  ['--sc-text on gold 16% over --sc-surface', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface'), 0.16)],
  ['--sc-text-secondary on gold 16% over --sc-surface', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface'), 0.16)],
  ['--sc-gold-text on gold 20% over --sc-surface', '--sc-gold-text', colorOf('--sc-gold-text'), mixRgb(colorOf('--sc-gold'), colorOf('--sc-surface'), 0.20)],
  ['--sc-blue-text on blue 28% over --sc-surface', '--sc-blue-text', colorOf('--sc-blue-text'), mixRgb(colorOf('--sc-blue'), colorOf('--sc-surface'), 0.28)],
  ['--sc-violet-text on violet 24% over --sc-surface', '--sc-violet-text', colorOf('--sc-violet-text'), mixRgb(colorOf('--sc-violet'), colorOf('--sc-surface'), 0.24)],
  ['--sc-good on good 22% over --sc-surface', '--sc-good', colorOf('--sc-good'), mixRgb(colorOf('--sc-good'), colorOf('--sc-surface'), 0.22)],
  ['--sc-bad on bad 16% over --sc-surface', '--sc-bad', colorOf('--sc-bad'), mixRgb(colorOf('--sc-bad'), colorOf('--sc-surface'), 0.16)],
  ['--sc-bad on bad 22% over --sc-surface', '--sc-bad', colorOf('--sc-bad'), mixRgb(colorOf('--sc-bad'), colorOf('--sc-surface'), 0.22)],
  ['--sc-warn on warn 18% over --sc-surface', '--sc-warn', colorOf('--sc-warn'), mixRgb(colorOf('--sc-warn'), colorOf('--sc-surface'), 0.18)],
  ['--sc-warn on warn 18% over --sc-surface-raised', '--sc-warn', colorOf('--sc-warn'), mixRgb(colorOf('--sc-warn'), colorOf('--sc-surface-raised'), 0.18)],
  ['--sc-text on canvas 52% over --sc-surface', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.52)],
  ['--sc-text-secondary on canvas 52% over --sc-surface', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.52)],
  ['--sc-text-muted on canvas 52% over --sc-surface', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.52)],
  ['--sc-text-muted on canvas 42% over --sc-surface', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.42)],
  ['--sc-text-secondary on canvas 42% over --sc-surface', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.42)],
  ['--sc-text-muted on surface 76% over --sc-canvas', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-surface'), colorOf('--sc-canvas'), 0.76)],
  ['--sc-text-secondary on surface 76% over --sc-canvas', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-surface'), colorOf('--sc-canvas'), 0.76)],
  ['--sc-text on surface 72% over --sc-canvas', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-surface'), colorOf('--sc-canvas'), 0.72)],
  ['--sc-text-secondary on surface 72% over --sc-canvas', '--sc-text-secondary', colorOf('--sc-text-secondary'), mixRgb(colorOf('--sc-surface'), colorOf('--sc-canvas'), 0.72)],
  ['--sc-text-muted on surface 72% over --sc-canvas', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-surface'), colorOf('--sc-canvas'), 0.72)],
  ['--sc-text on canvas 34% over --sc-surface', '--sc-text', colorOf('--sc-text'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.34)],
  ['--sc-text-muted on canvas 34% over --sc-surface', '--sc-text-muted', colorOf('--sc-text-muted'), mixRgb(colorOf('--sc-canvas'), colorOf('--sc-surface'), 0.34)],
  ['--sc-text on --sc-line-strong chips', '--sc-text', colorOf('--sc-text'), colorOf('--sc-line-strong')],
];
for (const [label, fgName, fg, bg] of mixedPairs) {
  const ratio = checkPair(fgName, label, fg, bg);
  contrastReport.push(`${label}: ${ratioText(ratio)}:1`);
}
// Error and doubt chips use canvas ink on the bright semantic fills, never white-on-bad.
const tutorialCss = read('src/ui/sc-tutorial.css');
const doubtChip = /\.mark-chip\.doubt\.on,\s*:root\[data-theme\] body \.tutorial \.mark-chip\.flip\.on\s*\{([^}]+)\}/.exec(tutorialCss)?.[1] ?? '';
assert.match(doubtChip, /color:\s*var\(--sc-canvas\)/, 'doubt/flip chips use canvas ink on --sc-bad');
assert.ok(contrast(colorOf('--sc-canvas'), colorOf('--sc-bad')) >= 4.5, 'canvas ink on --sc-bad meets 4.5:1');

console.log(`Studio Command tokens: ${Object.keys(tokens).length} tokens, ${contrastReport.length} contrast pairs passed (AA >= 4.5:1), ${broadcasterSheets.length} broadcaster and ${menuSheets.length} menu stylesheets verified.`);
