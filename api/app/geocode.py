"""Place search for the map: an address, town, or landmark → coordinates.

Typed coordinates ("34.59, -112.42", "34.59 N 112.42 W") are read locally and never sent
anywhere. Everything else goes to OpenStreetMap's Nominatim, within its usage policy
(https://operations.osmfoundation.org/policies/nominatim/): an identifying User-Agent, at most
one request a second, no search-as-you-type (the app searches on Enter), and results cached.
A US street address goes first to address points where a state or county publishes them
(Montana, Arkansas, Colorado, Utah, North Carolina, Vermont, Yavapai County AZ): the house's
own point, often with its parcel number.
One Nominatim can't place (OpenStreetMap is thin on rural house numbers) goes on to the U.S.
Census Bureau's geocoder, which interpolates along TIGER address ranges. A search with no match
in the US ("Dordogne, France") is asked again worldwide.
"""

import asyncio
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

import httpx
from pydantic import BaseModel

from app.adapters.base import USER_AGENT
from app.cache import ResponseCache

NOMINATIM = "https://nominatim.openstreetmap.org/search"
SOURCE = "OpenStreetMap Nominatim"
ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
MIN_INTERVAL_S = 1.0
CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
CENSUS_SOURCE = "U.S. Census Bureau Geocoder (TIGER address ranges)"
STREET_ADDRESS = re.compile(r"^\s*\d+[A-Za-z]?\s+\S")  # "1321 Webber Road, ..."
DIRECTIONS = {"N", "S", "E", "W", "NE", "NW", "SE", "SW", "NORTH", "SOUTH", "EAST", "WEST"}
STREET_TYPES = {
    "RD", "ROAD", "ST", "STREET", "LN", "LANE", "DR", "DRIVE", "AVE", "AVENUE", "WAY", "CT",
    "COURT", "TRL", "TRAIL", "CIR", "CIRCLE", "PL", "PLACE", "HWY", "LOOP", "PKWY", "TER",
}  # fmt: skip

_lock = asyncio.Lock()
_last_call = 0.0


class Place(BaseModel):
    name: str
    label: str  # the full place name, for the list of results
    lat: float
    lon: float
    bbox: list[float] | None = None  # [west, south, east, north]
    kind: str | None = None
    # For a typed street address: does the place have its house number and street name?
    # "approximate" means it's somewhere else (another street, or the town).
    match: Literal["exact", "approximate"] | None = None


class GeocodeResult(BaseModel):
    query: str
    places: list[Place]
    source: str
    attribution: str | None = None


class GeocodeError(Exception):
    pass


NUM = r"[-+]?\d{1,3}(?:\.\d+)?"
COORDS = re.compile(
    rf"^\s*({NUM})\s*°?\s*([NSEWnsew])?\s*[,;\s]\s*({NUM})\s*°?\s*([NSEWnsew])?\s*$",
)


def parse_coordinates(q: str) -> tuple[float, float] | None:
    """'34.59, -112.42', '34.59N 112.42W' or '112.42 W, 34.59 N' → (lat, lon); None if it
    isn't a coordinate pair. A hemisphere letter sets the sign (N/E plus, S/W minus)."""
    m = COORDS.match(q)
    if not m:
        return None
    a, la, b, lb = float(m[1]), (m[2] or "").upper(), float(m[3]), (m[4] or "").upper()
    if la in ("E", "W") or lb in ("N", "S"):
        a, la, b, lb = b, lb, a, la  # written longitude first
    if la in ("E", "W") or lb in ("N", "S"):
        return None  # two latitudes or two longitudes
    lat = {"N": abs(a), "S": -abs(a)}.get(la, a)
    lon = {"E": abs(b), "W": -abs(b)}.get(lb, b)
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return lat, lon


async def _polite_get(client: httpx.AsyncClient, params: dict) -> httpx.Response:
    """One Nominatim request at a time, at least MIN_INTERVAL_S apart."""
    global _last_call
    async with _lock:
        wait = MIN_INTERVAL_S - (time.monotonic() - _last_call)
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            return await client.get(
                NOMINATIM, params=params, headers={"User-Agent": USER_AGENT}, timeout=10
            )
        finally:
            _last_call = time.monotonic()


