import { raceAfterGraphic, raceUnderGraphic } from '../src/ui/observer-stage';
import type { DirectorItem } from '../src/ui/observer-director';

let checks = 0;
const is = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: ${actual}`); };
const call = { kind: 'call', id: 'c', contestId: 'KY-02' } as unknown as DirectorItem;
const batch = { kind: 'batch', id: 'b', contestIds: ['KY-02', 'IN-01'] } as unknown as DirectorItem;
const closing = { kind: 'closing', id: 'x' } as unknown as DirectorItem;

is(raceUnderGraphic('VT-00', call), 'VT-00', 'the previous picture holds under the fade');
is(raceUnderGraphic(null, call), null, 'a board view holds under the fade');
is(raceUnderGraphic('KY-02', call), null, 'a race already on screen leaves before its own call fades in');
is(raceUnderGraphic('IN-01', batch), null, 'batched races never sit under their card');
is(raceAfterGraphic('VT-00', call), 'KY-02', 'the called race takes the picture once the graphic ends');
is(raceAfterGraphic(null, batch), 'KY-02', 'a batch hands over to its first race');
is(raceAfterGraphic('VT-00', closing), 'VT-00', 'graphics without a race keep the picture');
console.log(`observer call picture hold: ${checks} checks passed`);
