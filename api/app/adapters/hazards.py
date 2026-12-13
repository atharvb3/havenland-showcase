"""Natural hazards at a point: flood zone (FEMA) and wildfire (USDA Forest Service); US, no key.

Flood: FEMA National Flood Hazard Layer (NFHL), the effective flood maps, layer 28 (flood hazard
zones). Zone codes: A* and V* are the Special Flood Hazard Area (1%-annual-chance, "100-year"
floodplain, where federally backed mortgages need flood insurance); X with a 0.2% subtype is the
500-year floodplain; X "minimal" is outside both; D is unstudied.

Wildfire: Wildfire Risk to Communities (2024 data; Scott et al., USFS RDS-2020-0016-2,
CC BY 4.0), served as 30 m rasters on imagery.geoplatform.gov. The service stores them as
16-bit integers; the scales below come from the published ranges in the dataset's metadata:
- burn probability: published 0-0.14 a year; the service's maximum is 1352 → value / 10,000;
- flame length over 4 ft if a fire occurs: published 0-1; the service's maximum is 1000
  → value / 1,000;
- wildfire hazard potential: an index, already an integer (published US range 0-99,853).
"""

import asyncio
import json

import httpx

from app.adapters.base import AdapterError, Uncacheable, check, json_of, sourced
from app.config import Settings
from app.models import Hazards, Sourced

SOURCE_FLOOD = "FEMA National Flood Hazard Layer"
SOURCE_FIRE = "USDA Forest Service, Wildfire Risk to Communities (2024)"
SOURCE = f"{SOURCE_FLOOD} · {SOURCE_FIRE}"
NFHL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query"
WRC = "https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/{name}/ImageServer/identify"
WHP = "USFS_EDW_RMRS_WRC_WildfireHazardPotential"
BP = "USFS_EDW_RMRS_WRC_BurnProbability"
FLEP4 = "USFS_EDW_RMRS_WRC_FlameLengthExceedProb4ft"
TIMEOUT_S = 12.0
FLOOD_TRIES = 2
FLOOD_TIMEOUT_S = 10.0
NO_VALUE = -9999.0


def cache_params(_settings: Settings) -> str:
    return "v1"


async def _flood(client: httpx.AsyncClient, lat: float, lon: float) -> dict:
    params = {
        "geometry": f"{lon},{lat}",
        "geometryType": "esriGeometryPoint",
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "FLD_ZONE,ZONE_SUBTY,SFHA_TF,STATIC_BFE,DEPTH,LEN_UNIT,V_DATUM",
        "returnGeometry": "false",
        "f": "json",
    }
    # FEMA's server is often slow for a moment: one more try before calling it unknown.
    for attempt in range(FLOOD_TRIES):
        try:
            res = await client.get(NFHL, params=params, timeout=FLOOD_TIMEOUT_S)
            break
        except httpx.TimeoutException:
            if attempt == FLOOD_TRIES - 1:
                raise
    data = json_of(check(res, "FEMA NFHL"), "FEMA NFHL")
    if "error" in data:
        raise AdapterError(f"FEMA NFHL error: {data['error'].get('message', data['error'])}")
    features = data.get("features") or []
    if not features:
        return {}
    a = features[0]["attributes"]
    bfe = a.get("STATIC_BFE")
    unit = (a.get("LEN_UNIT") or "").lower()
    out = {
        "flood_zone": a.get("FLD_ZONE"),
        "flood_zone_subtype": (a.get("ZONE_SUBTY") or "").capitalize() or None,
        "in_sfha": a.get("SFHA_TF") == "T",
    }
    if bfe not in (None, NO_VALUE):
        out["base_flood_elevation"] = bfe
        out["base_flood_elevation_unit"] = "ft" if unit.startswith("f") else unit or None
        out["base_flood_datum"] = a.get("V_DATUM")
    return out


async def _raster(client: httpx.AsyncClient, name: str, lat: float, lon: float) -> float | None:
    geometry = {"x": lon, "y": lat, "spatialReference": {"wkid": 4326}}
    params = {
        "geometry": json.dumps(geometry),
        "geometryType": "esriGeometryPoint",
        "returnGeometry": "false",
        "returnCatalogItems": "false",
        "f": "json",
    }
    url = WRC.format(name=name)
    data = json_of(check(await client.get(url, params=params), "USFS wildfire"), "USFS wildfire")
    if "error" in data:
        raise AdapterError(f"USFS wildfire error: {data['error'].get('message', data['error'])}")
    value = data.get("value")
    try:
        return float(value)
    except (TypeError, ValueError):
        return None  # "NoData": outside the US, or open water


async def _fire(client: httpx.AsyncClient, lat: float, lon: float) -> dict:
    whp, bp, flep4 = await asyncio.gather(
        _raster(client, WHP, lat, lon),
        _raster(client, BP, lat, lon),
        _raster(client, FLEP4, lat, lon),
    )
    out: dict = {}
    if whp is not None:
        out["wildfire_hazard_index"] = int(whp)
    if bp is not None:
        out["burn_probability"] = round(bp / 10_000, 5)
    if flep4 is not None:
        out["flame_over_4ft_probability"] = round(flep4 / 1_000, 3)
    return out


def _why(err: BaseException) -> str:
    """httpx timeouts stringify to "", which left notes reading "unavailable ()"."""
    return str(err) or type(err).__name__


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings
) -> Sourced | Uncacheable:
    flood, fire = await asyncio.gather(
        _flood(client, lat, lon), _fire(client, lat, lon), return_exceptions=True
    )
    if isinstance(flood, BaseException) and isinstance(fire, BaseException):
        raise AdapterError(f"Flood and wildfire sources both failed: {_why(flood)}; {_why(fire)}")
    notes = []
    values: dict = {}
    partial = False
    for name, part in (("Flood maps", flood), ("Wildfire data", fire)):
        if isinstance(part, BaseException):
            notes.append(f"{name} unavailable ({_why(part)}); reload to retry")
            partial = True
        else:
            values.update(part)
    if not isinstance(flood, BaseException) and not flood:
        notes.append("No FEMA flood map here (unmapped area or outside the US)")
        # FEMA's layer sometimes answers an empty set for a mapped point (seen in Tennessee:
        # empty, then zone X ten minutes later), so an empty answer isn't kept.
        partial = True
    if not isinstance(fire, BaseException) and not fire:
        notes.append("No wildfire data here (outside the US, or open water)")
    if not values:
        return sourced(None, SOURCE, note="; ".join(notes))
    result = sourced(Hazards(**values).model_dump(), SOURCE, note="; ".join(notes) or None)
    return Uncacheable(result) if partial else result
