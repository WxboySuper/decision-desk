// Compact simulation membership, derived from the same boundaries as the map.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const directory = new URL('public/broadcast/house-counties-119/', root);
const districts = {};
for (const file of readdirSync(directory).filter(file => file.endsWith('.json')).sort()) {
  const asset = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
  for (const [id, counties] of Object.entries(asset.districts)) {
    districts[id] = counties.map(({ fips, name, partial }) => [fips, name, partial]);
  }
}
if (Object.keys(districts).length !== 435) throw new Error('Expected all 435 House districts');
writeFileSync(new URL('src/sim/house-counties-119.json', root), JSON.stringify(districts) + '\n');
