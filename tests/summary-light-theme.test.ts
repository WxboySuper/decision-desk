import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// Start screen, tutorial, dialogs, reports and saves follow the light theme top to bottom (docs/ui-standard.md, PR 6).
// Each screen root carries .kit-theme, and kit/light.css gives that root the light --sc-* set. The four turn and
// night summaries share one container (ReportCard) and the non-desk native dropdowns carry .kit-select.
const src = (path: string) => readFileSync(new URL(`../src/ui/${path}`, import.meta.url), 'utf8');

// 1. One light token set, covering every colour token the dark set declares.
const lightPath = new URL('../src/ui/kit/light.css', import.meta.url);
assert.ok(existsSync(lightPath), 'the light token set lives in src/ui/kit/light.css');
const light = readFileSync(lightPath, 'utf8');
assert.match(light, /:root\[data-theme="light"\] body \.kit-theme\s*\{/, 'the light set is scoped to .kit-theme roots only');
const darkTokens = [...readFileSync(new URL('../src/ui/studio-command.css', import.meta.url), 'utf8')
  .match(/:root\s*\{[^}]*\}/)![0].matchAll(/(--sc-[a-z-]+):/g)].map(m => m[1]);
const colourTokens = darkTokens.filter(t => !/^--sc-(font|radius|glass-blur)/.test(t));
const missing = colourTokens.filter(t => !new RegExp(`${t}:`).test(light));
assert.deepEqual(missing, [], `the light set declares every colour token (missing ${missing.join(', ')})`);

// 2. Every screen root that the audit found dark in light theme opts in to the light set.
const roots: [string, string][] = [
  ['Setup.tsx', 'start screen'],
  ['Tutorial.tsx', 'tutorial and How to play'],
  ['TurnReport.tsx', 'turn recap (desk)'],
  ['Report.tsx', 'night report'],
  ['mp/SharedTurnReport.tsx', 'turn recap (multiplayer)'],
  ['PrimaryDesk.tsx', 'shared primary report'],
  ['SavesDialog.tsx', 'save and load manager'],
  ['WhatsNew.tsx', 'What\'s new'],
  ['LegalGate.tsx', 'terms gate'],
  ['ShortcutHelp.tsx', 'keyboard shortcuts'],
  ['UpdateBanner.tsx', 'update banner'],
];
for (const [file, what] of roots) {
  assert.match(src(file), /kit-theme/, `${what} (${file}) opts in to the light token set`);
}

// 3. The four turn and night summaries use one container from the kit.
const summaries = ['TurnReport.tsx', 'Report.tsx', 'mp/SharedTurnReport.tsx', 'PrimaryDesk.tsx'];
for (const file of summaries) {
  assert.match(src(file), /\bReportCard\b/, `${file} renders its summary in the shared ReportCard`);
  // The shared report function in PrimaryDesk.tsx must not build its own header; other functions in that file still may.
  const body = file === 'PrimaryDesk.tsx' ? src(file).split('export function PrimarySharedReport')[1].split('export function PrimaryDesk')[0] : src(file);
  assert.doesNotMatch(body, /className="mhead"/, `${file} no longer builds its own header container`);
}
assert.match(readFileSync(new URL('../src/ui/kit/components.tsx', import.meta.url), 'utf8'), /export function ReportCard\b/, 'the kit exports ReportCard');

// 4. Non-desk native dropdowns take the kit look.
for (const file of ['SavesDialog.tsx', 'mp/Lobby.tsx']) {
  const tags = src(file).match(/<select\b[^>]*>/g) ?? [];
  assert.ok(tags.length > 0, `${file} has dropdowns to check`);
  const plain = tags.filter(t => !/kit-select/.test(t));
  assert.deepEqual(plain, [], `${file}: every dropdown carries kit-select`);
}
assert.doesNotMatch(src('Setup.tsx'), /<datalist\b/, 'the network choice is a kit control, not a native datalist');

console.log('summary and light-theme checks: 4 groups passed');