async def geocode(
    client: httpx.AsyncClient, cache: ResponseCache, q: str, country: str | None = "us"
) -> GeocodeResult:
    q = " ".join(q.split())
    if coords := parse_coordinates(q):
        lat, lon = coords
        label = f"{lat:.5f}, {lon:.5f}"
        return GeocodeResult(
            query=q,
            places=[Place(name=label, label="Coordinates", lat=lat, lon=lon, kind="coordinates")],
            source="Typed coordinates",
        )
    key = f"nominatim|{country or ''}|{q.lower()}"
    if (hit := cache.get(key)) is not None:
        return GeocodeResult.model_validate(hit)
    street = country in (None, "us") and STREET_ADDRESS.match(q)
    if street:
        # The house's own point, where the state or county publishes one, before anything
        # placed along the street (OpenStreetMap's rural house numbers are often interpolated).
        for svc in ADDRESS_POINTS:
            if svc.state.search(q) and (found := await address_point(client, svc, q)):
                cache.set(key, found.model_dump())
                return found
    places = await nominatim(client, q, country)
    result = GeocodeResult(query=q, places=places, source=SOURCE, attribution=ATTRIBUTION)
    if not places and street:
        result = await census_geocode(client, q) or result
    if street:
        result = result.model_copy(update={"places": [mark_match(p, q) for p in result.places]})
    if not result.places and country == "us":
        # Nothing in the US: the place may be abroad.
        result = result.model_copy(update={"places": await nominatim(client, q, None)})
    # A no-match isn't cached: the fallbacks answer None on an outage too, and the next try
    # (or a newer fallback) may place it.
    if result.places:
        cache.set(key, result.model_dump())
    return result


async def nominatim(client: httpx.AsyncClient, q: str, country: str | None) -> list[Place]:
    """Nominatim's places for the query, within one country or (None) anywhere."""
    params = {"q": q, "format": "jsonv2", "limit": 6, "addressdetails": 0}
    if country:
        params["countrycodes"] = country
    try:
        res = await _polite_get(client, params)
    except httpx.HTTPError as err:
        raise GeocodeError(f"Place search unavailable ({err})") from err
    if res.status_code != 200:
        raise GeocodeError(f"Place search answered HTTP {res.status_code}")
    try:
        rows = res.json()
    except ValueError as err:
        raise GeocodeError("Place search sent a response that isn't JSON") from err
    places = []
    for r in rows if isinstance(rows, list) else []:
        try:
            box = r.get("boundingbox")
            bbox = [float(box[2]), float(box[0]), float(box[3]), float(box[1])] if box else None
            places.append(
                Place(
                    name=r.get("name") or r["display_name"].split(",")[0],
                    label=r["display_name"],
                    lat=float(r["lat"]),
                    lon=float(r["lon"]),
                    bbox=bbox,
                    kind=r.get("addresstype") or r.get("type"),
                )
            )
        except (KeyError, TypeError, ValueError, IndexError):
            continue
    return places


async def census_geocode(client: httpx.AsyncClient, q: str) -> GeocodeResult | None:
    """A US street address through the Census geocoder; None when it has no match (or fails:
    the Nominatim answer, empty, stands then)."""
    params = {"address": q, "benchmark": "Public_AR_Current", "format": "json"}
    try:
        res = await client.get(CENSUS, params=params, timeout=20)
        matches = res.json()["result"]["addressMatches"] if res.status_code == 200 else []
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return None
    places = []
    for m in matches[:6]:
        try:
            places.append(
                Place(
                    name=m["matchedAddress"].split(",")[0].title(),
                    label=m["matchedAddress"],
                    lat=float(m["coordinates"]["y"]),
                    lon=float(m["coordinates"]["x"]),
                    kind="address",
                )
            )
        except (KeyError, TypeError, ValueError):
            continue
    if not places:
        return None
    return GeocodeResult(
        query=q,
        places=places,
        source=CENSUS_SOURCE,
        attribution="U.S. Census Bureau (public domain); the point is interpolated along the "
        "street, so it can sit some way from the house",
    )


