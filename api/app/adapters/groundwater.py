"""Groundwater near a point: monitored wells and their latest depth to water (USGS; US, no key).

USGS Water Data OGC API (api.waterdata.usgs.gov): `latest-field-measurements` gives each well's
most recent depth to water below land surface (parameter 72019, in feet), and
`monitoring-locations` gives a well's constructed depth where it's recorded. Many readings are
decades old (state agencies measured a lot in the 1970s-80s), so every reading keeps its date,
and the nearest *recent* reading (since RECENT_YEAR) is picked out separately.

Searches a square of ±RADIUS_KM around the point, widening once to ±WIDE_KM when it's empty.
"""

import asyncio
import math

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import Groundwater, Sourced, Well

SOURCE = "USGS Water Data (groundwater field measurements)"
BASE = "https://api.waterdata.usgs.gov/ogcapi/v0/collections"
LEVELS = f"{BASE}/latest-field-measurements/items"
WELLS = f"{BASE}/monitoring-locations/items"
DEPTH_TO_WATER = "72019"
RADIUS_KM = 10
WIDE_KM = 25
NEAREST = 5
RECENT_YEAR = 2015
TIMEOUT_S = 20.0
M_PER_DEG = 111_320


def cache_params(_settings: Settings) -> str:
    return "v1"


def _bbox(lat: float, lon: float, km: float) -> str:
    dlat = km * 1000 / M_PER_DEG
    dlon = km * 1000 / (M_PER_DEG * math.cos(math.radians(lat)))
    return f"{lon - dlon:.4f},{lat - dlat:.4f},{lon + dlon:.4f},{lat + dlat:.4f}"


def _km(lat: float, lon: float, plat: float, plon: float) -> float:
    dx = (plon - lon) * M_PER_DEG * math.cos(math.radians(lat))
    dy = (plat - lat) * M_PER_DEG
    return math.hypot(dx, dy) / 1000


async def _get(client: httpx.AsyncClient, url: str, params: dict) -> list[dict]:
    data = json_of(
        check(await client.get(url, params=params), "USGS Water Data"), "USGS Water Data"
    )
    if not isinstance(data, dict) or "features" not in data:
        raise AdapterError(f"USGS Water Data sent an unexpected answer: {str(data)[:200]}")
    return data["features"]


async def _search(client: httpx.AsyncClient, lat: float, lon: float, km: float):
    box = _bbox(lat, lon, km)
    levels, wells = await asyncio.gather(
        _get(
            client,
            LEVELS,
            {
                "f": "json",
                "bbox": box,
                "parameter_code": DEPTH_TO_WATER,
                "limit": 500,
                "properties": "monitoring_location_id,value,unit_of_measure,time,approval_status",
            },
        ),
        _get(
            client,
            WELLS,
            {
                "f": "json",
                "bbox": box,
                "site_type_code": "GW",
                "limit": 1000,
                "properties": "id,monitoring_location_name,well_constructed_depth",
                "skipGeometry": "true",
            },
        ),
    )
    return levels, wells


def _wells(lat: float, lon: float, levels: list[dict], wells: list[dict], km: float) -> list[Well]:
    depth_of = {
        w["id"]: w.get("properties", {}).get("well_constructed_depth") for w in wells if w.get("id")
    }
    name_of = {w["id"]: w.get("properties", {}).get("monitoring_location_name") for w in wells}
    out = []
    for f in levels:
        p = f.get("properties") or {}
        geo = f.get("geometry") or {}
        try:
            plon, plat = geo["coordinates"][:2]
            value = float(p["value"])
        except (KeyError, TypeError, ValueError):
            continue
        if (p.get("unit_of_measure") or "ft").lower() not in ("ft", "feet"):
            continue  # every 72019 reading seen is in feet; skip anything else rather than guess
        distance = _km(lat, lon, plat, plon)
        if distance > km:
            continue  # the bbox corners reach further than the radius
        site = p.get("monitoring_location_id")
        out.append(
            Well(
                id=site,
                name=name_of.get(site),
                distance_km=round(distance, 2),
                lat=round(float(plat), 6),
                lon=round(float(plon), 6),
                depth_to_water_ft=round(value, 1),
                measured=(p.get("time") or "")[:10] or None,
                well_depth_ft=depth_of.get(site),
                approved=p.get("approval_status") == "Approved",
            )
        )
    out.sort(key=lambda w: w.distance_km)
    return out


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    km = RADIUS_KM
    levels, wells = await _search(client, lat, lon, km)
    found = _wells(lat, lon, levels, wells, km)
    if not found:
        km = WIDE_KM
        levels, wells = await _search(client, lat, lon, km)
        found = _wells(lat, lon, levels, wells, km)
    if not found:
        return sourced(
            None,
            SOURCE,
            note=f"No monitored wells with water levels within {WIDE_KM} km (or outside the US)",
        )
    recent = next((w for w in found if w.measured and int(w.measured[:4]) >= RECENT_YEAR), None)
    value = Groundwater(
        radius_km=km,
        wells_with_levels=len(found),
        nearest=found[:NEAREST],
        nearest_recent=recent,
    )
    oldest = min((w.measured for w in found[:NEAREST] if w.measured), default=None)
    note = (
        f"The nearest readings go back to {oldest[:4]}; water tables move, so treat old "
        "readings as a hint, not a forecast."
        if oldest and int(oldest[:4]) < RECENT_YEAR
        else None
    )
    return sourced(value.model_dump(), SOURCE, unit="ft", note=note)
