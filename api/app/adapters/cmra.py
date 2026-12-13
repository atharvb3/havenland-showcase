"""Climate ahead: downscaled CMIP6 projections by decade (NOAA/NCA5 via CMRA; CC BY 4.0, no key).

The U.S. Climate Mapping for Resilience and Adaptation portal (resilience.climate.gov) publishes
the Fifth National Climate Assessment's LOCA2 ensemble (CMIP6 models, statistically downscaled
to ~6 km, then averaged over areas) as ArcGIS feature services, one per variable group and
scenario, with one row per decade 1950-2100 for every county and HUC-8 watershed in the
contiguous US.

Watersheds are used first: they follow the terrain, so their averages sit closer to a site's
own climate than a county's (Yavapai County, AZ, spans desert to pine forest). The county is
the fallback. Two scenarios: SSP2-4.5 (lower emissions) and SSP5-8.5 (very high emissions).
The 2010s are the models' own simulation of that decade, which is the fair baseline for their
future decades (not observations: compare changes, not exact counts).
"""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import ClimateDecade, FutureClimate, Sourced

SOURCE = "NOAA / NCA5 LOCA2 climate projections via CMRA (resilience.climate.gov)"
BASE = "https://services3.arcgis.com/0Fs3HcaFfvzXvm7w/arcgis/rest/services"
WATERSHED, COUNTY = 2, 0  # layer ids in every service
SCENARIOS = {"ssp245": "SSP245", "ssp585": "SSP585"}
DECADES = (2010, 2050, 2080)
# Service suffix -> {field in the service: field in ClimateDecade}
GROUPS = {
    "Temperature_Variables": {"TMAX": "tmax_f", "TMIN": "tmin_f"},
    "Hot_Days": {"TMAXDAYSGE95F": "days_ge95f", "TMAXDAYSGE100F": "days_ge100f"},
    "Cold_Days": {"TMINDAYSLE32F": "frost_nights"},
    "Precipitation_Totals": {
        "PRANNUAL": "precip_in",
        "PRMAX1DAY": "wettest_day_in",
        "CONSECDD": "longest_dry_days",
    },
}
TIMEOUT_S = 30.0


def cache_params(_settings: Settings) -> str:
    return "v1"


def service_url(group: str, ssp: str, layer: int) -> str:
    return f"{BASE}/LOCA2_Ensemble_{ssp}_{group}_1950_2100/FeatureServer/{layer}/query"


EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def _year(ms: float | None) -> int | None:
    # Epoch + timedelta, not fromtimestamp: on Windows that raises OSError before 1970, and the
    # services' baseline decades start in 1950.
    return (EPOCH + timedelta(milliseconds=ms)).year if ms is not None else None


async def _rows(client, group: str, ssp: str, layer: int, lat: float, lon: float) -> list[dict]:
    params = {
        "geometry": f"{lon},{lat}",
        "geometryType": "esriGeometryPoint",
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": ",".join(["GEOID", "NAME", "Begin_Date", *GROUPS[group]]),
        "returnGeometry": "false",
        "f": "json",
    }
    data = json_of(
        check(await client.get(service_url(group, ssp, layer), params=params), "CMRA"), "CMRA"
    )
    if not isinstance(data, dict) or "error" in data or "features" not in data:
        raise AdapterError(f"CMRA sent an unexpected answer: {str(data)[:200]}")
    return [f["attributes"] for f in data["features"]]


async def _area(client, layer: int, lat: float, lon: float):
    """Every group x scenario for one area layer: {(group, ssp): rows}, or None if no area."""
    keys = [(g, s) for g in GROUPS for s in SCENARIOS.values()]
    results = await asyncio.gather(*(_rows(client, g, s, layer, lat, lon) for g, s in keys))
    if not any(results):
        return None
    return dict(zip(keys, results, strict=True))


def _decades(by_key: dict, ssp: str, geoid) -> list[ClimateDecade]:
    out = []
    for decade in DECADES:
        values: dict = {}
        for group, fields in GROUPS.items():
            row = next(
                (
                    r
                    for r in by_key[(group, ssp)]
                    if _year(r.get("Begin_Date")) == decade and r.get("GEOID") == geoid
                ),
                None,
            )
            for src, dst in fields.items():
                v = row.get(src) if row else None
                values[dst] = round(v, 1) if isinstance(v, int | float) else None
        out.append(ClimateDecade(decade=decade, **values))
    return out


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    kind, by_key = "watershed", await _area(client, WATERSHED, lat, lon)
    if by_key is None:
        kind, by_key = "county", await _area(client, COUNTY, lat, lon)
    if by_key is None:
        return sourced(
            None, SOURCE, note="No LOCA2 projections here (they cover the contiguous US)"
        )
    # A point on a boundary can fall in two areas: take one (the lowest id, so every
    # service agrees) and read every value from that one.
    first = min(
        (r for rows in by_key.values() for r in rows), key=lambda r: str(r.get("GEOID") or "")
    )
    geoid = first.get("GEOID")
    name = first.get("NAME") or "unknown area"
    future = FutureClimate(
        area=f"{name} watershed" if kind == "watershed" else name,
        area_kind=kind,
        area_id=str(first.get("GEOID") or ""),
        ssp245=_decades(by_key, "SSP245", geoid),
        ssp585=_decades(by_key, "SSP585", geoid),
    )
    note = (
        f"Average over the {future.area} ({'HUC-8' if kind == 'watershed' else 'county'}), "
        "from the LOCA2 ensemble of downscaled CMIP6 models used by the Fifth National Climate "
        "Assessment. Each value is a decade's yearly average. The 2010s are the models' own "
        "simulation, the baseline for their future decades; a site higher or lower than the "
        "area's average sees different counts, so read the changes more than the numbers. "
        "SSP2-4.5 is a lower-emissions path, SSP5-8.5 a very high one. CC BY 4.0, NOAA / Esri."
    )
    return sourced(future, SOURCE, note=note)
