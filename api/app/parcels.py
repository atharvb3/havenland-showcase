"""Real parcels from free public GIS services: the boundary at a point.

In the US each service is a county's or state's ArcGIS REST layer queried at the point (no
key); elsewhere it's the national or state cadastre's own open API (``Service.query``). Havenland
keeps only what a buyer needs to check a listing: the outline, the parcel number, the county
(or municipality), the assessor's or register's area, the legal description and the zoning code
where the service carries one. Owner names and mailing addresses are in some of these records
too; they're dropped here and never stored.

Coverage is where a county, state or country publishes its parcels openly; elsewhere the answer
says so and the parcel can still be drawn or imported. A mapped outline isn't a survey.
"""

import asyncio
import hashlib
import html
import json
import math
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

import httpx
from pydantic import BaseModel

from app.adapters.base import AdapterError, check, json_of, now_iso
from app.parcel import MAX_POINTS, area_m2, clean_ring, contains

Ring = list[tuple[float, float]]


class ParcelRecord(BaseModel):
    ring: Ring  # [lon, lat], the largest polygon's outer ring
    parcel_id: str | None
    county: str | None  # outside the US, the municipality or district
    state: str  # the state or province code; "" where the country's record has none
    country: str = "US"  # ISO 3166-1 alpha-2
    acres_assessor: float | None  # the assessor's (or deed) acreage, not measured here
    acres_mapped: float  # the outline's area, measured
    legal: str | None  # legal description or subdivision
    zoning: str | None  # the zoning code, where the service carries it
    source: str
    retrieved_at: str
    land_use: str | None = None  # the assessor's land-use class, where it's in words
    record_url: str | None = None  # the county's own page for the parcel, where given
    note: str | None = None


# (client, service, lat, lon, within metres) -> GeoJSON features in lon/lat. Within 0: the
# parcel under the point; otherwise those within that distance ([] where it can't search).
Query = Callable[[httpx.AsyncClient, "Service", float, float, float], Awaitable[list[dict]]]
Box = tuple[float, float, float, float]  # west, south, east, north


@dataclass(frozen=True)
class Service:
    name: str  # shown as the source
    covers: str  # where, in a few words ("Montana", "Yavapai County, AZ", "France")
    state: str  # the state or province code, "" for a whole country
    url: str  # the layer's /query endpoint (or the API's own endpoint, with query)
    bbox: Box  # where to ask it
    read: Callable[[dict], dict]  # attributes -> parcel_id, county, acres, legal, zoning, …
    gaps: str | None = None  # where inside the box it has no parcels, for a miss's message
    country: str = "US"  # ISO 3166-1 alpha-2
    query: Query | None = None  # None: an ArcGIS REST layer (arcgis_features)
    more_boxes: tuple[Box, ...] = ()  # islands and other separate parts

    def covers_point(self, lat: float, lon: float) -> bool:
        return any(w <= lon <= e and s <= lat <= n for w, s, e, n in (self.bbox, *self.more_boxes))


M2_PER_ACRE = 4046.8564224


def _acres_m2(v) -> float | None:
    """A register's area in square metres, as acres (the app's unit; shown with hectares), to
    0.01 acre (0.001 under an acre): no more precise than the square metres it came from."""
    x = _num(v)
    if not x:
        return None
    acres = x / M2_PER_ACRE
    return round(acres, 2 if acres >= 1 else 3)


