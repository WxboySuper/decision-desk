# City labels on district maps

The 255 place points in `src/ui/house-cities.json` come from the U.S. Census Bureau **2024 Gazetteer national places file**, using `INTPTLONG` and `INTPTLAT`. These are verified geographic points for the named place, not the center of its county or district.

- Source: https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/
- Download: https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip
- Retrieved November 9, 2026.
- U.S. government public geographic data.
- A curated set covers all 50 states. A small viewport shows only a few high-priority places; larger maps show up to six. Labels that cannot fit without covering district numbers are omitted.
- Existing county-map coordinates are reused for shared names in Ohio, Texas, Virginia and Kansas.
- Regenerate with `scripts/build-house-cities.py` using the downloaded ZIP. Alias names shorten Census consolidated-city legal names for display, without changing their source coordinate.
