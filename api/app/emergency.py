"""How far help is: the nearest hospitals with an emergency department and the nearest fire
stations, by road, from OpenStreetMap (ODbL) through Overpass, with drive times from the OSRM
routing engine's public server (OSM road data, free-flow speeds, no traffic).

A buyer of rural land asks two questions this answers: how long to an ER, and whether the place
is within reach of a fire station (insurers' ISO Public Protection Classification generally
treats a home more than 5 road miles from a responding fire station as unprotected, Class 10,
which raises premiums or limits who will write a policy). Hospitals are taken as having an ER
only when OSM tags `emergency=yes`; untagged hospitals are listed as not confirmed, and ones
tagged `emergency=no` are left out. Missing tags or roads show as unknown, never a guess.
"""

import hashlib
import json
import math
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check, json_of
from app.models import Model

SOURCE = "OpenStreetMap (ODbL) via Overpass; drive times from OSRM (project-osrm.org)"
OSRM_URL = "https://router.project-osrm.org"
HOSPITAL_M = 120_000
FIRE_M = 40_000
CANDIDATES = 4  # per kind, nearest by straight line, sent to the router
CACHE_DAYS = 30
TIMEOUT_S = 40.0
ISO_MILES = 5.0
MILE_M = 1609.344
NOT_A_STATION = ("training", "museum", "academy", "headquarters", "administration", "office")
NOT_AN_ER = ("psychiatr", "rehabilitat", "behavioral", "veterans home", "hospice", "nursing")


class Place(Model):
    kind: str  # hospital or fire_station
    name: str | None
    lat: float
    lon: float
    er: bool | None = None  # hospitals: True (emergency=yes), None (not tagged)
    straight_km: float
    drive_km: float | None = None
    drive_min: float | None = None
    osm: str  # "way/123"


class Emergency(Model):
    hospitals: list[Place] = []
    fire_stations: list[Place] = []
    er: Place | None = None  # the nearest by drive time with emergency=yes
    fire: Place | None = None  # the nearest station by drive time
    iso_unprotected: bool | None = None  # nearest station more than 5 road miles away
    routed: bool = False  # drive times came back from OSRM
    source: str = SOURCE
    retrieved_at: str
    note: str | None = None


def _bbox(lat: float, lon: float, half_m: float) -> str:
    dlat = half_m / 111_320
    dlon = half_m / (111_320 * max(math.cos(math.radians(lat)), 0.01))
    return f"{lat - dlat:.4f},{lon - dlon:.4f},{lat + dlat:.4f},{lon + dlon:.4f}"


def query(lat: float, lon: float) -> str:
    """Boxes, not `around`: far cheaper for Overpass over a 120 km search."""
    return (
        f"[out:json][timeout:{int(TIMEOUT_S)}];("
        f'nwr["amenity"="hospital"]({_bbox(lat, lon, HOSPITAL_M)});'
        f'nwr["amenity"="fire_station"]({_bbox(lat, lon, FIRE_M)});'
        ");out center tags;"
    )


def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0088 * 2 * math.asin(math.sqrt(a))


def places(elements: list[dict], lat: float, lon: float) -> list[Place]:
    """Hospitals and stations from Overpass elements, nearest first, one per name."""
    out: list[Place] = []
    seen: set[tuple[str, str]] = set()
    for el in elements:
        tags = el.get("tags") or {}
        kind = tags.get("amenity")
        c = el.get("center") or el
        if kind not in ("hospital", "fire_station") or "lat" not in c:
            continue
        name = (tags.get("name") or "").strip() or None
        low = (name or "").lower()
        if kind == "fire_station" and any(w in low for w in NOT_A_STATION):
            continue
        er: bool | None = None
        if kind == "hospital":
            tag = (tags.get("emergency") or "").lower()
            if tag == "no" or any(w in low for w in NOT_AN_ER):
                continue
            speciality = (tags.get("healthcare:speciality") or "").lower()
            if tag != "yes" and any(w in speciality for w in NOT_AN_ER):
                continue
            er = True if tag == "yes" else None
        if name and (kind, low) in seen:
            continue
        if name:
            seen.add((kind, low))
        out.append(
            Place(
                kind=kind,
                name=name,
                lat=c["lat"],
                lon=c["lon"],
                er=er,
                straight_km=round(km_between(lat, lon, c["lat"], c["lon"]), 2),
                osm=f"{el.get('type')}/{el.get('id')}",
            )
        )
    out.sort(key=lambda p: p.straight_km)
    return out


