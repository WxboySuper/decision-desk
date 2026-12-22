import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { CycleGame } from '../src/sim/cycle-game';
import { generateScenario } from '../src/sim/generate';
import { AccessibleDialog } from '../src/ui/AccessibleDialog';
import { Report } from '../src/ui/Report';
import { SavesDialog } from '../src/ui/SavesDialog';
import { TurnReportModal } from '../src/ui/TurnReport';
import { HowToPlay } from '../src/ui/LegacyTutorial';
import { ContingentElection } from '../src/ui/ContingentElection';
import { PrimaryNightOpen } from '../src/ui/PrimaryNightOpen';
import { ShortcutCheatSheet } from '../src/ui/BroadcasterShortcuts';
import { DEFAULT_KEYMAP } from '../src/ui/broadcaster-keys';
import { RecapDialog } from '../src/ui/BroadcasterParts';
import { ObserverBatchCard } from '../src/ui/ObserverBatchCard';
import { ObserverCredits } from '../src/ui/ObserverCredits';
import { Ctx } from '../src/ui/store';

const noop = () => {};

function assertDialogMarkup(name: string, html: string, opts: { modal?: boolean; labelledBy?: boolean; label?: string } = {}) {
  const modal = opts.modal ?? true;
  assert.ok(html.includes('role="dialog"'), `${name}: missing role="dialog"`);
  assert.ok(html.includes(`aria-modal="${modal ? 'true' : 'false'}"`), `${name}: expected aria-modal="${modal ? 'true' : 'false'}"`);
  if (opts.labelledBy) {
    const match = html.match(/aria-labelledby="([^"]+)"/);
    assert.ok(match && match[1], `${name}: missing aria-labelledby`);
    assert.ok(html.includes(`id="${match[1]}"`), `${name}: aria-labelledby target id="${match[1]}" not found`);
  } else if (opts.label) {
    assert.ok(html.includes(`aria-label="${opts.label}"`), `${name}: missing aria-label="${opts.label}"`);
  } else {
    assert.ok(html.includes('aria-label=') || html.includes('aria-labelledby='), `${name}: missing accessible name`);
  }
  assert.ok(!html.includes('NaN') && !html.includes('undefined'), `${name}: contains NaN or undefined`);
}

// 1. Direct AccessibleDialog wrapper (modal + non-modal + section)
assertDialogMarkup(
  'AccessibleDialog(default)',
  renderToStaticMarkup(<AccessibleDialog ariaLabel="Test dialog"><button type="button">OK</button></AccessibleDialog>),
  { modal: true, label: 'Test dialog' },
);
assertDialogMarkup(
  'AccessibleDialog(embedded)',
  renderToStaticMarkup(<AccessibleDialog as="section" modal={false} ariaLabel="Embedded dialog"><div>Body</div></AccessibleDialog>),
  { modal: false, label: 'Embedded dialog' },
);

// Build fixtures for desk, turn, deadlock, and primary dialogs
const turnGame = new Game(generateScenario({ seed: 'A11YTURN', playMode: 'turn', turnMinutes: 5, modes: { pres: true, sen: true, hou: false }, network: 'Desk', assist: 'rookie' }));
turnGame.endTurn({ skipQuiet: true });
const ctx = { game: turnGame, selected: null, select: noop, view: 'overview' as const, setView: noop, openReport: noop, openSaves: noop, openHelp: noop, mp: null };

// 2. Report
const reportHtml = renderToStaticMarkup(<Ctx.Provider value={ctx}><Report game={turnGame} onClose={noop} onNew={noop} /></Ctx.Provider>);
assertDialogMarkup('Report', reportHtml, { labelledBy: true });
assert.ok(reportHtml.includes('aria-label="Close"'), 'Report: icon-only close button missing aria-label="Close"');

// 3. SavesDialog
const savesHtml = renderToStaticMarkup(<SavesDialog game={turnGame} onLoad={noop} onClose={noop} />);
assertDialogMarkup('SavesDialog', savesHtml, { labelledBy: true });
assert.ok(savesHtml.includes('aria-label="Close"'), 'SavesDialog: icon-only close button missing aria-label="Close"');

// 4. TurnReportModal
const turnHtml = renderToStaticMarkup(<Ctx.Provider value={ctx}><TurnReportModal game={turnGame} watermark={0} onContinue={noop} /></Ctx.Provider>);
assertDialogMarkup('TurnReportModal', turnHtml, { labelledBy: true });

// 5. LegacyTutorial HowToPlay
const howToHtml = renderToStaticMarkup(<HowToPlay onClose={noop} onPractice={noop} />);
assertDialogMarkup('HowToPlay', howToHtml, { labelledBy: true });
assert.ok(howToHtml.includes('aria-label="Close"'), 'HowToPlay: missing aria-label="Close"');

