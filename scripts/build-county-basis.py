#!/usr/bin/env python3
# Data sources: MEDSL election-context-2018 (MIT licence) and this repo's county election history.
"""Build src/sim/county-basis.json for generation version 4.

For every county in src/sim/counties.json:
  [x_km, y_km, b0..b5]
x/y   approximate km coordinates (county polygon vertex mean from src/ui/geo.json, scaled so the lower-48
      width is ~4,600 km). Only used for distance-decay effects; AK/HI are insets and are far from everything.
b0..b5 nationally standardised (vote-weighted mean 0, SD 1) county covariates, all public history:
      b0 swing 2012->2016, b1 swing 2016->2020, b2 swing 2020->2024 (D-R margin, pts of total vote)
      b3 college share, b4 Hispanic share, b5 Black share (ACS 2012-16)
Sources: counties.json history (tonmcg 2016/2020/2024), MEDSL election-context-2018 (MIT licence;
2012/2016 results + ACS): https://github.com/MEDSL/2018-elections-unoffical
Usage: python scripts/build-county-basis.py path/to/election-context-2018.csv
"""
import csv, json, re, sys
import math

ROOT = __file__.rsplit('/scripts/', 1)[0]
counties = json.load(open(f'{ROOT}/src/sim/counties.json'))
geo = json.load(open(f'{ROOT}/src/ui/geo.json'))['counties']
ec = {}
for row in csv.DictReader(open(sys.argv[1])):
    try: ec[str(int(row['fips'])).zfill(5)] = row
    except ValueError: pass

def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None

cent = {}
for f, path in geo.items():
    pts = [(float(a), float(b)) for a, b in re.findall(r'(-?\d+\.?\d*)[ ,](-?\d+\.?\d*)', path)]
    if pts: cent[f] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
l48 = [v for f, v in cent.items() if f[:2] not in ('02', '15')]
scale = 4600 / (max(v[0] for v in l48) - min(v[0] for v in l48))

rows = []
for st, lst in counties.items():
    for c in lst:
        fips = c[5] if len(c) > 5 else None
        h = c[6] if len(c) > 6 else None
        if not fips: continue
        e = ec.get(fips)
        m12 = m16x = None
        if e:
            t12 = sum(num(e[k]) or 0 for k in ('romney12', 'obama12', 'otherpres12'))
            t16 = sum(num(e[k]) or 0 for k in ('trump16', 'clinton16', 'otherpres16'))
            if t12 > 0: m12 = 100 * ((num(e['obama12']) or 0) - (num(e['romney12']) or 0)) / t12
            if t16 > 0: m16x = 100 * ((num(e['clinton16']) or 0) - (num(e['trump16']) or 0)) / t16
        m16, m20, m24 = (h[0], h[1], h[2]) if h else (None, None, None)
        w = (h[3] if h and h[3] else c[2] * 0.42)
        feats = [
            (m16x - m12) if (m12 is not None and m16x is not None) else None,
            (m20 - m16) if (m16 is not None and m20 is not None) else None,
            (m24 - m20) if (m20 is not None and m24 is not None) else None,
            (100 - num(e['lesscollege_pct'])) if e and num(e['lesscollege_pct']) is not None else None,
            num(e['hispanic_pct']) if e else None,
            num(e['black_pct']) if e else None,
        ]
        rows.append((st, fips, w, cent.get(fips), feats))

out = {}
K = 6
means, sds = [], []
for k in range(K):
    vals = [(r[2], r[4][k]) for r in rows if r[4][k] is not None]
    W = sum(w for w, _ in vals); mu = sum(w * v for w, v in vals) / W
    sd = math.sqrt(sum(w * (v - mu) ** 2 for w, v in vals) / W)
    means.append(mu); sds.append(sd)
state_xy = {}
for st, f, w, xy, _ in rows:
    if xy: state_xy.setdefault(st, []).append(xy)
for st, f, w, xy, feats in rows:
    if not xy:
        pts = state_xy.get(st, [(0, 0)]); xy = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    z = [0.0 if v is None else max(-6, min(6, (v - means[k]) / sds[k])) for k, v in enumerate(feats)]
    out[f] = [round(xy[0] * scale), round(xy[1] * scale)] + [round(v, 2) for v in z]
json.dump(out, open(f'{ROOT}/src/sim/county-basis.json', 'w'), separators=(',', ':'))
print(f'{len(out)} counties; scale {scale:.3f} km/px; feature means {[round(m,2) for m in means]} sds {[round(s,2) for s in sds]}')
print('missing per feature:', [sum(1 for r in rows if r[4][k] is None) for k in range(K)])
