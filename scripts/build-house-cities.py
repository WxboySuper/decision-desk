"""Extract a small, curated city set from the official 2024 Census Gazetteer ZIP.
Usage: python3 scripts/build-house-cities.py path/to/2024_Gaz_place_national.zip
"""
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

# Ordered for useful geographic context on a small broadcast map, not population ranking.
WANTED = {
    'AL': 'Birmingham|Montgomery|Mobile|Huntsville|Tuscaloosa',
    'AK': 'Anchorage|Fairbanks|Juneau|Nome',
    'AZ': 'Phoenix|Tucson|Flagstaff|Yuma|Prescott',
    'AR': 'Little Rock|Fayetteville|Fort Smith|Jonesboro|Pine Bluff',
    'CA': 'Los Angeles|San Francisco|San Diego|Sacramento|Fresno|Bakersfield',
    'CO': 'Denver|Colorado Springs|Pueblo|Grand Junction|Fort Collins',
    'CT': 'Hartford|New Haven|Bridgeport|Stamford|New London',
    'DE': 'Wilmington|Dover|Newark',
    'FL': 'Miami|Tampa|Orlando|Jacksonville|Tallahassee|Pensacola',
    'GA': 'Atlanta|Savannah|Augusta=Augusta-Richmond County|Columbus|Macon=Macon-Bibb County',
    'HI': 'Honolulu=Urban Honolulu|Hilo|Kahului|Lihue',
    'ID': 'Boise|Idaho Falls|Pocatello|Twin Falls|Coeur d\'Alene',
    'IL': 'Chicago|Springfield|Peoria|Rockford|Champaign',
    'IN': 'Indianapolis|Fort Wayne|Evansville|South Bend|Gary',
    'IA': 'Des Moines|Cedar Rapids|Davenport|Sioux City|Waterloo',
    'KS': 'Wichita|Topeka|Kansas City|Manhattan|Dodge City|Lawrence',
    'KY': 'Louisville=Louisville/Jefferson County|Lexington=Lexington-Fayette|Bowling Green|Owensboro|Paducah',
    'LA': 'New Orleans|Baton Rouge|Shreveport|Lafayette|Lake Charles',
    'ME': 'Portland|Augusta|Bangor|Lewiston|Presque Isle',
    'MD': 'Baltimore|Annapolis|Frederick|Cumberland|Salisbury',
    'MA': 'Boston|Worcester|Springfield|Lowell|New Bedford',
    'MI': 'Detroit|Grand Rapids|Lansing|Flint|Traverse City|Marquette',
    'MN': 'Minneapolis|Duluth|Rochester|St. Cloud|Moorhead',
    'MS': 'Jackson|Gulfport|Hattiesburg|Tupelo|Meridian',
    'MO': 'Kansas City|St. Louis|Springfield|Columbia|Jefferson City',
    'MT': 'Billings|Missoula|Great Falls|Helena|Bozeman',
    'NE': 'Omaha|Lincoln|Grand Island|North Platte|Scottsbluff',
    'NV': 'Las Vegas|Reno|Carson City|Elko|Ely',
    'NH': 'Manchester|Concord|Nashua|Portsmouth|Berlin',
    'NJ': 'Newark|Trenton|Camden|Atlantic City|Paterson',
    'NM': 'Albuquerque|Santa Fe|Las Cruces|Roswell|Farmington',
    'NY': 'New York|Buffalo|Albany|Rochester|Syracuse|Binghamton',
    'NC': 'Charlotte|Raleigh|Greensboro|Wilmington|Asheville|Fayetteville',
    'ND': 'Fargo|Bismarck|Grand Forks|Minot|Williston',
    'OH': 'Columbus|Cleveland|Cincinnati|Toledo|Dayton|Akron',
    'OK': 'Oklahoma City|Tulsa|Lawton|Enid|Stillwater',
    'OR': 'Portland|Salem|Eugene|Bend|Medford',
    'PA': 'Philadelphia|Pittsburgh|Harrisburg|Erie|Scranton|Allentown',
    'RI': 'Providence|Warwick|Newport',
    'SC': 'Charleston|Columbia|Greenville|Myrtle Beach|Florence',
    'SD': 'Sioux Falls|Rapid City|Pierre|Aberdeen|Watertown',
    'TN': 'Nashville=Nashville-Davidson|Memphis|Knoxville|Chattanooga|Jackson',
    'TX': 'Houston|Dallas|Austin|San Antonio|El Paso|Lubbock',
    'UT': 'Salt Lake City|Provo|Ogden|St. George|Logan',
    'VT': 'Burlington|Montpelier|Rutland|Brattleboro|St. Albans',
    'VA': 'Richmond|Norfolk|Roanoke|Charlottesville|Arlington|Virginia Beach',
    'WA': 'Seattle|Spokane|Tacoma|Olympia|Yakima|Vancouver',
    'WV': 'Charleston|Huntington|Morgantown|Wheeling|Beckley',
    'WI': 'Milwaukee|Madison|Green Bay|Eau Claire|La Crosse',
    'WY': 'Cheyenne|Casper|Laramie|Gillette|Rock Springs',
}
with zipfile.ZipFile(sys.argv[1]) as archive:
    rows = [{key.strip(): value.strip() for key, value in row.items()} for row in csv.DictReader(io.StringIO(archive.read(archive.namelist()[0]).decode('utf-8-sig')), delimiter='\t')]
result = {}
for state, names in WANTED.items():
    result[state] = []
    for item in names.split('|'):
        name, query = item.split('=', 1) if '=' in item else (item, item)
        matches = [row for row in rows if row['USPS'] == state and (row['NAME'] == query or row['NAME'].startswith(query + ' '))]
        exact = [row for row in matches if row['NAME'] in [query + suffix for suffix in [' city', ' town', ' village', ' CDP', ' municipality', ' borough']]]
        if len(exact) == 1:
            matches = exact
        if len(matches) != 1:
            raise ValueError(f'{state} {query}: expected unique Gazetteer place, got {[row["NAME"] for row in matches]}')
        row = matches[0]
        result[state].append([name, float(row['INTPTLONG']), float(row['INTPTLAT'])])
target = Path(__file__).resolve().parents[1] / 'src/ui/house-cities.json'
target.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')))
print(f'{sum(map(len, result.values()))} verified places in {len(result)} states; {target.stat().st_size:,} bytes')