ABBREV = {"HWY": "HIGHWAY", "RD": "ROAD", "ST": "STREET", "MT": "MOUNT", "FT": "FORT"}


def mark_match(place: Place, q: str) -> Place:
    """Exact when the place's name carries the typed house number and street name (common
    abbreviations either way), approximate otherwise."""
    parts = street_parts(q)
    if not parts:
        return place
    number, name = parts

    def norm(text: str) -> str:
        words = re.findall(r"[A-Z0-9']+", text.upper())
        return " ".join(ABBREV.get(w, w) for w in words)

    label = norm(place.label)
    exact = re.search(rf"\b{number}\b", label) and norm(name) in label
    return place.model_copy(update={"match": "exact" if exact else "approximate"})


def street_parts(q: str) -> tuple[int, str] | None:
    """'13655 N Pheasant Run Rd, Prescott, AZ' -> (13655, 'PHEASANT RUN'): the house number
    and the street's name without its direction or type."""
    first = q.split(",")[0].upper().split()
    if len(first) < 2 or not first[0].isdigit():
        return None
    words = [w.strip(".") for w in first[1:]]
    while words and words[0] in DIRECTIONS:
        words = words[1:]
    while words and (words[-1] in STREET_TYPES or words[-1] in DIRECTIONS):
        words = words[:-1]
    name = " ".join(w for w in words if re.fullmatch(r"[A-Z0-9']+", w))
    return (int(first[0]), name) if name else None


@dataclass(frozen=True)
class AddressPoints:
    """A public address-point layer (ArcGIS REST): one point per house, placed by the county."""

    name: str  # shown as the source
    state: re.Pattern  # which queries it can answer
    url: str
    number: str  # the house-number field
    street: str  # the street-name field (no direction or type)
    town: str  # the postal community field: a point must be in the town the query names
    fields: str  # outFields
    label: Callable[[dict], str]  # attributes -> the full address, with the parcel if known
    text_number: bool = False  # the house number is stored as text


def _attr(a: dict, *keys: str) -> str:
    return " ".join(str(a[k]).strip() for k in keys if a.get(k) not in (None, ""))


def _parcel(a: dict, key: str) -> str:
    return f" (parcel {str(a[key]).strip()})" if str(a.get(key) or "").strip() else ""