def _num(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x > 0 else None


def _url(v) -> str | None:
    v = str(v or "").strip()
    return v if v.startswith("https://") or v.startswith("http://") else None


def _title(v) -> str | None:
    v = str(v or "").strip()
    return v.title() if v else None


# Washington's statewide layer gives the county as its FIPS number (odd numbers, 1 to 77).
WA_COUNTIES = dict(
    zip(
        range(1, 79, 2),
        (
            "Adams", "Asotin", "Benton", "Chelan", "Clallam", "Clark", "Columbia", "Cowlitz",
            "Douglas", "Ferry", "Franklin", "Garfield", "Grant", "Grays Harbor", "Island",
            "Jefferson", "King", "Kitsap", "Kittitas", "Klickitat", "Lewis", "Lincoln", "Mason",
            "Okanogan", "Pacific", "Pend Oreille", "Pierce", "San Juan", "Skagit", "Skamania",
            "Snohomish", "Spokane", "Stevens", "Thurston", "Wahkiakum", "Walla Walla", "Whatcom",
            "Whitman", "Yakima",
        ),
        strict=True,
    )
)  # fmt: skip


def _wa_county(v) -> str | None:
    try:
        return WA_COUNTIES.get(int(str(v).strip()))
    except ValueError:
        return None


# Codes some statewide layers give instead of county names.
MD_COUNTIES = {
    "ALLE": "Allegany", "ANNE": "Anne Arundel", "BACI": "Baltimore City", "BACO": "Baltimore",
    "CALV": "Calvert", "CARO": "Caroline", "CARR": "Carroll", "CECI": "Cecil", "CHAR": "Charles",
    "DORC": "Dorchester", "FRED": "Frederick", "GARR": "Garrett", "HARF": "Harford",
    "HOWA": "Howard", "KENT": "Kent", "MONT": "Montgomery", "PRIN": "Prince George's",
    "QUEE": "Queen Anne's", "SOME": "Somerset", "STMA": "St. Mary's", "TALB": "Talbot",
    "WASH": "Washington", "WICO": "Wicomico", "WORC": "Worcester",
}  # fmt: skip
# West Virginia's property-tax county numbers, 01-55 in alphabetical order (McDowell after
# Mason: 37.40 N 81.60 W in McDowell answers 27, Marion answers 24).
WV_COUNTIES = dict(
    enumerate(
        (
            "Barbour", "Berkeley", "Boone", "Braxton", "Brooke", "Cabell", "Calhoun", "Clay",
            "Doddridge", "Fayette", "Gilmer", "Grant", "Greenbrier", "Hampshire", "Hancock",
            "Hardy", "Harrison", "Jackson", "Jefferson", "Kanawha", "Lewis", "Lincoln", "Logan",
            "Marion", "Marshall", "Mason", "McDowell", "Mercer", "Mineral", "Mingo", "Monongalia",
            "Monroe", "Morgan", "Nicholas", "Ohio", "Pendleton", "Pleasants", "Pocahontas",
            "Preston", "Putnam", "Raleigh", "Randolph", "Ritchie", "Roane", "Summers", "Taylor",
            "Tucker", "Tyler", "Upshur", "Wayne", "Webster", "Wetzel", "Wirt", "Wood", "Wyoming",
        ),
        start=1,
    )
)  # fmt: skip
NH_COUNTIES = dict(
    enumerate(
        ("Belknap", "Carroll", "Cheshire", "Coos", "Grafton", "Hillsborough", "Merrimack",
         "Rockingham", "Strafford", "Sullivan"),
        start=1,
    )
)  # fmt: skip

# Nebraska's layer gives the county FIPS number (odd, 1-185; McPherson, 117, before Madison).
NE_COUNTIES = dict(
    zip(
        range(1, 187, 2),
        (
            "Adams", "Antelope", "Arthur", "Banner", "Blaine", "Boone", "Box Butte", "Boyd",
            "Brown", "Buffalo", "Burt", "Butler", "Cass", "Cedar", "Chase", "Cherry", "Cheyenne",
            "Clay", "Colfax", "Cuming", "Custer", "Dakota", "Dawes", "Dawson", "Deuel", "Dixon",
            "Dodge", "Douglas", "Dundy", "Fillmore", "Franklin", "Frontier", "Furnas", "Gage",
            "Garden", "Garfield", "Gosper", "Grant", "Greeley", "Hall", "Hamilton", "Harlan",
            "Hayes", "Hitchcock", "Holt", "Hooker", "Howard", "Jefferson", "Johnson", "Kearney",
            "Keith", "Keya Paha", "Kimball", "Knox", "Lancaster", "Lincoln", "Logan", "Loup",
            "McPherson", "Madison", "Merrick", "Morrill", "Nance", "Nemaha", "Nuckolls", "Otoe",
            "Pawnee", "Perkins", "Phelps", "Pierce", "Platte", "Polk", "Red Willow", "Richardson",
            "Rock", "Saline", "Sarpy", "Saunders", "Scotts Bluff", "Seward", "Sheridan",
            "Sherman", "Sioux", "Stanton", "Thayer", "Thomas", "Thurston", "Valley",
            "Washington", "Wayne", "Webster", "Wheeler", "York",
        ),
        strict=True,
    )
)  # fmt: skip

# Florida's Department of Revenue county numbers, 11-77: alphabetical by the old names (Dade,
# now Miami-Dade, is 23). Holmes 40, Hendry 36 and Levy 48 checked against places.
FL_COUNTIES = dict(
    enumerate(
        (
            "Alachua", "Baker", "Bay", "Bradford", "Brevard", "Broward", "Calhoun", "Charlotte",
            "Citrus", "Clay", "Collier", "Columbia", "Miami-Dade", "DeSoto", "Dixie", "Duval",
            "Escambia", "Flagler", "Franklin", "Gadsden", "Gilchrist", "Glades", "Gulf",
            "Hamilton", "Hardee", "Hendry", "Hernando", "Highlands", "Hillsborough", "Holmes",
            "Indian River", "Jackson", "Jefferson", "Lafayette", "Lake", "Lee", "Leon", "Levy",
            "Liberty", "Madison", "Manatee", "Marion", "Martin", "Monroe", "Nassau", "Okaloosa",
            "Okeechobee", "Orange", "Osceola", "Palm Beach", "Pasco", "Pinellas", "Polk",
            "Putnam", "St. Johns", "St. Lucie", "Santa Rosa", "Sarasota", "Seminole", "Sumter",
            "Suwannee", "Taylor", "Union", "Volusia", "Wakulla", "Walton", "Washington",
        ),
        start=11,
    )
)  # fmt: skip
# Wyoming's layer writes counties in capitals without spaces.
WY_TWO_WORDS = {"BIGHORN": "Big Horn", "HOTSPRINGS": "Hot Springs"}


def _wy_county(v) -> str | None:
    v = str(v or "").strip().upper()
    return WY_TWO_WORDS.get(v) or _title(v)


def _coded(table: dict, v) -> str | None:
    try:
        return table.get(int(str(v).strip()))
    except ValueError:
        return None


def _spaced(v) -> str | None:
    """New York's "StLawrence", "NewYork": the words apart."""
    v = str(v or "").strip()
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", v) or None


def _lot_acres(size, units) -> float | None:
    """A lot size in the units the record names (acres, or square feet)."""
    u = str(units or "").strip().upper()
    if u.startswith("A"):
        return _num(size)
    if u.startswith("S"):
        x = _num(size)
        return round(x / 43_560, 4) if x else None
    return None


def _va_locality(v) -> dict:
    """Virginia's LOCALITY: "Pulaski County" is a county; a city or town is named as itself."""
    v = str(v or "").strip()
    if v.endswith(" County"):
        return {"county": v.removesuffix(" County"), "legal": None}
    return {"county": None, "legal": v or None}


def _tx(v) -> str | None:
    """Texas's StratMap values come through /identify as text, with "Null" for none."""
    v = str(v or "").strip()
    return None if v in ("", "Null", "None") else v


def _text(*vals) -> str | None:
    """The non-empty values joined, skipping one already inside another (a subdivision the
    legal description names)."""
    parts = [
        " ".join(html.unescape(str(v)).split())
        for v in vals
        if v not in (None, "") and str(v).strip()
    ]
    kept = [p for i, p in enumerate(parts) if not any(p in q for q in parts[:i])]
    return " · ".join(kept) or None


SERVICES = [
    Service(
        name="Yavapai County GIS parcels (ArcGIS Online, public)",
        covers="Yavapai County, AZ",
        state="AZ",
        url="https://services1.arcgis.com/BajuNXbtZNiBKFkx/arcgis/rest/services/Parcels/FeatureServer/1/query",
        bbox=(-113.34, 33.77, -111.55, 35.47),
        read=lambda a: {
            "parcel_id": a.get("PARLABEL") or a.get("PARCEL_ID"),
            "county": "Yavapai",
            "acres": _num(a.get("ACRE_DEED")) or _num(a.get("ACRE_CALC")),
            "legal": None,
            "zoning": (a.get("ZONING") or "").strip() or None,
        },
    ),
    Service(
        name="Montana Cadastral Framework (Montana State Library / Dept. of Revenue)",
        covers="Montana",
        state="MT",
        url="https://gisservice.mt.gov/ArcGIS/rest/services/msdi_cadastral_map_v1/MapServer/1/query",
        bbox=(-116.05, 44.36, -104.04, 49.0),
        read=lambda a: {
            "parcel_id": a.get("PARCELID"),
            "county": a.get("CountyName"),
            "acres": _num(a.get("TotalAcres")),  # GISAcres is the outline's, not the roll's
            "legal": _text(a.get("LegalDescriptionShort"), a.get("Subdivision")),
            "zoning": None,
        },
    ),
    Service(
        name="Arkansas GIS Office statewide parcels (CAMA, Planning_Cadastre)",
        covers="Arkansas",
        state="AR",
        url="https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Planning_Cadastre/FeatureServer/6/query",
        bbox=(-94.62, 33.0, -89.64, 36.5),
        read=lambda a: {
            "parcel_id": a.get("parcelid"),
            "county": a.get("county"),
            "acres": _num(a.get("taxarea")),
            "legal": _text(a.get("parcellgl")),
            "zoning": None,
        },
    ),
    Service(
        name="Colorado Public Parcels (Governor's Office of Information Technology)",
        covers="Colorado (counties that share)",
        state="CO",
        url="https://gis.colorado.gov/public/rest/services/Address_and_Parcel/Colorado_Public_Parcels/FeatureServer/0/query",
        bbox=(-109.06, 36.99, -102.04, 41.0),
        read=lambda a: {
            "parcel_id": a.get("parcel_id") or a.get("account"),
            "county": a.get("countyName"),
            "acres": _num(a.get("landAcres")),
            "legal": _text(a.get("legalDesc"), a.get("subName")),
            "zoning": _text(a.get("zoningCode"), a.get("zoningDesc")),
            "land_use": _text(a.get("landUseDsc")),
            "record_url": _url(a.get("URL")),
        },
    ),
    Service(
        name="NC OneMap statewide parcels (NC Center for Geographic Information & Analysis)",
        covers="North Carolina",
        state="NC",
        url="https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/FeatureServer/1/query",
        bbox=(-84.33, 33.84, -75.46, 36.59),
        read=lambda a: {
            "parcel_id": a.get("parno") or a.get("altparno"),
            "county": a.get("cntyname"),
            "acres": _num(a.get("recareano")),
            "legal": _text(a.get("legdecfull"), a.get("subdivisio")),
            "zoning": None,
            "land_use": _title(a.get("parusedesc")),
        },
    ),
    Service(
        name="Vermont statewide standardized parcels (VCGI)",
        covers="Vermont",
        state="VT",
        url="https://services1.arcgis.com/BkFxaEFNwHqX3tAw/arcgis/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0/query",
        bbox=(-73.44, 42.73, -71.46, 45.02),
        read=lambda a: {
            "parcel_id": a.get("SPAN") or a.get("PARCID"),
            "county": None,  # Vermont's parcels are kept by town
            "acres": _num(a.get("ACRESGL")),
            "legal": _text(
                f"Town of {a['TNAME'].strip()}" if a.get("TNAME") else None, a.get("DESCPROP")
            ),
            "zoning": None,
        },
    ),
    Service(
        name="Utah statewide parcels (Utah Geospatial Resource Center)",
        covers="Utah",
        state="UT",
        url="https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahStatewideParcels/FeatureServer/0/query",
        bbox=(-114.06, 36.99, -109.04, 42.0),
        read=lambda a: {
            "parcel_id": a.get("PARCEL_ID"),
            "county": a.get("County"),
            "acres": None,  # outlines only: no assessor acreage in the statewide layer
            "legal": None,
            "zoning": None,
            "record_url": _url(a.get("CoParcel_URL")),
        },
    ),
    Service(
        name="Washington statewide parcels (WA Geospatial Open Data Portal)",
        covers="Washington",
        state="WA",
        url="https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0/query",
        bbox=(-124.85, 45.54, -116.91, 49.0),
        read=lambda a: {
            "parcel_id": a.get("ORIG_PARCEL_ID") or a.get("PARCEL_ID_NR"),
            "county": _wa_county(a.get("COUNTY_NM")),
            "acres": None,  # outlines only: no assessor acreage in the statewide layer
            "legal": None,
            "zoning": None,
            "record_url": _url(a.get("DATA_LINK")),
        },
    ),
    Service(
        name="Parcel Boundaries of Indiana 2022 (Indiana Geographic Information Office)",
        covers="Indiana (2022 compilation)",
        state="IN",
        url="https://gisdata.in.gov/server/rest/services/Hosted/Parcel_Boundaries_of_Indiana_2022/FeatureServer/0/query",
        bbox=(-88.1, 37.77, -84.78, 41.77),
        read=lambda a: {
            "parcel_id": a.get("parcel_id") or a.get("state_parcel_id"),
            "county": _title(str(a.get("tax_county") or "").removesuffix(" COUNTY")),
            "acres": None,  # outlines only: no assessor acreage in the statewide layer
            "legal": _title(a.get("tax_township")),
            "zoning": None,
        },
    ),
    Service(
        name="Wisconsin statewide parcels V12 (State Cartographer's Office)",
        covers="Wisconsin",
        state="WI",
        url="https://services3.arcgis.com/n6uYoouQZW75n5WI/ArcGIS/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0/query",
        bbox=(-92.89, 42.49, -86.25, 47.31),
        read=lambda a: {
            "parcel_id": a.get("PARCELID") or a.get("TAXPARCELID"),
            "county": _title(a.get("CONAME")),
            "acres": _num(a.get("ASSDACRES")) or _num(a.get("DEEDACRES")),
            "legal": _title(a.get("PLACENAME")),
            "zoning": None,
        },
    ),
    Service(
        # The Idaho Parcel Data Exchange Standard layer, assembled by the Governor's Office of
        # Information Technology Services from the counties that share (13 of 44 in 2026: Ada,
        # Bear Lake, Boise, Camas, Gooding, Jerome, Lincoln, Minidoka, Nez Perce, Oneida, Teton,
        # Valley, Washington).
        name="Public Idaho Parcels (Idaho ITS, from participating counties)",
        covers="Idaho (13 participating counties)",
        gaps="Only Ada, Bear Lake, Boise, Camas, Gooding, Jerome, Lincoln, Minidoka, Nez Perce, "
        "Oneida, Teton, Valley and Washington counties share their parcels with the state layer "
        "so far",
        state="ID",
        url="https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7/query",
        bbox=(-117.25, 41.98, -111.0435, 49.0),  # east edge: the Idaho-Wyoming line
        read=lambda a: {
            "parcel_id": a.get("PARCEL_ID"),
            "county": _title(a.get("County")),
            "acres": _num(a.get("ASR_ACRES")),
            "legal": _text(a.get("LGL_DESCR")),
            "zoning": None,
        },
    ),
    Service(
        # Public use, not commercial use (the item's terms); the Comptroller's download is the
        # route for commercial work. Nine counties keep their own systems and aren't in it:
        # Chester, Davidson, Hamilton, Hickman, Knox, Montgomery, Rutherford, Shelby, Williamson.
        name="Tennessee Property Boundaries, public use (TN Comptroller of the Treasury, TNMap)",
        covers="Tennessee (86 of 95 counties)",
        gaps="Its public layer leaves out Chester, Davidson, Hamilton, Hickman, Knox, Montgomery, "
        "Rutherford, Shelby and Williamson counties, which keep their own systems",
        state="TN",
        url="https://services1.arcgis.com/YuVBSS7Y1of2Qud1/arcgis/rest/services/Tennessee_Property_Boundaries_Public_Use/FeatureServer/0/query",
        bbox=(-90.32, 34.98, -81.64, 36.68),
        read=lambda a: {
            "parcel_id": " ".join(str(a.get("PARCELID") or a.get("GISLINK") or "").split()) or None,
            "county": _title(a.get("COUNTY_NAME")),
            "acres": _num(a.get("DEEDAC")),
            "legal": _text(
                f"Lot {str(a['LOT']).strip()}" if str(a.get("LOT") or "").strip() else None,
                _title(a.get("SUBDIV")),
            ),
            "zoning": None,
            "record_url": _url(a.get("LINK_TPAD")),
        },
    ),
    Service(
        # Counties that share with the state (38 of 62 plus the five boroughs in 2026).
        name="NYS Tax Parcels Public (NYS Office of Information Technology Services; ORPTS roll)",
        covers="New York (counties that share)",
        gaps="Allegany, Cattaraugus, Chemung, Chenango, Clinton, Columbia, Delaware, Dutchess, "
        "Essex, Franklin, Fulton, Herkimer, Jefferson, Madison, Monroe, Nassau, Niagara, Orleans, "
        "Saratoga, Schenectady, Schoharie, Seneca, Washington and Yates counties don't share "
        "their parcels with the state's public layer",
        state="NY",
        url="https://gisservices.its.ny.gov/arcgis/rest/services/NYS_Tax_Parcels_Public/FeatureServer/1/query",
        bbox=(-79.7625, 40.4961, -71.8562, 45.0159),
        read=lambda a: {
            "parcel_id": a.get("PRINT_KEY") or a.get("SBL"),
            "county": _spaced(a.get("COUNTY_NAME")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(a.get("MUNI_NAME")),  # the town or city
            "zoning": None,
        },
    ),
    Service(
        name="Virginia Parcels (Virginia Geographic Information Network, VGIN)",
        covers="Virginia",
        gaps="Rappahannock County isn't in the statewide layer",
        state="VA",
        url="https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/VA_Parcels/FeatureServer/0/query",
        bbox=(-83.6754, 36.5408, -75.2422, 39.4660),
        read=lambda a: {
            "parcel_id": a.get("PARCELID") or a.get("PTM_ID"),
            **_va_locality(a.get("LOCALITY")),
            "acres": None,  # outlines only
            "zoning": None,
        },
    ),
    Service(
        name="Delaware State Parcels 2.0 (FirstMap, State of Delaware)",
        covers="Delaware",
        state="DE",
        url="https://enterprise.firstmap.delaware.gov/arcgis/rest/services/PlanningCadastre/DE_StateParcels/FeatureServer/0/query",
        bbox=(-75.7890, 38.4510, -75.0489, 39.8395),
        read=lambda a: {
            "parcel_id": a.get("PIN"),
            "county": _title(a.get("COUNTY")),
            "acres": None,  # its ACRES is the outline's own area, not the assessor's
            "legal": None,
            "zoning": None,
        },
    ),
    Service(
        name="Maryland Parcel Boundaries (MD iMAP, Maryland Dept. of Planning; SDAT records)",
        covers="Maryland",
        state="MD",
        url="https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_ParcelBoundaries/MapServer/0/query",
        bbox=(-79.4877, 37.9117, -75.0489, 39.7230),
        read=lambda a: {
            "parcel_id": a.get("ACCTID"),
            "county": MD_COUNTIES.get(str(a.get("JURSCODE") or "").strip()),
            "acres": _lot_acres(a.get("ACRES"), a.get("LUOM")),
            "legal": _text(
                a.get("LEGAL1"), a.get("LEGAL2"), a.get("LEGAL3"), _title(a.get("DESCSUBD"))
            ),
            "zoning": str(a.get("ZONING") or "").strip() or None,
            "land_use": _title(a.get("DESCLU")),
            "record_url": _url(a.get("SDATWEBADR")),
        },
    ),
    Service(
        # Owner names are blank under New Jersey's Daniel's Law; the mailing address fields
        # (ST_ADDRESS, CITY_STATE, ZIP_CODE) are the owner's and aren't read.
        name="Parcels and MOD-IV Composite of NJ (NJ Office of GIS, NJOGIS)",
        covers="New Jersey",
        state="NJ",
        url="https://maps.nj.gov/arcgis/rest/services/Framework/Cadastral/MapServer/0/query",
        bbox=(-75.5636, 38.9285, -73.8939, 41.3574),
        read=lambda a: {
            "parcel_id": a.get("PAMS_PIN"),
            "county": _title(a.get("COUNTY")),
            "acres": _num(a.get("CALC_ACRE")),  # the tax list's acres (LAND_DESC "262.50 AC")
            "legal": _text(
                _title(a.get("MUN_NAME")),
                f"Block {a['PCLBLOCK']} Lot {a['PCLLOT']}"
                if a.get("PCLBLOCK") and a.get("PCLLOT")
                else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="WV Parcels (WV GIS Technical Center, from the WV Property Tax Division)",
        covers="West Virginia",
        state="WV",
        url="https://services.wvgis.wvu.edu/arcgis/rest/services/Planning_Cadastre/WV_Parcels/MapServer/0/query",
        bbox=(-82.6447, 37.2016, -77.7190, 40.6388),
        read=lambda a: {
            "parcel_id": a.get("GISPID") or a.get("CleanParcelID"),
            "county": _coded(WV_COUNTIES, a.get("CountyID")),
            "acres": None,  # CALC_ACRE is the outline's; the deed's is in the legal text
            "legal": _text(a.get("FullLegalDescription")),
            "zoning": None,
        },
    ),
    Service(
        # By town (Massachusetts has no county government for parcels).
        name="Massachusetts Property Tax Parcels (MassGIS, Bureau of Geographic Information)",
        covers="Massachusetts",
        state="MA",
        url="https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0/query",
        bbox=(-73.5081, 41.2380, -69.9284, 42.8868),
        read=lambda a: {
            "parcel_id": a.get("MAP_PAR_ID") or a.get("PROP_ID"),
            "county": None,
            "acres": _lot_acres(a.get("LOT_SIZE"), a.get("LOT_UNITS")),
            "legal": _title(a.get("CITY")),  # the town or city
            "zoning": str(a.get("ZONING") or "").strip() or None,
            "land_use": _title(a.get("USE_DESC")),
        },
    ),
    Service(
        # CC0. By town, like Massachusetts.
        name="Connecticut CAMA and Parcel Layer (CT Office of Policy and Management)",
        covers="Connecticut",
        state="CT",
        url="https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/Connecticut_CAMA_and_Parcel_Layer/FeatureServer/0/query",
        bbox=(-73.7278, 40.9867, -71.7870, 42.0505),
        read=lambda a: {
            "parcel_id": a.get("Parcel_ID") or a.get("Link"),
            "county": None,
            "acres": _num(a.get("Land_Acres")),
            "legal": _text(a.get("Town_Name")),
            "zoning": str(a.get("Zone") or "").strip() or None,
            "land_use": _title(a.get("State_Use_Description")),
        },
    ),
    Service(
        name="Maine Parcels, Organized Towns (Maine GeoLibrary / MaineIT GIS)",
        covers="Maine (organized towns that share)",
        gaps="Only the organized towns that volunteer their maps (about 325) are in Maine's layer",
        state="ME",
        url="https://services1.arcgis.com/RbMX0mRVOFNTdLzd/ArcGIS/rest/services/Maine_Parcels_Organized_Towns/FeatureServer/10/query",
        bbox=(-71.0843, 42.9771, -66.9499, 47.4597),
        read=lambda a: {
            "parcel_id": a.get("MAP_BK_LOT") or a.get("STATE_ID"),
            "county": _title(a.get("COUNTY")),
            "acres": None,  # outlines only
            "legal": _text(a.get("TOWN")),  # the town, city or plantation
            "zoning": None,
        },
    ),
    Service(
        # Public domain. The North Maine Woods and other townships without a town government.
        name="Maine Unorganized Territory parcels (Maine Revenue Services, LUPC)",
        covers="Maine (Unorganized Territory)",
        state="ME",
        url="https://services1.arcgis.com/RbMX0mRVOFNTdLzd/arcgis/rest/services/Maine_Unorganized_Parcel_Layers_view/FeatureServer/0/query",
        bbox=(-71.0843, 42.9771, -66.9499, 47.4597),
        read=lambda a: {
            "parcel_id": a.get("GPL") or a.get("PLAN_LOT"),
            "county": None,
            "acres": _num(a.get("TOTACRES")),  # often 0 (unknown); CACREAGE is the outline's
            "legal": _text(
                f"Township {a['TOWN']}, plan {a.get('PLAN_')} lot {a.get('LOT')}"
                if a.get("TOWN")
                else None,
                str(a.get("PLATNAME") or "").strip() or None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="NH Parcel Mosaic (NH Department of Revenue Administration, via NH GRANIT)",
        covers="New Hampshire",
        state="NH",
        url="https://nhgeodata.unh.edu/hosting/rest/services/Hosted/CAD_ParcelMosaic/FeatureServer/1/query",
        bbox=(-72.5572, 42.6970, -70.6106, 45.3054),
        read=lambda a: {
            "parcel_id": a.get("displayid") or a.get("nh_gis_id"),
            "county": _coded(NH_COUNTIES, a.get("countyid")),
            "acres": None,  # outlines only
            "legal": _title(a.get("town")),  # the town or city
            "zoning": None,
        },
    ),
    Service(
        # "For public use" (the service's description). No owner names in it.
        name="Nebraska Statewide Parcels (State of Nebraska, Office of the CIO, from the counties)",
        covers="Nebraska",
        state="NE",
        url="https://gis.ne.gov/enterprise/rest/services/StatewideParcelsExternal/FeatureServer/0/query",
        bbox=(-104.06, 39.99, -95.30, 43.01),
        read=lambda a: {
            "parcel_id": a.get("State_PID") or a.get("Parcel_ID"),
            "county": _coded(NE_COUNTIES, a.get("County_ID")),
            "acres": _num(a.get("Acres_Deeded")),
            "legal": _text(a.get("Legal_Description")),
            "zoning": None,  # a numeric code without its legend
            "record_url": _url(a.get("Parcel_URL")),
        },
    ),
    Service(
        # The county property appraisers' parcels as submitted to the Department of Revenue
        # (August 2026 export). Owner and fiduciary fields aren't read.
        name="Florida Statewide Cadastral (FL Department of Revenue, via the Florida GIO)",
        covers="Florida",
        state="FL",
        url="https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query",
        bbox=(-87.64, 24.41, -79.77, 31.00),
        read=lambda a: {
            "parcel_id": a.get("PARCEL_ID") or a.get("PARCELNO"),
            "county": _coded(FL_COUNTIES, a.get("CO_NO")),
            "acres": _lot_acres(a.get("LND_SQFOOT"), "SQFT"),  # the appraiser's land area
            "legal": _text(a.get("S_LEGAL")),
            "zoning": None,
        },
    ),
    Service(
        # TMKs from the four counties (spring 2026). Its acres are the outline's, so unread.
        name="Statewide TMK parcels (Hawaii Statewide GIS Program, from the counties)",
        covers="Hawaii",
        state="HI",
        url="https://geodata.hawaii.gov/arcgis/rest/services/ParcelsZoning/MapServer/25/query",
        bbox=(-160.55, 18.89, -154.73, 22.24),
        read=lambda a: {
            "parcel_id": a.get("tmk_txt") or a.get("tmk"),
            "county": _title(a.get("county")),
            "acres": None,
            "legal": None,
            "zoning": None,
            "record_url": _url(a.get("qpub_link")),
        },
    ),
    Service(
        # The counties that opt in to open data (59 of 87 in 2026). acres_poly isn't reliable,
        # so only the deed's acres are read. tax_name/tax_add_* are the taxpayer's: unread.
        name="Parcels compiled from opt-in open data counties (Minnesota Geospatial Information "
        "Office)",
        covers="Minnesota (counties that opt in)",
        gaps="Beltrami, Blue Earth, Brown, Cottonwood, Dodge, Faribault, Freeborn, Goodhue, "
        "Hubbard, Kanabec, Kandiyohi, Kittson, Le Sueur, Lincoln, Mahnomen, Martin, Meeker, "
        "Nicollet, Nobles, Pine, Redwood, Rock, Roseau, Sibley, Swift, Todd, Wadena and Watonwan "
        "counties haven't opted in to Minnesota's open parcels",
        state="MN",
        url="https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer/1/query",
        bbox=(-97.25, 43.49, -89.40, 49.39),
        read=lambda a: {
            "parcel_id": a.get("state_pin") or a.get("county_pin"),
            "county": _title(a.get("co_name")),
            "acres": _num(a.get("acres_deed")),
            "legal": _text(
                a.get("abb_legal"),
                _title(a.get("plat_name")),
                f"Lot {a['lot']}" if str(a.get("lot") or "").strip() else None,
                f"Block {a['block']}" if str(a.get("block") or "").strip() else None,
            ),
            "zoning": None,
            "land_use": str(a.get("useclass1") or "").strip() or None,
        },
    ),
    *(
        Service(
            # MDEQ's compilation of the county assessors' parcels, tax year 2024, split into
            # two layers along county lines.
            name=f"Mississippi statewide parcels, tax year 2024, {half} (MDEQ, via MARIS)",
            covers=f"Mississippi ({half} counties)",
            state="MS",
            url=f"https://gis.mississippi.edu/server/rest/services/Cadastral/MS_Parcels_August_2024/MapServer/{layer}/query",
            bbox=box,
            read=lambda a: {
                "parcel_id": " ".join(str(a.get("PARNO") or "").split()) or None,
                "county": _title(a.get("CNTYNAME")),
                "acres": _num(a.get("TAXACRES")) or _num(a.get("TOTAL_AC")),
                "legal": _text(a.get("LEGLDESC"), _title(a.get("SUBNAME"))),
                "zoning": str(a.get("ZONING") or "").strip() or None,
            },
        )
        for half, layer, box in (
            ("western", 1, (-91.74, 30.99, -89.36, 35.01)),
            ("eastern", 2, (-90.00, 30.10, -88.09, 35.01)),
        )
    ),
    Service(
        # The State Parcel Program's outlines (rural-focused: some city and public land is
        # missing). Ownership holds owner names in some counties and isn't read; acres here are
        # the outline's, so the assessor's stay unknown (they're in the tax-roll table).
        name="North Dakota State Parcel Program (NDGISHub, from the counties)",
        covers="North Dakota",
        state="ND",
        url="https://services1.arcgis.com/GOcSXpzwBHyk2nog/arcgis/rest/services/NDGISHUB_Parcels/FeatureServer/0/query",
        bbox=(-104.05, 45.94, -96.55, 49.00),
        read=lambda a: {
            "parcel_id": a.get("UniqueGISID") or a.get("GISID"),
            "county": _title(a.get("CountyName")),
            "acres": None,
            "legal": _text(
                _title(a.get("SubdivisionPlat")),
                f"Lot {a['Lot']}" if str(a.get("Lot") or "").strip() else None,
                f"Block {a['Block']}" if str(a.get("Block") or "").strip() else None,
                f"Sec {a['Section']} T{a['Township']} R{a['Range']}"
                if a.get("Section") and a.get("Township") and a.get("Range")
                else None,
                _title(a.get("TownshipName")),
            ),
            "zoning": None,
        },
    ),
    Service(
        # The county auditors' parcels as OGRIP compiled them: current to 2023 (CurrentTo).
        name="Ohio Statewide Parcels, public view (OGRIP; county data current to 2023)",
        covers="Ohio",
        state="OH",
        url="https://services2.arcgis.com/MlJ0G8iWUyC7jAmu/arcgis/rest/services/OhioStatewidePacels_full_view/FeatureServer/0/query",
        bbox=(-84.92, 38.38, -80.48, 41.98),
        read=lambda a: {
            "parcel_id": a.get("StateParcelID") or a.get("LocalParcelID"),
            "county": _title(a.get("County")),
            "acres": _num(a.get("LandArea")),
            "legal": None,
            "zoning": None,
            "land_use": str(a.get("StateLUC") or "").strip() or None,
            "record_url": _url(a.get("CAMADataSite")),
        },
    ),
    Service(
        # Re-published each tax year under a new name (Wyoming_Parcels_for_2026).
        name="Wyoming Parcels for 2026 (Wyoming Department of Revenue, Property Tax Division)",
        covers="Wyoming",
        state="WY",
        url="https://services3.arcgis.com/r0iJ85SKZ4zAzz3P/arcgis/rest/services/Wyoming_Parcels_for_2026/FeatureServer/0/query",
        bbox=(-111.06, 40.99, -104.05, 45.01),
        read=lambda a: {
            "parcel_id": a.get("parcelnb") or a.get("accountno"),
            "county": _wy_county(a.get("jurisdicti")),
            "acres": _num(a.get("landgrossa")),  # 0 on records without tax-roll data
            "legal": _text(a.get("legal")),
            "zoning": None,
        },
    ),
    Service(
        # TxGIO's StratMap compilation of the appraisal districts' parcels. Its /query is
        # switched off, so it's asked through /identify (arcgis_identify).
        name="StratMap Land Parcels (Texas Geographic Information Office; appraisal districts)",
        covers="Texas (appraisal districts in StratMap)",
        gaps="TxGIO's StratMap compilation doesn't have every appraisal district yet",
        state="TX",
        url="https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer/identify",
        bbox=(-106.65, 25.84, -93.51, 36.50),
        query=lambda *a: arcgis_identify(*a),
        read=lambda a: {
            "parcel_id": _tx(a.get("PROP_ID")) or _tx(a.get("GEO_ID")),
            "county": _title(_tx(a.get("COUNTY"))),
            "acres": _num(_tx(a.get("LEGAL_AREA"))),  # the appraisal district's legal acres
            "legal": _text(_tx(a.get("LEGAL_DESC"))),
            "zoning": None,
            "land_use": _title(_tx(a.get("STAT_LAND_USE")) or _tx(a.get("LOC_LAND_USE"))),
        },
    ),
]


def esri_rings_to_geojson(geometry: dict) -> dict | None:
    """An Esri JSON polygon (rings; outer rings clockwise, holes counter-clockwise) as a
    GeoJSON Polygon or MultiPolygon."""
    polys: list[list] = []
    for ring in (geometry or {}).get("rings") or []:
        if len(ring) < 4:
            continue
        signed = sum(
            x0 * y1 - x1 * y0 for (x0, y0, *_), (x1, y1, *_) in zip(ring, ring[1:], strict=False)
        )
        if signed < 0 or not polys:  # clockwise: a new outer ring
            polys.append([ring])
        else:
            polys[-1].append(ring)
    if not polys:
        return None
    if len(polys) == 1:
        return {"type": "Polygon", "coordinates": polys[0]}
    return {"type": "MultiPolygon", "coordinates": polys}


async def arcgis_identify(
    client: httpx.AsyncClient, svc: Service, lat: float, lon: float, near: float
) -> list[dict]:
    """A MapServer's layer 0 at the point through /identify, for services that switch /query
    off (Texas's StratMap). Within `near` metres: a 100-pixel map `2 * near` across, with
    a 50-pixel tolerance."""
    half = max(near, 1.0)
    dlat = half / 111_320
    dlon = half / (111_320 * max(math.cos(math.radians(lat)), 0.01))
    q = {
        "geometry": f"{lon:.6f},{lat:.6f}",
        "geometryType": "esriGeometryPoint",
        "sr": "4326",
        "layers": "all:0",
        "tolerance": "50" if near else "0",
        "mapExtent": f"{lon - dlon:.6f},{lat - dlat:.6f},{lon + dlon:.6f},{lat + dlat:.6f}",
        "imageDisplay": "100,100,96",
        "returnGeometry": "true",
        "f": "json",
    }
    res = check(await client.get(svc.url, params=q, timeout=30), svc.name)
    data = json_of(res, svc.name)
    if isinstance(data, dict) and "error" in data:
        raise AdapterError(f"{svc.name} answered: {str(data['error'])[:200]}")
    feats = []
    for r in (data.get("results") or []) if isinstance(data, dict) else []:
        geom = esri_rings_to_geojson(r.get("geometry") or {})
        if geom:
            feats.append({"geometry": geom, "properties": r.get("attributes") or {}})
    return feats


def coverage() -> list[str]:
    return [s.covers for s in SERVICES]


def coverage_summary() -> str:
    """Where parcel lookup works, short: "the US (Arkansas, ..., and counties in AZ, CA, ...);
    abroad, France, ..."."""
    us = [s for s in SERVICES if s.country == "US"]
    local = {s.state for s in us if f", {s.state}" in s.covers}
    states = sorted({s.covers.split(" (")[0] for s in us if s.state not in local})
    counties = f"counties in {', '.join(sorted(local))}" if local else ""
    parts = [f"the US ({', '.join([*states, counties] if counties else states)})"] if us else []
    abroad = sorted({s.covers for s in SERVICES if s.country != "US"})
    if abroad:
        parts.append(f"abroad, {', '.join(abroad)}")
    return "; ".join(parts)


def services_at(lat: float, lon: float) -> list[Service]:
    return [s for s in SERVICES if s.covers_point(lat, lon)]


ARCGIS_PARAMS = {
    "geometryType": "esriGeometryPoint",
    "inSR": "4326",
    "spatialRel": "esriSpatialRelIntersects",
    "outFields": "*",
    "returnGeometry": "true",
    "outSR": "4326",
    "f": "geojson",
}


async def arcgis_features(
    client: httpx.AsyncClient, svc: Service, lat: float, lon: float, near: float
) -> list[dict]:
    """An ArcGIS REST layer's features at the point, or within `near` metres of it."""
    q = {"geometry": f"{lon:.6f},{lat:.6f}", **ARCGIS_PARAMS}
    if near:
        q |= {"distance": str(near), "units": "esriSRUnit_Meter"}
    res = check(await client.get(svc.url, params=q, timeout=30), svc.name)
    data = json_of(res, svc.name)
    if isinstance(data, dict) and "error" in data:
        raise AdapterError(f"{svc.name} answered: {str(data['error'])[:200]}")
    return (data.get("features") or []) if isinstance(data, dict) else []


def simplify(ring: Ring, max_points: int = MAX_POINTS) -> Ring:
    """Douglas-Peucker on a closed ring (in local metres), tolerance doubling from 10 cm until
    it fits under max_points. A county outline's extra vertices are along curves, so the
    shape moves by centimetres."""
    if len(ring) <= max_points:
        return ring
    lat0 = sum(p[1] for p in ring) / len(ring)
    kx = 111_320 * math.cos(math.radians(lat0))
    pts = [(lon * kx, lat * 111_320) for lon, lat in ring]

    def dp(a: int, b: int, tol: float, keep: set[int]) -> None:
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy) or 1e-9
        best, at = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / length
            if d > best:
                best, at = d, i
        if best > tol and at > 0:
            keep.add(at)
            dp(a, at, tol, keep)
            dp(at, b, tol, keep)

    # Split the ring at its farthest point from the first, so both halves are open chains.
    far = max(range(len(pts)), key=lambda i: math.dist(pts[0], pts[i]))
    tol = 0.1
    while True:
        keep = {0, far}
        dp(0, far, tol, keep)
        pts.append(pts[0])
        dp(far, len(pts) - 1, tol, keep)
        pts.pop()
        keep.discard(len(pts))
        if len(keep) <= max_points:
            return [ring[i] for i in sorted(keep)]
        tol *= 2


def _ring(points) -> Ring | None:
    try:
        pts = [(float(p[0]), float(p[1])) for p in points]
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts.pop()
        return clean_ring(simplify(pts))
    except (ValueError, TypeError, IndexError):
        return None


def _loops(ring: Ring) -> list[Ring]:
    """The ring split at every vertex it passes through twice (not counting its closing
    point): a figure-eight is two loops. Loops of fewer than three points are dropped."""
    pts = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else list(ring)
    seen: dict[tuple[float, float], int] = {}
    for j, pt in enumerate(pts):
        i = seen.get(pt)
        if i is not None and j - i > 1:
            inner, outer = pts[i:j], pts[:i] + pts[j:]
            return [r for r in (*_loops(inner), *_loops(outer)) if len(r) >= 3]
        seen[pt] = j
    return [pts] if len(pts) >= 3 else []


def pick_polygon(geometry: dict) -> dict | None:
    """The largest piece of a GeoJSON Polygon or MultiPolygon: its outer ring (simplified to
    fit a Havenland boundary), its area net of holes, and what was left out (other pieces,
    holes: a boundary here is one ring, so they're reported, not drawn)."""
    if not isinstance(geometry, dict):
        return None
    t = geometry.get("type")
    coords = geometry.get("coordinates") or []
    polys = [coords] if t == "Polygon" else coords if t == "MultiPolygon" else []
    pieces = []
    for poly in polys:
        if not poly:
            continue
        try:
            outer = [(float(p[0]), float(p[1])) for p in poly[0]]
            holes = [[(float(p[0]), float(p[1])) for p in h] for h in poly[1:]]
        except (ValueError, TypeError, IndexError):
            continue  # a malformed piece: skip it
        if len(outer) < 3:
            continue
        # A ring pinched at a corner (it passes through one vertex twice, as surveyed parcels
        # joined at a point do) is several loops: each is a piece. Holes go with the largest.
        loops = sorted(_loops(outer), key=area_m2, reverse=True)
        for i, loop in enumerate(loops):
            mine = holes if i == 0 else []
            pieces.append((area_m2(loop) - sum(area_m2(h) for h in mine), loop, len(mine)))
    if not pieces:
        return None
    net, outer, holes = max(pieces, key=lambda x: x[0])
    ring = _ring(outer)
    if not ring:
        return None
    return {
        "ring": ring,
        "net_m2": net,
        "holes": holes,
        "other_pieces": len(pieces) - 1,
        "other_m2": sum(p[0] for p in pieces) - net,
    }


def _distance_m(ring: Ring, lat: float, lon: float) -> float:
    """From the point to the ring (0 inside), in local metres."""
    if contains(ring, lon, lat):
        return 0.0
    kx = 111_320 * math.cos(math.radians(lat))
    best = math.inf
    for i, (x0, y0) in enumerate(ring):
        x1, y1 = ring[(i + 1) % len(ring)]
        ax, ay = (x0 - lon) * kx, (y0 - lat) * 111_320
        bx, by = (x1 - lon) * kx, (y1 - lat) * 111_320
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy or 1e-9)))
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


FOUND_TTL_DAYS = 30
MISS_TTL_DAYS = 7
NEAR_M = 40  # an address point on the road in front: look this far for the parcel


# Legal descriptions often name the grantor ("87.5 A FROM JOHN SMITH", "N/F JONES"); owner
# names are never shown or stored, so the names after these words are cut out.
OWNER_LEAD = re.compile(
    r"\b(from|n/f|now or formerly|estate of|heirs of|c/o|lands? of|property of|"
    r"conveyed to|deeded to)\s+",
    re.I,
)
NOT_A_NAME = {
    "a", "an", "the", "said", "this", "point", "corner", "lot", "lots", "tract", "parcel", "sec",
    "section", "db", "pb", "bk", "book", "page", "pg", "map", "plat", "hwy", "highway", "sr",
    "state", "county", "road", "rd", "thence", "north", "south", "east", "west", "n", "s", "e",
    "w", "ne", "nw", "se", "sw", "center", "centerline", "beginning", "iron", "pin", "stake",
    "off", "rt", "rte", "route", "on", "at", "near", "along", "adj", "adjoining", "being",
    "lying", "in", "by", "with", "per", "for", "less", "except", "excluding", "including",
    "property", "land", "lands", "acres", "acre", "ac", "deed", "survey", "subdivision",
    "sub", "estate", "esmt", "easement", "row", "tr", "lt", "blk", "block",
}  # fmt: skip
# Inside a name, a single letter is an initial (and "E" isn't east) and these words belong to it.
NAME_PARTS = {"et", "al", "etal", "ux", "etux", "vir", "etvir", "jr", "sr", "ii", "iii", "&", "and"}
NAME_WORDS_MAX = 9
# Road prefixes: a state's own ("NCSR", "SCSR") and the usual ones.
ROAD_PREFIX = re.compile(r"(?:[a-z]{2})?(?:sr|cr|rd|rt|rte|hwy|fm|us|ih|i)")


def without_names(text: str | None) -> str | None:
    """The legal description with the names after "FROM", "N/F", "ESTATE OF" and the like
    replaced by "[name left out]"; a bearing or a place after them ("FROM THE POINT") stays."""
    if not text:
        return text
    out, pos = [], 0
    for m in OWNER_LEAD.finditer(text):
        if m.start() < pos:
            continue
        words = list(re.finditer(r"[^\s,;:()·]+", text[m.end() :]))
        end, n = m.end(), 0
        for k, w in enumerate(words):
            word = w.group().strip(".")
            gap = text[end : m.end() + w.start()]
            if n and re.search(r"[,;:()·]", gap):
                break
            low = word.lower().strip(",")
            after = words[k + 1].group() if k + 1 < len(words) else ""
            # A lone N, S, E or W before a number is a bearing, not an initial.
            initial = n > 0 and len(low) == 1 and low.isalpha() and not re.match(r"\d", after)
            if n >= NAME_WORDS_MAX or re.search(r"\d", word):
                break
            if low in NOT_A_NAME and not initial and low not in NAME_PARTS:
                break
            # A road's prefix before its number ("NCSR 1563", "SR 12", "CR 675", "HWY 16").
            if ROAD_PREFIX.fullmatch(low) and re.match(r"\d", after):
                break
            end, n = m.end() + w.end(), n + 1
        if n:
            out.append(text[pos : m.end()] + "[name left out]")
            pos = end
    return "".join(out) + text[pos:] if out else text


NOT_LAND = re.compile(
    r"\b(water|lake|reservoir|river|pond|right[- ]of[- ]way|r/?o/?w|road|street|highway"
    r"|unplatted)\b",
    re.I,
)
UNNUMBERED_MAX_ACRES = 640  # a square mile


def not_a_parcel(svc: Service, feat: dict, piece: dict) -> bool:
    """A polygon in the parcel layer that isn't anyone's parcel: cadastres map lakes, rivers and
    road rights of way too, with no parcel number. Without a number, one that is named as water
    or road, or bigger than a square mile, is passed over."""
    info = svc.read(feat.get("properties") or {})
    if info.get("parcel_id") and str(info["parcel_id"]).strip():
        return False
    words = " ".join(str(info.get(k) or "") for k in ("legal", "land_use"))
    return bool(NOT_LAND.search(words)) or piece["net_m2"] / M2_PER_ACRE > UNNUMBERED_MAX_ACRES


def record_from(svc: Service, feat: dict, piece: dict, dist: float) -> ParcelRecord:
    """A parcel record from one service's feature and its picked polygon (pick_polygon),
    `dist` metres from the point asked about (0 when the point is inside it)."""
    info = svc.read(feat.get("properties") or {})
    us = svc.country == "US"
    notes = [
        "The county's mapped outline, for planning: not a survey. Check corners and "
        "easements on the recorded plat or with a surveyor."
        if us
        else "The cadastre's mapped outline, for planning: not a survey. Check corners, "
        "rights of way and easements with the land registry or a surveyor."
    ]
    if dist > 0:
        notes.append(
            f"The point was {dist:.0f} m outside any parcel (an address point often "
            "sits on the road); this is the nearest one: check it's the right parcel."
        )
    if piece["holes"]:
        notes.append(
            f"It has {piece['holes']} hole(s), other parcels inside it; the outline "
            "here doesn't cut them out, and the mapped acres are net of them."
        )
    mapped = piece["net_m2"] / M2_PER_ACRE
    if info.get("acres") and abs(info["acres"] - mapped) > 0.1 * max(info["acres"], mapped):
        notes.append(
            f"The {'assessor' if us else 'register'}'s {info['acres']:g} acres and the "
            f"mapped {mapped:.2f} differ by more than 10%: the record may count land "
            "elsewhere, or the map is off."
        )
    if piece["other_pieces"]:
        notes.append(
            f"It has {piece['other_pieces']} more separate piece(s) "
            f"({piece['other_m2'] / M2_PER_ACRE:.2f} acres) not drawn here."
        )
    return ParcelRecord(
        ring=piece["ring"],
        parcel_id=str(info["parcel_id"]).strip() if info.get("parcel_id") else None,
        county=info.get("county"),
        state=info.get("state") or svc.state,
        country=svc.country,
        # The roll's own precision (to 0.00001 acre), not a float's tail.
        acres_assessor=round(info["acres"], 5) if info.get("acres") is not None else None,
        acres_mapped=round(piece["net_m2"] / M2_PER_ACRE, 2),
        legal=without_names(info.get("legal")),
        zoning=info.get("zoning"),
        land_use=info.get("land_use"),
        record_url=info.get("record_url"),
        source=svc.name,
        retrieved_at=now_iso(),
        note=" ".join(notes),
    )


async def parcel_at(
    client: httpx.AsyncClient, data_dir: Path, lat: float, lon: float
) -> ParcelRecord | None:
    """The parcel under the point from the first public service covering it; None when no
    service covers it or it has no parcel there. Cached per point (to ~1 m)."""
    services = services_at(lat, lon)
    if not services:
        return None
    key = hashlib.sha1(f"v8|{lat:.5f}|{lon:.5f}".encode()).hexdigest()[:16]
    path = data_dir / "parcels" / f"{key}.json"
    if path.exists():
        cached = json.loads(path.read_text(encoding="utf-8"))
        age_days = (time.time() - path.stat().st_mtime) / 86400
        # Parcels split and merge: a found parcel is kept 30 days, a miss 7.
        if age_days < (FOUND_TTL_DAYS if cached else MISS_TTL_DAYS):
            return ParcelRecord.model_validate(cached) if cached else None
    found: ParcelRecord | None = None
    # An exact hit in any service first, then the nearest within NEAR_M: where boxes overlap
    # along a border, the next state's parcel 40 m away mustn't beat this state's own.
    for near in (0, NEAR_M):
        # Boxes overlap (the Northeast's states, a country and its neighbour), so every service
        # covering the point is asked at once; the first in SERVICES order with a parcel wins.
        answers = await asyncio.gather(
            *((svc.query or arcgis_features)(client, svc, lat, lon, near) for svc in services),
            return_exceptions=True,
        )
        failed = [a for a in answers if isinstance(a, BaseException)]
        for svc, feats in zip(services, answers, strict=True):
            if isinstance(feats, BaseException):
                continue
            options = []
            for feat in feats:
                piece = pick_polygon(feat.get("geometry"))
                if piece and not not_a_parcel(svc, feat, piece):
                    options.append((_distance_m(piece["ring"], lat, lon), piece, feat))
            if not options:
                continue
            dist, piece, feat = min(options, key=lambda o: o[0])
            found = record_from(svc, feat, piece, dist)
            break
        if found:
            break
        if failed:
            # No parcel from the services that answered, and one didn't: not a "no parcel
            # here" (that's cached for a week), but an error.
            err = failed[0]
            if isinstance(err, (AdapterError, httpx.HTTPError)):
                raise err
            raise AdapterError(f"A parcel service failed: {err!r}"[:300]) from err
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(found.model_dump_json() if found else "null", encoding="utf-8")
    return found


# More US counties (app/county_parcels.py) and the national and state cadastres abroad
# (app/cadastres.py) build on the helpers above and add their services to SERVICES, so they're
# imported last (whichever module is imported first).
import app.county_parcels  # noqa: E402, F401, I001
import app.cadastres  # noqa: E402, F401
