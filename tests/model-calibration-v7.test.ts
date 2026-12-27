import assert from 'node:assert/strict';
import { measureCalibration } from '../scripts/measure-calibration';
import { SOLO_GENERATION_VERSION } from '../src/ui/lab';

// #30: a desk reading of 90% may be wrong at most one time in ten, for every race type, on current nights.
// Longer views: npx tsx scripts/measure-calibration.ts <generation> <nights>
const views = measureCalibration(SOLO_GENERATION_VERSION, 2);
for (const kind of ['PRES', 'PRES_CD', 'SEN', 'GOV', 'HOU', 'PRIMARY']) assert.ok(views[kind]?.reached, kind + ' is covered');
for (const [kind, view] of Object.entries(views)) {
  assert.ok(view.wrong / view.reached <= .1, `${kind}: ${view.wrong} wrong of ${view.reached} reads at 90%`);
  assert.equal(view.early, 0, kind + ' must not read 90% before 10% is in');
}
console.log('90% reads stay honest for every race type');
