# RoadRisk — 2024 U.S. Traffic Fatalities

An interactive explorer for the final annual 2024 Fatality Analysis Reporting System (FARS) data from NHTSA.

The explorer includes state and county choropleths, a zoomable map of 36,127 geocoded fatal crashes, roadway and intersection filters, linked demographic/time charts, and record-level crash details.

## Run locally

```bash
npm install
npm run dev
```

## Rebuild the data

The committed dashboard dataset is generated directly from NHTSA's national CSV archive and the Census Bureau's 2024 state population estimates.

```bash
python3 scripts/build_data.py
```

The build script downloads the sources, selects fatal-person records, joins crash and vehicle context, and writes a compact JSON file for the browser. No raw personally identifying fields are included.

## Sources and definitions

- [NHTSA 2024 National FARS CSV](https://static.nhtsa.gov/nhtsa/downloads/FARS/2024/National/FARS2024NationalCSV.zip)
- [NHTSA annual 2024 release](https://www.nhtsa.gov/press-releases/traffic-deaths-2025-early-estimates-2024-annual)
- [Census 2024 state population estimates](https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/state/totals/NST-EST2024-ALLDATA.csv)
- [Census 2024 county population estimates](https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/counties/totals/co-est2024-alldata.csv)

FARS covers crashes on U.S. public trafficways that result in a death within 30 days. “Speeding-related” uses FARS vehicle field `SPEEDREL`. “Driver drinking reported” uses `DR_DRINK`; it is intentionally not labeled as NHTSA's alcohol-impaired measure, which relies on BAC data and statistical imputation.

## Deploy

The GitHub Actions workflow builds the Vite app and deploys `dist/` to GitHub Pages on every push to `main`.
