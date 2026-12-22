// Builds the county list (src/sim/counties.json) and map geometry (src/ui/geo.json).
// Sources (all public GitHub datasets):
//   - topojson/us-atlas  (npm `us-atlas`): Census county + state boundaries, pre-projected (Albers USA, 975x610), keyed by FIPS
//   - plotly/datasets minoritymajority.csv: county populations, keyed by FIPS
// Run: node scripts/build-counties.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { feature, mesh } from 'topojson-client';

const PLOTLY = 'https://raw.githubusercontent.com/plotly/datasets/master/minoritymajority.csv';
const STATE_FIPS = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL',
  '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME',
  '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH',
  '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI',
  '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY',
};

const readJson = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const counties = readJson('../node_modules/us-atlas/counties-albers-10m.json');
const states = readJson('../node_modules/us-atlas/states-albers-10m.json');

// ---- populations & official names by FIPS ----
const csv = (await (await fetch(PLOTLY)).text()).trim().split('\n').slice(1);
const pop = new Map();
const cname = new Map();
for (const line of csv) {
  const c = line.split(',');
  const fips = c[0].padStart(5, '0');
  pop.set(fips, parseInt(c[3], 10) || 0);
  cname.set(fips, c[2]);
}

// ---- previous presidential results by FIPS (tonmcg/US_County_Level_Election_Results_08-24) ----
const TONMCG = 'https://raw.githubusercontent.com/tonmcg/US_County_Level_Election_Results_08-24/master/';
const hist = {}; // fips -> { 2016: [margin, votes], ... }
async function loadYear(y) {
  const rows = (await (await fetch(TONMCG + y + '_US_County_Level_Presidential_Results.csv')).text()).trim().split('\n');
  const h = rows[0].split(',').map((x) => x.replace(/"/g, ''));
  const fi = h.findIndex((x) => /fips/i.test(x));
  const di = h.indexOf('votes_dem');
  const gi = h.indexOf(y === 2016 ? 'votes_gop' : 'votes_gop');
  const ti = h.indexOf('total_votes');
  for (const line of rows.slice(1)) {
    // quoted numbers like "37,410" contain commas; only trust rows whose parsed fields are sane
    const c = line.match(/("[^"]*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/"/g, ''));
    const fips = String(c[fi]).padStart(5, '0');
    const d = parseFloat(c[di]);
    const g = parseFloat(c[gi]);
    const t = parseFloat(c[ti]);
    if (!(t > 0) || !isFinite(d) || !isFinite(g)) continue;
    (hist[fips] ??= {})[y] = [Math.round(((d - g) / t) * 1000) / 10, Math.round(t)];
  }
}
for (const y of [2016, 2020, 2024]) await loadYear(y);

// ---- path helpers ----
const r1 = (n) => Math.round(n * 10) / 10;
function ringPath(ring) {
  let d = '';
  let px = NaN;
  let py = NaN;
  let n = 0;
  for (const [x0, y0] of ring) {
    const x = r1(x0);
    const y = r1(y0);
    if (x === px && y === py) continue;
    d += (n === 0 ? 'M' : 'L') + x + ' ' + y;
    px = x;
    py = y;
    n++;
  }
  return n >= 3 ? d + 'Z' : '';
}
function geomPath(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map((p) => p.map(ringPath).join('')).join('');
}
function bbox(g) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [r1(x0), r1(y0), r1(x1), r1(y1)];
}

// ---- counties ----
const out = {};
const geoCounties = {};
const feats = feature(counties, counties.objects.counties).features;
const byState = {};
for (const f of feats) {
  const id = String(f.id).padStart(5, '0');
  const abbr = STATE_FIPS[id.slice(0, 2)];
  if (!abbr || !f.geometry) continue;
  const d = geomPath(f.geometry);
  if (!d) continue;
  geoCounties[id] = d;
  let name = cname.get(id) || f.properties.name;
  let word = 'County';
  const m = name.match(/\s+(County|Parish|Borough|Census Area|Municipality|city and borough|City and Borough)$/i);
  if (m) {
    word = m[1][0].toUpperCase() + m[1].slice(1);
    if (/^(County|Parish)$/i.test(m[1])) name = name.slice(0, -m[0].length);
  } else if (/ city$/i.test(name)) word = 'City';
  (byState[abbr] ??= []).push({ name, word, pop: pop.get(id) || 0, fips: id });
}
for (const [abbr, list] of Object.entries(byState)) {
  for (const x of list) if (!x.pop) x.pop = 4000;
  const seen = new Set();
  for (const x of list) {
    if (seen.has(x.name)) x.name = `${x.name} (${x.fips})`;
    seen.add(x.name);
  }
  list.sort((a, b) => b.pop - a.pop);
  out[abbr] = list.map((x) => {
    let h = hist[x.fips];
    // Alaska reports by legislative district, so FIPS-keyed rows are wrong; also reject implausible turnout/population ratios.
    if (abbr === 'AK' || (h && h[2024] && (h[2024][1] / x.pop < 0.1 || h[2024][1] / x.pop > 1.3))) h = undefined;
    return [x.name, x.word, x.pop, 0, 0, x.fips, h ? [h[2016]?.[0] ?? null, h[2020]?.[0] ?? null, h[2024]?.[0] ?? null, h[2024]?.[1] ?? null] : null];
  });
}
// DC: eight wards in the sim; the map draws DC as one shape colored by the DC contest.
out.DC = Array.from({ length: 8 }, (_, i) => [`Ward ${i + 1}`, 'Ward', 80000, 0, 0]);

// ---- states ----
const stateGeo = {};
for (const f of feature(states, states.objects.states).features) {
  const abbr = STATE_FIPS[String(f.id).padStart(2, '0')];
  if (!abbr || !f.geometry) continue;
  stateGeo[abbr] = { d: geomPath(f.geometry), bbox: bbox(f.geometry) };
}
const border = mesh(states, states.objects.states, (a, b) => a !== b);
const borderD = border.coordinates.map((line) => 'M' + line.map(([x, y]) => r1(x) + ' ' + r1(y)).join('L')).join('');

writeFileSync(new URL('../src/sim/counties.json', import.meta.url), JSON.stringify(out));
writeFileSync(new URL('../src/ui/geo.json', import.meta.url), JSON.stringify({ w: 975, h: 610, counties: geoCounties, states: stateGeo, border: borderD }));

const total = Object.values(out).reduce((a, l) => a + l.length, 0);
const withHist = Object.values(out).flat().filter((r) => r[6] && r[6][2] != null).length;
console.log(`counties with 2024 history: ${withHist}`);
console.log(`states ${Object.keys(out).length}, counties ${total}, with geometry ${Object.keys(geoCounties).length}`);
for (const a of ['TX', 'VA', 'CT', 'AK', 'DC']) console.log(a, out[a].length, out[a].slice(0, 3).map((x) => `${x[0]} ${x[2]}`).join(' | '));
