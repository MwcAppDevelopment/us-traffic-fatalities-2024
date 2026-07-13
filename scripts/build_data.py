#!/usr/bin/env python3
"""Build the compact dashboard dataset from NHTSA's 2024 FARS release."""

from __future__ import annotations

import csv
import io
import json
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src" / "data" / "fars2024.json"
FARS_URL = "https://static.nhtsa.gov/nhtsa/downloads/FARS/2024/National/FARS2024NationalCSV.zip"
CENSUS_URL = "https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/state/totals/NST-EST2024-ALLDATA.csv"
COUNTY_CENSUS_URL = "https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/counties/totals/co-est2024-alldata.csv"


STATE_ABBR = {
    1: "AL", 2: "AK", 4: "AZ", 5: "AR", 6: "CA", 8: "CO", 9: "CT", 10: "DE",
    11: "DC", 12: "FL", 13: "GA", 15: "HI", 16: "ID", 17: "IL", 18: "IN",
    19: "IA", 20: "KS", 21: "KY", 22: "LA", 23: "ME", 24: "MD", 25: "MA",
    26: "MI", 27: "MN", 28: "MS", 29: "MO", 30: "MT", 31: "NE", 32: "NV",
    33: "NH", 34: "NJ", 35: "NM", 36: "NY", 37: "NC", 38: "ND", 39: "OH",
    40: "OK", 41: "OR", 42: "PA", 44: "RI", 45: "SC", 46: "SD", 47: "TN",
    48: "TX", 49: "UT", 50: "VT", 51: "VA", 53: "WA", 54: "WV", 55: "WI",
    56: "WY",
}


def download(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "FARS Explorer data build"})
    with urllib.request.urlopen(request) as response:
        return response.read()


def rows_from_zip(archive: zipfile.ZipFile, filename: str):
    member = next(name for name in archive.namelist() if name.lower().endswith(filename.lower()))
    with archive.open(member) as raw:
        text = io.TextIOWrapper(raw, encoding="latin1", newline="")
        yield from csv.DictReader(text)


def road_user(row: dict[str, str]) -> str:
    person_type = int(row["PER_TYP"])
    body_type = int(row["BODY_TYP"] or 0)
    if person_type == 5:
        return "Pedestrian"
    if person_type == 6:
        return "Cyclist"
    if 80 <= body_type <= 89:
        return "Motorcyclist"
    if person_type in (1, 2, 3, 4, 8, 9):
        return "Vehicle occupant"
    return "Other / unknown"


def age_group(value: str) -> str:
    age = int(value)
    if age > 120:
        return "Unknown"
    if age < 16:
        return "0–15"
    if age < 25:
        return "16–24"
    if age < 35:
        return "25–34"
    if age < 45:
        return "35–44"
    if age < 55:
        return "45–54"
    if age < 65:
        return "55–64"
    if age < 75:
        return "65–74"
    return "75+"


def light_group(name: str) -> str:
    if name == "Daylight":
        return "Daylight"
    if name.startswith("Dark"):
        return "Dark"
    if "Dawn" in name or "Dusk" in name:
        return "Dawn / dusk"
    return "Unknown"


def weather_group(name: str) -> str:
    if name == "Clear":
        return "Clear"
    if any(term in name for term in ("Rain", "Snow", "Sleet", "Freezing", "Hail")):
        return "Precipitation"
    if any(term in name for term in ("Fog", "Smoke", "Smog")):
        return "Low visibility"
    if name in ("Cloudy", "Severe Crosswinds", "Blowing Sand, Soil, Dirt", "Blowing Snow"):
        return "Other conditions"
    return "Unknown"


