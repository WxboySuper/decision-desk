import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { districtCityPoints } from '../src/ui/houseCityLabels';

// A district map labels only the cities inside the district it draws. Before this, Louisville
// and Lexington floated in empty space on district maps they were not part of.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const districts = (JSON.parse(readFileSync('public/broadcast/house-districts-119.json', 'utf8')) as { states: Record<string, { id: string; d: string }[]> }).states.KY;
const shape = (id: string) => districts.find(district => district.id === id)!.d;

const inKy03 = districtCityPoints('KY', [shape('KY-03')]).map(city => city.name);
ok(inKy03.includes('Louisville'), 'Louisville is labelled on the KY-03 map, where it sits');

const inKy01 = districtCityPoints('KY', [shape('KY-01')]).map(city => city.name);
ok(!inKy01.includes('Louisville'), 'Louisville is not labelled on the KY-01 map, outside its shape');
ok(!inKy01.includes('Lexington'), 'Lexington is not labelled on the KY-01 map, outside its shape');

console.log(`house map cities: ${checks} checks passed`);
