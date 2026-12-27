// The election desk's footer under the live board keeps the map hint when a race is selected (#176 dropped it).
import { readFileSync } from 'node:fs';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };

const app = readFileSync('src/ui/App.tsx', 'utf8');
const footerHint = app.split(/\r?\n/).find(line => line.includes('className="desk-map-help"')) ?? '';

ok(footerHint !== '', 'the desk footer has a map hint line');
ok(footerHint.includes("'Double-click a state for counties'"), 'the hint shows while a race is selected on the live board');
ok(footerHint.includes('Select a state or chamber seat to begin'), 'the hint still asks for a selection when none is made');

console.log(`desk map hint: passed (${checks} checks)`);
