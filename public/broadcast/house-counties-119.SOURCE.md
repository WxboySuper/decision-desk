# County pieces within House districts

These maps use the U.S. Census Bureau's **2025 cartographic boundaries for the 119th Congress**, at 1:500,000 scale, matching the fixed reference plan used by `house-districts-119.json`.

- Districts: https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_cd119_500k.zip
- Counties: https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_county_500k.zip
- Source page: https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html
- Retrieved November 16, 2026. U.S. Census Bureau geographic data are U.S. government public data.

County and district polygons are intersected **before** display simplification. This avoids false county pieces created by comparing independently simplified outlines. Boundary-only contact is excluded; narrow polygonal intersections remain. A county is marked partial if its original geometry extends outside the district; a `1e-12` square-degree tolerance covers numerical overlay noise only.

The resulting pieces use the same Mercator projection, `.22` display simplification, one-decimal coordinates, and Alaska antimeridian unwrapping as the district reference map. Pieces are served per state so zooming does not load the entire country's geometry or perform polygon intersections in the browser.

Regenerate with `scripts/build-house-counties.py` and the two source shapefiles (requires Python `pyshp` and `shapely`). At-large district `00` maps to the simulator's district `01`. Nonvoting delegates and territories are excluded.

These files contain **geography only**. Votes must come from matching reported district units, never from geographic area allocation, another contest, or hidden final results. Some simulator and legacy-save reporting areas do not correspond to the actual counties in their district. Those units remain separately listed; unmatched geographic pieces remain gray. Contemporary Connecticut planning regions and other changed county equivalents can also differ from older saved reporting units.

`scripts/build-house-county-index.mjs` extracts the names, FIPS codes, and partial-county flags into `src/sim/house-counties-119.json` for the simulation. New games with `houseGeographyVersion: 2` generate one reporting unit per county portion. Expected electorates use the existing public county population/turnout priors, divided equally between a split county's districts and normalized to the simulated district electorate. These weights are simulation assumptions, not official district population or turnout estimates. County equivalents missing from the historical table use neutral statewide priors. Votes are then generated and reported by those actual geographic units; the display does not distribute already-reported district totals. Saved games without the new geography version retain their original units and results.
