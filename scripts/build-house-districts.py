"""Build compact SVG paths from the Census 119th Congress cartographic shapefile.

Usage: python3 scripts/build-house-districts.py path/to/cb_2025_us_cd119_500k.shp
Requires pyshp and shapely only when regenerating this checked-in asset.
Source: https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_cd119_500k.zip
"""
import json
import math
import sys
from pathlib import Path

import shapefile
from shapely.geometry import shape
from shapely.ops import transform

CODES = dict(entry.split() for entry in "01 AL|02 AK|04 AZ|05 AR|06 CA|08 CO|09 CT|10 DE|12 FL|13 GA|15 HI|16 ID|17 IL|18 IN|19 IA|20 KS|21 KY|22 LA|23 ME|24 MD|25 MA|26 MI|27 MN|28 MS|29 MO|30 MT|31 NE|32 NV|33 NH|34 NJ|35 NM|36 NY|37 NC|38 ND|39 OH|40 OK|41 OR|42 PA|44 RI|45 SC|46 SD|47 TN|48 TX|49 UT|50 VT|51 VA|53 WA|54 WV|55 WI|56 WY".split('|'))


def project(x, y, alaska=False):
    if alaska and x > 0:
        x -= 360
    return x * 100, -math.log(math.tan(math.pi / 4 + y * math.pi / 360)) * 180 / math.pi * 100


def path_for(polygon):
    rings = [polygon.exterior, *polygon.interiors]
    return ''.join('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in ring.coords) + 'Z' for ring in rings)


states = {}
reader = shapefile.Reader(sys.argv[1])
for record in reader.iterShapeRecords():
    values = record.record.as_dict()
    state = CODES.get(values['STATEFP'])
    if not state or values['CD119FP'] == 'ZZ':
        continue
    number = max(1, int(values['CD119FP']))  # Census 00 is the simulator's at-large 01.
    geometry = shape(record.shape.__geo_interface__)
    geometry = transform(lambda x, y: project(x, y, state == 'AK'), geometry)
    geometry = geometry.simplify(.22, preserve_topology=True)
    polygons = list(geometry.geoms) if geometry.geom_type == 'MultiPolygon' else [geometry]
    main_landmass = max(polygons, key=lambda item: item.area)
    anchor = main_landmass.representative_point()
    district = {'id': f'{state}-{number:02d}', 'number': number,
                'd': ''.join(path_for(polygon) for polygon in polygons),
                'bbox': [round(value, 1) for value in geometry.bounds],
                'anchor': [round(anchor.x, 1), round(anchor.y, 1)]}
    states.setdefault(state, []).append(district)

for districts in states.values():
    districts.sort(key=lambda district: district['number'])
assert len(states) == 50 and sum(map(len, states.values())) == 435
target = Path(__file__).resolve().parents[1] / 'public/broadcast/house-districts-119.json'
target.write_text(json.dumps({'congress': 119, 'sourceYear': 2025, 'states': states}, separators=(',', ':')))
print(f'{sum(map(len, states.values()))} districts in {len(states)} states; {target.stat().st_size:,} bytes')