def main() -> None:
    fars_bytes = download(FARS_URL)
    archive = zipfile.ZipFile(io.BytesIO(fars_bytes))

    crashes: dict[str, dict[str, object]] = {}
    state_names: dict[int, str] = {}
    for row in rows_from_zip(archive, "accident.csv"):
        state = int(row["STATE"])
        if state not in STATE_ABBR:
            continue
        case = row["ST_CASE"]
        state_names[state] = row["STATENAME"].title()
        crashes[case] = {
            "state": state,
            "county_fips": state * 1000 + int(row["COUNTY"]),
            "county": row["COUNTYNAME"].rsplit(" (", 1)[0].title(),
            "city": row["CITYNAME"].title(),
            "month": int(row["MONTH"]),
            "day": int(row["DAY"]),
            "weekday": int(row["DAY_WEEK"]),
            "hour": int(row["HOUR"]) if int(row["HOUR"]) < 24 else -1,
            "minute": int(row["MINUTE"]) if int(row["MINUTE"]) < 60 else -1,
            "road": "Rural" if row["RUR_URBNAME"] == "Rural" else "Urban" if row["RUR_URBNAME"] == "Urban" else "Unknown",
            "light": light_group(row["LGT_CONDNAME"]),
            "weather": weather_group(row["WEATHERNAME"]),
            "latitude": float(row["LATITUDE"]),
            "longitude": float(row["LONGITUD"]),
            "road_name": row["TWAY_ID"].strip().title(),
            "route": row["ROUTENAME"].title(),
            "functional": row["FUNC_SYSNAME"].title(),
            "intersection": row["TYP_INTNAME"].title(),
            "road_relation": row["REL_ROADNAME"].title(),
            "work_zone": row["WRK_ZONENAME"].title(),
            "fatalities": int(row["FATALS"]),
            "vehicles": int(row["VE_TOTAL"]),
            "speeding": False,
            "drinking": False,
        }

    for row in rows_from_zip(archive, "vehicle.csv"):
        crash = crashes.get(row["ST_CASE"])
        if not crash:
            continue
        speed_code = int(row["SPEEDREL"])
        if speed_code not in (0, 8, 9, 98, 99):
            crash["speeding"] = True
        if row["DR_DRINKNAME"] == "Yes":
            crash["drinking"] = True

    records: list[list[object]] = []
    for row in rows_from_zip(archive, "person.csv"):
        if row["INJ_SEVNAME"] != "Fatal Injury (K)":
            continue
        crash = crashes.get(row["ST_CASE"])
        if not crash:
            continue
        sex = row["SEXNAME"].title() if row["SEXNAME"] in ("Male", "Female") else "Unknown"
        records.append([
            row["ST_CASE"], crash["state"], crash["month"], crash["weekday"], crash["hour"],
            crash["road"], crash["light"], crash["weather"], age_group(row["AGE"]), sex,
            road_user(row), 1 if crash["speeding"] else 0, 1 if crash["drinking"] else 0,
        ])

    population_bytes = download(CENSUS_URL)
    population_text = population_bytes.decode("latin1")
    populations: dict[int, int] = {}
    for row in csv.DictReader(io.StringIO(population_text)):
        state = int(row["STATE"])
        if state in STATE_ABBR:
            populations[state] = int(row["POPESTIMATE2024"])

    county_population_bytes = download(COUNTY_CENSUS_URL)
    county_population_text = county_population_bytes.decode("latin1")
    counties: list[dict[str, object]] = []
    for row in csv.DictReader(io.StringIO(county_population_text)):
        if row["SUMLEV"] != "050":
            continue
        state = int(row["STATE"])
        if state not in STATE_ABBR:
            continue
        county = int(row["COUNTY"])
        counties.append({
            "id": state * 1000 + county,
            "state": state,
            "name": row["CTYNAME"],
            "population": int(row["POPESTIMATE2024"]),
        })

    states = [
        {"id": state, "abbr": STATE_ABBR[state], "name": state_names[state], "population": populations[state]}
        for state in sorted(STATE_ABBR)
    ]
    crash_fields = [
        "case", "state", "county", "countyName", "city", "month", "day", "weekday", "hour", "minute",
        "road", "light", "weather", "lat", "lon", "roadName", "route", "functional", "intersection",
        "roadRelation", "workZone", "fatalities", "vehicles", "speeding", "drinking",
    ]
    crash_records = []
    for case, crash in crashes.items():
        latitude, longitude = crash["latitude"], crash["longitude"]
        has_coordinates = -90 <= latitude <= 90 and -180 <= longitude <= 180
        crash_records.append([
            case, crash["state"], crash["county_fips"], crash["county"], crash["city"], crash["month"],
            crash["day"], crash["weekday"], crash["hour"], crash["minute"], crash["road"], crash["light"],
            crash["weather"], round(latitude, 5) if has_coordinates else None,
            round(longitude, 5) if has_coordinates else None, crash["road_name"], crash["route"],
            crash["functional"], crash["intersection"], crash["road_relation"], crash["work_zone"],
            crash["fatalities"], crash["vehicles"], 1 if crash["speeding"] else 0,
            1 if crash["drinking"] else 0,
        ])
    payload = {
        "meta": {
            "year": 2024,
            "released": "2026-04",
            "fatalities": len(records),
            "crashes": len(crashes),
            "farsUrl": FARS_URL,
            "censusUrl": CENSUS_URL,
            "countyCensusUrl": COUNTY_CENSUS_URL,
            "fields": ["case", "state", "month", "weekday", "hour", "road", "light", "weather", "age", "sex", "user", "speeding", "drinking"],
            "crashFields": crash_fields,
        },
        "states": states,
        "counties": counties,
        "records": records,
        "crashes": crash_records,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUTPUT} with {len(records):,} fatalities in {len(crashes):,} crashes")


if __name__ == "__main__":
    main()
