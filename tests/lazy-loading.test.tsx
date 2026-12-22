// Startup code splitting: lazy screens render a readable Suspense fallback, and the entry module graph must not
// statically import them (or the portrait/ONNX path) so they stay in on-demand chunks.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lazy, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ts from 'typescript';
import { LazyBoundary, LoadingFallback } from '../src/ui/lazy-screens';

const Pending = lazy(() => new Promise<{ default: ComponentType }>(() => {}));

// Every route/dialog fallback uses the shared .geoload block (muted text on the page background).
const fallbackLabels = [
  'Loading…', 'Loading tutorial…', 'Loading primary desk…', 'Loading observer desk…', 'Loading election cycle…',
  'Loading control room…', 'Loading broadcast room…', 'Loading broadcast output…', 'Loading producer view…', 'Loading observer harness…',
  'Loading observer audio…', 'Loading multiplayer game…', 'Loading report…', 'Loading contingent election…',
  'Loading saves…', 'Loading how to play…', 'Loading portrait editor…', 'Loading lab tools…', 'Tuning in…',
];
for (const label of fallbackLabels) {
  const html = renderToStaticMarkup(<LazyBoundary label={label}><Pending /></LazyBoundary>);
  assert.match(html, /class="geoload"/, `fallback styling for "${label}"`);
  assert.match(html, /role="status"/, `status role for "${label}"`);
  assert.ok(html.includes(label), `fallback shows "${label}"`);
  assert.ok(!html.includes('NaN') && !html.includes('undefined'), `clean fallback markup for "${label}"`);
}
assert.equal(renderToStaticMarkup(<LoadingFallback />), '<div class="geoload" role="status">Loading…</div>');
assert.ok(renderToStaticMarkup(<LazyBoundary><Pending /></LazyBoundary>).includes('Loading…'), 'default fallback label');

const root = fileURLToPath(new URL('../', import.meta.url));

function resolveModule(fromDir: string, specifier: string): string {
  const base = resolve(fromDir, specifier);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}.mjs`, `${base}.json`,
    join(base, 'index.ts'), join(base, 'index.tsx'), join(base, 'index.js')];
  const found = candidates.find(candidate => existsSync(candidate));
  assert.ok(found, `cannot resolve ${specifier} from ${fromDir}`);
  return found!;
}

function moduleEdges(file: string): { staticEdges: string[]; dynamicEdges: string[] } {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const staticEdges: string[] = [];
  const dynamicEdges: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const literal = node.moduleSpecifier;
      if (literal && ts.isStringLiteral(literal)) {
        const spec = literal.text;
        if (spec.startsWith('.') && !spec.endsWith('.css')) {
          let typeOnly = false;
          if (ts.isImportDeclaration(node)) {
            const clause = node.importClause;
            typeOnly = !!clause?.isTypeOnly || (!!clause && !clause.name && !!clause.namedBindings
              && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0
              && clause.namedBindings.elements.every(element => element.isTypeOnly));
          } else {
            typeOnly = node.isTypeOnly || (!!node.exportClause && ts.isNamedExports(node.exportClause)
              && node.exportClause.elements.length > 0 && node.exportClause.elements.every(element => element.isTypeOnly));
          }
          if (!typeOnly) staticEdges.push(resolveModule(dirname(file), spec));
        }
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      const spec = node.arguments[0].text;
      if (spec.startsWith('.')) dynamicEdges.push(resolveModule(dirname(file), spec));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { staticEdges, dynamicEdges };
}

const entry = resolve(root, 'src/main.tsx');
const staticGraph = new Set<string>();
const dynamicTargets = new Set<string>();
const queue = [entry];
while (queue.length) {
  const file = queue.pop()!;
  if (staticGraph.has(file)) continue;
  staticGraph.add(file);
  const { staticEdges, dynamicEdges } = moduleEdges(file);
  for (const target of dynamicEdges) dynamicTargets.add(target);
  for (const target of staticEdges) if (!staticGraph.has(target)) queue.push(target);
}

const lazyModules = [
  'src/ui/PrimaryDesk.tsx', 'src/ui/CycleDesk.tsx', 'src/ui/LabPanel.tsx', 'src/ui/Report.tsx',
  'src/ui/ContingentElection.tsx', 'src/ui/ObserverDesk.tsx', 'src/ui/ObserverHarness.tsx',
  'src/ui/BroadcasterDesk.tsx', 'src/ui/BroadcasterCycle.tsx', 'src/ui/BroadcastRoom.tsx', 'src/ui/BroadcastOutput.tsx',
  'src/ui/ObserverAudioHarness.tsx', 'src/ui/mp/MpGame.tsx', 'src/ui/mp/WatchGame.tsx',
  'src/ui/mp/WatchCycleGame.tsx', 'src/ui/SavesDialog.tsx', 'src/ui/Tutorial.tsx', 'src/ui/PortraitEditor.tsx',
];
for (const modulePath of lazyModules) {
  const absolute = resolve(root, modulePath);
  assert.ok(!staticGraph.has(absolute), `${modulePath} must not be in the entry static import graph`);
  assert.ok(dynamicTargets.has(absolute), `${modulePath} must be reachable through a dynamic import`);
}

// The ONNX portrait worker stays behind PortraitEditor and is never in the startup graph.
for (const modulePath of ['src/ui/portrait-cutout.ts', 'src/ui/portrait-cutout.worker.ts']) {
  assert.ok(!staticGraph.has(resolve(root, modulePath)), `${modulePath} must stay off the startup graph`);
}

// The large projection backdrop is not prefetched at startup.
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
assert.ok(!html.includes('decision-desk-mark.svg') || !/<link[^>]+rel=["']preload["'][^>]*decision-desk-mark/.test(html), 'broadcast mark is not prefetched at startup');
assert.ok(!/<link[^>]+rel=["']prefetch["']/.test(html), 'no image prefetch in index.html');
// Broadcast-only fonts load when a broadcast screen needs them, not before the start screen paints.
assert.ok(!/<link[^>]+rel=["']preload["'][^>]*\.(ttf|woff2?)/.test(html), 'no web font is preloaded before the start screen paints');

console.log('lazy loading ok:', staticGraph.size, 'static modules;', dynamicTargets.size, 'dynamic targets');
