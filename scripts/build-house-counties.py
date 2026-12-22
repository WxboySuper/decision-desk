"""Precompute county pieces for the fixed 119th-Congress House map.

Usage: python3 scripts/build-house-counties.py path/to/cb_2025_us_cd119_500k.shp path/to/cb_2025_us_county_500k.shp
Requires pyshp and shapely only when regenerating these checked-in assets.
Both inputs must be the 2025 Census 1:500,000 cartographic boundaries. Intersect
before display simplification: independently simplified paths create fake slivers.
"""
import json
import math
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import shapefile
from shapely import make_valid
from shapely.geometry import shape
from shapely.ops import transform

CODES = dict(entry.split() for entry in "01 AL|02 AK|04 AZ|05 AR|06 CA|08 CO|09 CT|10 DE|12 FL|13 GA|15 HI|16 ID|17 IL|18 IN|19 IA|20 KS|21 KY|22 LA|23 ME|24 MD|25 MA|26 MI|27 MN|28 MS|29 MO|30 MT|31 NE|32 NV|33 NH|34 NJ|35 NM|36 NY|37 NC|38 ND|39 OH|40 OK|41 OR|42 PA|44 RI|45 SC|46 SD|47 TN|48 TX|49 UT|50 VT|51 VA|53 WA|54 WV|55 WI|56 WY".split('|'))


def project(x, y, alaska=False):
    if alaska and x > 0:
        x -= 360
    return x * 100, -math.log(math.tan(math.pi / 4 + y * math.pi / 360)) * 180 / math.pi * 100


def polygons(geometry):
    if geometry.geom_type == 'Polygon':
        return [geometry]
    return [polygon for part in getattr(geometry, 'geoms', []) for polygon in polygons(part)]


def path_for(polygon):
    return ''.join('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in ring.coords) + 'Z' for ring in [polygon.exterior, *polygon.interiors])


def normalized_name(name):
    name = ''.join(char for char in unicodedata.normalize('NFKD', name) if not unicodedata.combining(char)).lower()
    name = re.sub(r'\s+(county|parish|borough|census area|municipality)\s*$', '', name)
    return ' '.join(name.replace("'", '').replace('’', '').split())


counties = {}
for record in shapefile.Reader(sys.argv[2]).iterShapeRecords():
    values = record.record.as_dict()
    state = CODES.get(values['STATEFP'])
    if state:
        geometry = make_valid(shape(record.shape.__geo_interface__))
        counties.setdefault(state, []).append((values, geometry))
name_counts = {state: Counter(normalized_name(values['NAME']) for values, _ in rows) for state, rows in counties.items()}

states = {}
for record in shapefile.Reader(sys.argv[1]).iterShapeRecords():
    values = record.record.as_dict()
    state = CODES.get(values['STATEFP'])
    if not state or values['CD119FP'] == 'ZZ':
        continue
    number = max(1, int(values['CD119FP']))
    district_id = f'{state}-{number:02d}'
    district = make_valid(shape(record.shape.__geo_interface__))
    pieces = []
    for county_values, county in counties[state]:
        if not district.intersects(county):
            continue
        clipped = district.intersection(county)
        # Only polygonal overlap. Shared edges and corners are not county pieces.
        if clipped.area <= 0:
            continue
        # The negligible angular tolerance covers floating-point overlay noise,
        # not a percentage/area cutoff that could discard a genuine narrow piece.
        partial = county.difference(district).area > 1e-12
        projected = transform(lambda x, y: project(x, y, state == 'AK'), clipped)
        projected = projected.simplify(.22, preserve_topology=True)
        name = county_values['NAME']
        pieces.append({
            'fips': county_values['GEOID'], 'name': name,
            'label': name + (' (partial county)' if partial else ''),
            'd': ''.join(path_for(polygon) for polygon in polygons(projected)),
            'bbox': [round(value, 1) for value in projected.bounds],
            'partial': partial,
            'legacyNameMatchSafe': name_counts[state][normalized_name(name)] == 1,
        })
    assert pieces, district_id
    pieces.sort(key=lambda piece: (piece['name'], piece['fips']))
    states.setdefault(state, {})[district_id] = pieces

assert len(states) == 50 and sum(map(len, states.values())) == 435
target = Path(__file__).resolve().parents[1] / 'public/broadcast/house-counties-119'
target.mkdir(parents=True, exist_ok=True)
for state, districts in states.items():
    payload = {'congress': 119, 'sourceYear': 2025, 'state': state, 'districts': dict(sorted(districts.items()))}
    (target / f'{state}.json').write_text(json.dumps(payload, separators=(',', ':')))
print(f'{sum(len(pieces) for districts in states.values() for pieces in districts.values()):,} county pieces across 435 districts; {sum(path.stat().st_size for path in target.glob("*.json")):,} bytes')
