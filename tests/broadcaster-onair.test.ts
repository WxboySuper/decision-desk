import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { makeOnAir } from '../src/ui/broadcaster-onair';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

const game = new Game(generateScenario({ seed: 'BCR-ONAIR-1', network: 'x', modes: { pres: true, sen: true, hou: false, gov: true }, assist: 'analyst', observer: {} }));
const onAir = makeOnAir(game);
ok(onAir.game.calls.size === 0, 'the program feed starts with no calls');
ok(onAir.game.tally('PRES').called.every(value => value === 0), 'tally ignores calls before they air');

onAir.game.setPlaying(true);
ok(game.playing, 'writes and methods pass through to the real game');
game.setPlaying(false);
game.finishAll();
ok(game.calls.size > 3, 'the observer desk makes several calls');
ok(onAir.game.calls.size === 0, 'desk calls remain hidden until aired');

const presIds = [...game.calls.keys()].filter(id => {
  const kind = game.byId.get(id)?.kind;
  return kind === 'PRES' || kind === 'PRES_CD';
}).slice(0, 3);
let notified = 0;
const unsubscribe = onAir.game.subscribe(() => notified++);
const beforeAir = onAir.game.getVersion();
onAir.air(presIds);
ok(notified === 1, 'airing calls notifies subscribers');
onAir.air(presIds);
onAir.unair(['not-a-call']);
ok(notified === 1, 'air and unair leave unchanged sets quiet');
ok(onAir.game.getVersion() !== beforeAir && onAir.game.version === onAir.game.getVersion(), 'airing changes the composite version');
const airedTally = onAir.game.tally('PRES');
const expectedSeats = presIds.reduce((sum, id) => sum + (game.byId.get(id)?.ev ?? 1), 0);
ok(airedTally.called.reduce((sum, value) => sum + value, 0) === expectedSeats, 'tally counts only aired calls');
const callView = onAir.game.calls;
void onAir.game.playing;
ok(callView === onAir.game.calls, 'filtered calls map is cached between unrelated reads');
const beforeUnair = onAir.game.getVersion();
onAir.unair(presIds.slice(0, 1));
ok(onAir.game.getVersion() !== beforeUnair, 'unairing changes the composite version');
const afterUnsubscribe = notified;
unsubscribe();
onAir.air(presIds.slice(0, 1));
ok(notified === afterUnsubscribe, 'unsubscribe stops air notifications');

const beforeGameChange = onAir.game.getVersion();
game.setSpeed(game.speedIdx);
ok(onAir.game.getVersion() !== beforeGameChange, 'game changes update the composite version');
const deleted = presIds[0];
if (deleted) {
  onAir.air([deleted]);
  game.calls.delete(deleted);
  game.setSpeed(game.speedIdx);
  ok(!onAir.game.calls.has(deleted), 'deleted desk calls disappear from the aired view');
}

ok(onAir.isAired(presIds[0] ?? ''), 'isAired tracks the aired set');
ok(onAir.aired().has(presIds[0] ?? ''), 'aired returns a readonly snapshot of the aired set');

console.log(`broadcaster on-air tests passed (${checks} checks)`);
