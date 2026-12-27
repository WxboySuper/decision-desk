import { primaryKeyAction, primaryKeyRows } from '../src/ui/primary-keys';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
const press = (key: string, mods: Partial<KeyboardEvent> = {}) => primaryKeyAction({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
const all = { live: true, cycle: true, solo: true };

const expected: Record<string, string> = {
  ArrowRight: 'next', ' ': 'play', n: 'closing', '[': 'previousRace', ']': 'nextRace', p: 'party',
  l: 'live', d: 'delegates', c: 'calendar', w: 'news', s: 'score',
  m: 'national', f: 'follow', z: 'counties', r: 'sidebar', '/': 'search', b: 'star',
};
for (const [key, action] of Object.entries(expected)) ok(press(key)?.action === action, `${key} is ${action}`);
ok(press('L')?.action === 'live', 'caps lock does not break a letter');
for (let digit = 1; digit <= 9; digit++) { const hit = press(String(digit)); ok(hit?.action === 'candidate' && hit.index === digit - 1, `${digit} picks candidate ${digit}`); }
for (const key of ['v', '?', 'Escape', 'Enter', '0', 'q']) ok(!press(key), `${key} is left to its own handler`);
ok(!press('s', { ctrlKey: true }) && !press('s', { metaKey: true }) && !press('d', { altKey: true }), 'browser and save combos are never taken');

const listed = primaryKeyRows(all).flatMap(section => section.rows);
const keys = listed.map(row => row.key);
ok(new Set(keys).size === keys.length, 'no key is listed twice');
for (const key of ['→', 'Space', 'N', '[', ']', 'P', 'L', 'D', 'C', 'W', 'S', 'M', 'F', 'Z', 'R', '/', 'B', 'V', '1–9', 'Enter', 'Esc', '?', 'Ctrl/⌘ + S']) ok(keys.some(k => k.split(' or ').includes(key) || k === key), `the list shows ${key}`);
const room = primaryKeyRows({ live: false, cycle: false, solo: false }).flatMap(section => section.rows).map(row => row.key);
for (const key of ['N', 'P', 'W', 'R', '/', 'Ctrl/⌘ + S']) ok(!room.includes(key), `a turn-based room does not list ${key}`);
console.log(`primary-keys: ${checks} checks passed`);
