"""A household's hour-by-hour electricity, from NREL's End-Use Load Profiles (CC BY 4.0, no key).

NREL's End-Use Load Profiles for the U.S. Building Stock (ResStock 2021, typical-weather TMY3
release) simulates every county's housing stock in 15-minute steps. The county aggregates on
the Open Energy Data Initiative (OEDI) sum the modelled homes of each type; this reads the
county's single-family detached homes, divides by the homes they represent, and sums to
hours: one average home's electricity, with its heating and cooling (equipment, fans and pumps)
split out so a different heating system can be swapped in. The shape is what's used: the app
scales it to the household's own yearly use.

Timestamps are Eastern Standard Time for every county (the data dictionary); the 8,760 hours
are returned in EST with `tz: -5`, for the caller to turn to the site's local standard time.

The county comes from the Census Bureau's geographies service. A county's file is ~28 MB, so
the hourly result is kept on disk per county (data/loadprofiles/) as well as in the cache.
"""

import csv
import json

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import LoadProfile, Sourced

SOURCE = (
    "NREL End-Use Load Profiles for the U.S. Building Stock, ResStock 2021 TMY3 "
    "(OEDI, CC BY 4.0), county single-family detached homes"
)
CITATION = "Wilson et al. (2021), doi:10.25984/1876417"
BASE = (
    "https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/"
    "end-use-load-profiles-for-us-building-stock/2021/resstock_tmy3_release_1/"
    "timeseries_aggregates/by_county"
)
COUNTIES = "https://geocoding.geo.census.gov/geocoder/geographies/coordinates"
TIMEOUT_S = 240.0  # a first download per county is ~28 MB
HOURS = 8760
VERSION = "v1"

# State FIPS → postal code, for the states the dataset covers (the contiguous US and DC).
STATES = {
    "01": "AL", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE",
    "11": "DC", "12": "FL", "13": "GA", "16": "ID", "17": "IL", "18": "IN", "19": "IA",
    "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI",
    "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
    "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK",
    "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD", "47": "TN", "48": "TX",
    "49": "UT", "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI", "56": "WY",
}  # fmt: skip

HEATING = ("heating", "heating_supplement", "fans_heating", "pumps_heating")
COOLING = ("cooling", "fans_cooling", "pumps_cooling")


def cache_params(_settings: Settings) -> str:
    return VERSION


def col(end_use: str) -> str:
    return f"out.electricity.{end_use}.energy_consumption"


async def county_at(client: httpx.AsyncClient, lat: float, lon: float) -> dict | None:
    """The county under a point (Census geographies), or None outside any county."""
    params = {
        "x": lon,
        "y": lat,
        "benchmark": "Public_AR_Current",
        "vintage": "Current_Current",
        "layers": "Counties",
        "format": "json",
    }
    data = json_of(check(await client.get(COUNTIES, params=params, timeout=30), "Census"), "Census")
    found = ((data.get("result") or {}).get("geographies") or {}).get("Counties") or []
    return found[0] if found else None


def file_url(state: str, gisjoin: str) -> str:
    return f"{BASE}/state={state}/{gisjoin.lower()}-single-family_detached.csv"


async def hourly_from_csv(lines) -> dict:
    """Sum a county file's 15-minute rows into per-home hours: total, heating, cooling (kWh)."""
    total = [0.0] * HOURS
    heat = [0.0] * HOURS
    cool = [0.0] * HOURS
    head: list[str] | None = None
    row_i = 0
    homes = models = None
    async for line in lines:
        if not line.strip():
            continue
        fields = next(csv.reader([line]))
        if head is None:
            head = fields
            try:
                i_units = head.index("units_represented")
                i_models = head.index("models_used")
                i_total = head.index(col("total"))
            except ValueError as err:
                raise AdapterError(f"Load profile file lacks a column: {err}") from err
            i_heat = [head.index(col(c)) for c in HEATING if col(c) in head]
            i_cool = [head.index(col(c)) for c in COOLING if col(c) in head]
            continue
        hour = row_i // 4  # rows are 15-minute steps ending at their timestamp, from Jan 1 00:15
        row_i += 1
        if hour >= HOURS:
            raise AdapterError("Load profile file has more than a year of rows")
        units = float(fields[i_units])
        if units <= 0:
            raise AdapterError("Load profile file says it represents no homes")
        homes, models = units, int(float(fields[i_models]))
        total[hour] += float(fields[i_total]) / units
        heat[hour] += sum(float(fields[i] or 0) for i in i_heat) / units
        cool[hour] += sum(float(fields[i] or 0) for i in i_cool) / units
    if row_i != HOURS * 4:
        raise AdapterError(f"Load profile file has {row_i} rows, expected {HOURS * 4}")
    r = lambda xs: [round(x, 4) for x in xs]  # noqa: E731
    return {"homes": round(homes or 0), "models": models or 0, "total": r(total),
            "heating": r(heat), "cooling": r(cool)}  # fmt: skip


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, settings: Settings) -> Sourced:
    county = await county_at(client, lat, lon)
    if not county:
        return sourced(None, SOURCE, note="No US county at this point")
    state = STATES.get(county.get("STATE", ""))
    if not state:
        return sourced(None, SOURCE, note="The load profiles cover the contiguous US only")
    gisjoin = f"G{county['STATE']}0{county['COUNTY']}0"
    name = f"{county.get('NAME', 'county')}, {state}"
    disk = settings.data_dir / "loadprofiles" / f"{gisjoin}-sfd-{VERSION}.json"
    if disk.exists():
        hourly = json.loads(disk.read_text(encoding="utf-8"))
    else:
        async with client.stream("GET", file_url(state, gisjoin), timeout=TIMEOUT_S) as res:
            if res.status_code == 404:
                return sourced(None, SOURCE, note=f"No single-family profile for {name}")
            check(res, "OEDI")
            hourly = await hourly_from_csv(res.aiter_lines())
        disk.parent.mkdir(parents=True, exist_ok=True)
        disk.write_text(json.dumps(hourly), encoding="utf-8")
    profile = LoadProfile(county=name, gisjoin=gisjoin, tz=-5, **hourly)
    note = (
        f"{name}: the average of {profile.homes:,} single-family detached homes "
        f"({profile.models} simulated), typical weather, hours in EST. {CITATION}."
    )
    return sourced(profile, SOURCE, unit="kWh per home per hour", note=note)