ADDRESS_POINTS = [
    AddressPoints(
        name="Yavapai County address points (county GIS)",
        state=re.compile(r"\b(AZ|Arizona)\b", re.I),
        url="https://services1.arcgis.com/BajuNXbtZNiBKFkx/arcgis/rest/services/"
        "Address_Points_for_Yavapai_County/FeatureServer/0/query",
        number="ADD_NUMBER",
        street="LST_NAME",
        town="POST_COMM",
        fields="PARLABEL,L_FULLADDRWUNIT,POST_COMM",
        label=lambda a: (
            f"{_attr(a, 'L_FULLADDRWUNIT')}, {_attr(a, 'POST_COMM')}, AZ"
            + (f" (parcel {a['PARLABEL']})" if a.get("PARLABEL") else "")
        ),
    ),
    AddressPoints(
        name="Montana Structures and Addresses Framework (Montana State Library)",
        state=re.compile(r"\b(MT|Montana)\b", re.I),
        url="https://gisservice.mt.gov/arcgis/rest/services/"
        "msdi_structures_addresses_map_v1/MapServer/0/query",
        number="Add_Number",
        street="St_Name",
        town="Post_Comm",
        fields="Add_Number,St_PreDir,St_Name,St_PosTyp,Post_Comm,County,ParcelID",
        label=lambda a: (
            f"{_attr(a, 'Add_Number', 'St_PreDir', 'St_Name', 'St_PosTyp')}, "
            f"{_attr(a, 'Post_Comm')}, MT"
            + (f" (parcel {a['ParcelID']})" if a.get("ParcelID") else "")
        ),
    ),
    AddressPoints(
        name="Arkansas GIS Office situs address points",
        state=re.compile(r"\b(AR|Arkansas)\b", re.I),
        url="https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Location/"
        "FeatureServer/14/query",
        number="adr_num",
        street="pstr_nam",
        town="adr_city",
        fields="adr_label,adr_city,cnty_name",
        label=lambda a: f"{_attr(a, 'adr_label')}, {_attr(a, 'adr_city')}, AR",
    ),
    AddressPoints(
        name="Colorado Public Address Composite (Governor's Office of IT)",
        state=re.compile(r"\b(CO|Colorado)\b", re.I),
        url="https://gis.colorado.gov/public/rest/services/Address_and_Parcel/"
        "Colorado_Public_Addresses/FeatureServer/0/query",
        number="AddrNum",
        street="StreetName",
        town="PlaceName",
        fields="AddrFull,PlaceName,ParcelID",
        label=lambda a: (
            f"{_attr(a, 'AddrFull')}, {_attr(a, 'PlaceName')}, CO" + _parcel(a, "ParcelID")
        ),
        text_number=True,
    ),
    AddressPoints(
        name="Utah address points (Utah Geospatial Resource Center)",
        state=re.compile(r"\b(UT|Utah)\b", re.I),
        url="https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/"
        "UtahAddressPoints/FeatureServer/0/query",
        number="AddNum",
        street="StreetName",
        town="City",
        fields="FullAdd,City,ParcelID",
        label=lambda a: f"{_attr(a, 'FullAdd')}, {_attr(a, 'City')}, UT" + _parcel(a, "ParcelID"),
        text_number=True,
    ),
    AddressPoints(
        name="AddressNC statewide address points (NC 911 Board / NC OneMap)",
        state=re.compile(r"\b(NC|North Carolina)\b", re.I),
        url="https://services.nconemap.gov/secure/rest/services/AddressNC/NC1Map_Addresses/"
        "FeatureServer/0/query",
        number="add_number",
        street="st_name",
        town="post_comm",
        fields="full_address,post_comm",
        label=lambda a: _attr(a, "full_address"),
        text_number=True,
    ),
    AddressPoints(
        name="Vermont E911 site locations (VCGI)",
        state=re.compile(r"\b(VT|Vermont)\b", re.I),
        url="https://services1.arcgis.com/BkFxaEFNwHqX3tAw/arcgis/rest/services/"
        "FS_VCGI_OPENDATA_Emergency_ESITE_point_SP_v1/FeatureServer/0/query",
        number="HOUSE_NUMBER",
        street="SN",
        town="TOWNNAME",
        fields="PRIMARYADDRESS,TOWNNAME,SPAN",
        label=lambda a: (
            f"{_attr(a, 'PRIMARYADDRESS')}, {_attr(a, 'TOWNNAME')}, VT" + _parcel(a, "SPAN")
        ),
    ),
]


async def address_point(
    client: httpx.AsyncClient, svc: AddressPoints, q: str
) -> GeocodeResult | None:
    """A street address from a published address-point layer; None when it isn't one of its
    points (or the service fails)."""
    parts = street_parts(q)
    if not parts:
        return None
    number, name = parts
    town = " ".join(q.upper().split(",")[1:])  # "..., Three Forks, MT" -> " THREE FORKS  MT"
    quoted = name.replace("'", "''")  # street_parts keeps only letters, digits and apostrophes
    value = f"'{number}'" if svc.text_number else str(number)
    params = {
        "where": f"{svc.number}={value} AND UPPER({svc.street}) LIKE '{quoted}%'",
        "outFields": svc.fields,
        "returnGeometry": "true",
        "outSR": "4326",
        "f": "json",
    }
    try:
        res = await client.get(svc.url, params=params, timeout=20)
        feats = res.json().get("features", []) if res.status_code == 200 else []
    except (httpx.HTTPError, ValueError, AttributeError):
        return None
    places = []
    for f in feats[:6]:
        try:
            a, pt = f.get("attributes") or {}, f["geometry"]
            if town and _attr(a, svc.town).upper() not in town:
                continue  # the same house number and street in another town
            label = svc.label(a)
            places.append(
                Place(
                    name=label.split(",")[0].title(),
                    label=label,
                    lat=float(pt["y"]),
                    lon=float(pt["x"]),
                    kind="address",
                    match="exact",  # the house number and street were the query
                )
            )
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
    if not places:
        return None
    return GeocodeResult(query=q, places=places, source=svc.name, attribution=svc.name)