def pick(found: list[Place]) -> tuple[list[Place], list[Place]]:
    """The nearest few of each kind to route: confirmed ERs first, then untagged hospitals."""
    hospitals = [p for p in found if p.kind == "hospital"]
    er = [p for p in hospitals if p.er][:CANDIDATES]
    other = [p for p in hospitals if not p.er][: max(1, CANDIDATES - len(er))]
    fire = [p for p in found if p.kind == "fire_station"][:CANDIDATES]
    return sorted(er + other, key=lambda p: p.straight_km), fire


def apply_table(origin_and: list[Place], data: dict) -> bool:
    """Write OSRM table durations and distances (row 0: from the site) onto the places."""
    if data.get("code") != "Ok":
        return False
    durations = (data.get("durations") or [[]])[0]
    distances = (data.get("distances") or [[]])[0]
    for i, p in enumerate(origin_and, start=1):
        d = durations[i] if i < len(durations) else None
        m = distances[i] if i < len(distances) else None
        p.drive_min = round(d / 60, 1) if d is not None else None
        p.drive_km = round(m / 1000, 2) if m is not None else None
    return True


def summarize(hospitals: list[Place], fire: list[Place], routed: bool, now: str) -> Emergency:
    def best(ps: list[Place]) -> Place | None:
        timed = [p for p in ps if p.drive_min is not None]
        return min(timed, key=lambda p: p.drive_min or 0) if timed else None

    er = best([p for p in hospitals if p.er])
    station = best(fire)
    iso = None
    if station and station.drive_km is not None:
        iso = station.drive_km * 1000 / MILE_M > ISO_MILES
    elif routed and not fire:
        iso = True  # routed, and no station within the search radius at all
    notes = []
    if not hospitals:
        notes.append(f"No hospital mapped in OpenStreetMap within {HOSPITAL_M // 1000} km.")
    elif not any(p.er for p in hospitals):
        notes.append(
            "No hospital nearby is tagged as having an emergency department in OpenStreetMap; "
            "call the nearest to ask whether it has a 24-hour ER."
        )
    if not fire:
        notes.append(f"No fire station mapped in OpenStreetMap within {FIRE_M // 1000} km.")
    if not routed:
        notes.append("The router didn't answer, so drive times are unknown; reload to retry.")
    notes.append(
        "Drive times are OSRM's free-flow estimates over OSM roads (no traffic, weather or "
        "private-gate delays); an ambulance's response time starts at its station, not the "
        "hospital. ISO rates fire protection from the responding station's road miles: ask the "
        "county which district covers the parcel."
    )
    return Emergency(
        hospitals=hospitals,
        fire_stations=fire,
        er=er,
        fire=station,
        iso_unprotected=iso,
        routed=routed,
        retrieved_at=now,
        note=" ".join(notes),
    )


async def emergency_at(
    client: httpx.AsyncClient,
    data_dir: Path,
    overpass_url: str,
    lat: float,
    lon: float,
    osrm_url: str = OSRM_URL,
) -> Emergency:
    key = hashlib.sha1(f"v1|{lat:.4f}|{lon:.4f}".encode()).hexdigest()[:16]
    path = data_dir / "emergency" / f"{key}.json"
    if path.exists() and (time.time() - path.stat().st_mtime) / 86400 < CACHE_DAYS:
        return Emergency.model_validate_json(path.read_text(encoding="utf-8"))
    now = datetime.now(UTC).isoformat(timespec="seconds")
    try:
        res = await client.post(
            overpass_url,
            data={"data": query(lat, lon)},
            headers={"User-Agent": USER_AGENT},
            timeout=TIMEOUT_S,
        )
        found = places(json_of(check(res, "Overpass"), "Overpass").get("elements", []), lat, lon)
    except (AdapterError, httpx.HTTPError) as err:
        why = (str(err).strip().splitlines() or [""])[0][:160] or type(err).__name__
        return Emergency(
            retrieved_at=now, note=f"OpenStreetMap (Overpass) didn't answer ({why}); reload."
        )
    hospitals, fire = pick(found)
    targets = hospitals + fire
    routed = not targets  # nothing to route to: nothing for the router to miss
    if targets:
        coords = f"{lon:.6f},{lat:.6f};" + ";".join(f"{p.lon:.6f},{p.lat:.6f}" for p in targets)
        try:
            res = await client.get(
                f"{osrm_url.rstrip('/')}/table/v1/driving/{coords}",
                params={"sources": "0", "annotations": "duration,distance"},
                headers={"User-Agent": USER_AGENT},
                timeout=TIMEOUT_S,
            )
            routed = apply_table(targets, json_of(check(res, "OSRM"), "OSRM"))
        except (AdapterError, httpx.HTTPError):
            routed = False
    out = summarize(hospitals, fire, routed, now)
    if routed:  # a result without drive times isn't kept, so a reload retries the router
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(out.model_dump()), encoding="utf-8")
    return out