// 6. ContingentElection
const deadlock = new Game(generateScenario({ seed: 'SHAKEUP32', generationVersion: 5, difficulty: 'normal', modes: { pres: true, sen: true, hou: true, gov: true }, network: 'Desk', assist: 'analyst', playMode: 'live' }));
for (const c of deadlock.contests.filter(c => c.kind === 'PRES' || c.kind === 'PRES_CD')) {
  deadlock.calls.set(c.id, { contestId: c.id, cand: c.winner, t: 0, pctIn: 1, verdict: 'confirmed', points: 0 });
}
const contingentHtml = renderToStaticMarkup(<ContingentElection game={deadlock} onClose={noop} />);
assertDialogMarkup('ContingentElection', contingentHtml, { label: 'Contingent election' });

// 7. PrimaryNightOpen (modal + embedded)
const primaryGame = CycleGame.start({ seed: 'A11YPRIM', cycle: { version: 1, parties: ['D', 'R'], newsLevel: 'normal' }, modes: { pres: true, sen: false, hou: false }, network: 'Desk', assist: 'analyst', playMode: 'live', turnMinutes: 10, observer: {} }).primary;
const firstDate = primaryGame.contests.find(c => c.primary?.date)?.primary?.date ?? '2028-02-03';
const pnoModalHtml = renderToStaticMarkup(<PrimaryNightOpen game={primaryGame} date={firstDate} onClose={noop} />);
assertDialogMarkup('PrimaryNightOpen(modal)', pnoModalHtml, { modal: true });
assert.ok(pnoModalHtml.includes('class="pno-close"') && pnoModalHtml.includes('aria-label="Close"'), 'PrimaryNightOpen: missing visible Close button');
const pnoEmbeddedHtml = renderToStaticMarkup(<PrimaryNightOpen embedded game={primaryGame} date={firstDate} onClose={noop} />);
assertDialogMarkup('PrimaryNightOpen(embedded)', pnoEmbeddedHtml, { modal: false });
assert.ok(!pnoEmbeddedHtml.includes('class="pno-close"'), 'PrimaryNightOpen(embedded): should not render interactive Close button');

// 8. ShortcutCheatSheet
const cheatHtml = renderToStaticMarkup(<ShortcutCheatSheet open onClose={noop} keymap={DEFAULT_KEYMAP} />);
assertDialogMarkup('ShortcutCheatSheet', cheatHtml, { label: 'Keyboard shortcuts' });

// 9. RecapDialog
const recapHtml = renderToStaticMarkup(
  <RecapDialog
    game={turnGame}
    station="DESK TV"
    finished={false}
    onClose={noop}
    onNew={noop}
    report={{
      callsAired: 3,
      firstOnAir: 1,
      medianDelayMin: 2,
      countdownsRun: 1,
      bannersWritten: 0,
      savedByWaiting: 1,
      correctionsAired: 0,
      callsByMethod: { graphic: 2, banner: 1, crawl: 0, batch: 0, auto: 0 },
      topRaces: [],
    }}
  />,
);
assertDialogMarkup('RecapDialog', recapHtml, { label: 'Show recap' });

// 10. ObserverBatchCard (modal with onDone vs non-modal without onDone / embedded)
const firstContest = turnGame.contests[0];
turnGame.calls.set(firstContest.id, { contestId: firstContest.id, cand: 0, t: 10, pctIn: 0.5, verdict: 'pending', points: 0 });
const batchModalHtml = renderToStaticMarkup(<ObserverBatchCard game={turnGame} contestIds={[firstContest.id]} station="DESK TV" onDone={noop} />);
assertDialogMarkup('ObserverBatchCard(modal)', batchModalHtml, { modal: true, label: 'DESK TV projections' });
const batchPreviewHtml = renderToStaticMarkup(<ObserverBatchCard game={turnGame} contestIds={[firstContest.id]} station="DESK TV" />);
assertDialogMarkup('ObserverBatchCard(preview)', batchPreviewHtml, { modal: false, label: 'DESK TV projections' });
const batchEmbeddedHtml = renderToStaticMarkup(<ObserverBatchCard embedded game={turnGame} contestIds={[firstContest.id]} station="DESK TV" onDone={noop} />);
assertDialogMarkup('ObserverBatchCard(embedded)', batchEmbeddedHtml, { modal: false, label: 'DESK TV projections' });

// 11. ObserverCredits (closed initially; trigger button exposes aria-expanded)
const creditsClosedHtml = renderToStaticMarkup(<ObserverCredits />);
assert.ok(creditsClosedHtml.includes('aria-expanded="false"') && creditsClosedHtml.includes('aria-label="Audio credits"'), 'ObserverCredits: trigger button missing ARIA attributes');

console.log('accessible-dialog: ok');
