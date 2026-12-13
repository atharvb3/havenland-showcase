"""County parcel layers in states without an open statewide one: mostly the rural West, where
people buy land to build off the grid (Arizona, California, Oregon, Alaska, New Mexico, Nevada),
and a few others with an open county layer (Black Hills SD, Upper Peninsula MI, northern-tier
PA, north and south Georgia, western Oklahoma). Since 2026-10-30 also most of Oregon (27
counties, and OWRD's 13-county view as a fallback), 18 Missouri counties and the Lake of the
Ozarks, counties, parishes or towns in Alabama, South Carolina, Illinois, Iowa, Kansas,
Kentucky, Louisiana and Rhode Island, and the District of Columbia. Since 2026-11-07 also nine
more Missouri counties, 34 rural Illinois counties and six more Kansas counties (DASC).

Each is a county's own public ArcGIS layer (no key), verified live (2026-10-26, and 2026-10-30
for the second set) at the point in tests/test_county_parcels.py. Acres are the assessor's or
the deed's; a layer with only GIS-computed acres reads them as unknown, and the mapped acres
stand. Left out on purpose: Mat-Su Borough AK (its copyright terms bar passing the data on),
Nevada's statewide layer (its terms forbid sharing it), Lancaster County PA (no redistribution),
Taos County NM (stale since 2023, and its record links carry owner ids), Madison County IL (sold
under a data agreement), McHenry County IL (shared with governments and non-profits only),
Scott County IA ("for your personal use"), Linn IA, Peoria, Whiteside and Jo Daviess IL, Boone
KY, Wyandotte KS and Elmore AL (each bars redistribution or limits use), and Wallowa County OR
(no parcel number). About 70 Missouri counties sit on one vendor's token-only servers.
Some counties re-publish under a dated name each year (Apache AZ, Union GA, Anderson SC, Coos
OR): when one moves, its service answers an error and the lookup says so.
"""

import dataclasses
import re

import httpx

from app.adapters.base import AdapterError, check, json_of
from app.parcels import (
    ARCGIS_PARAMS,
    SERVICES,
    Service,
    _lot_acres,
    _num,
    _text,
    _title,
    _url,
)


def _s(v) -> str | None:
    v = " ".join(str(v if v is not None else "").split())
    return v or None


def _trs(t, r, s) -> str | None:
    """Township, range, section, where the record has them."""
    parts = [
        f"T{_s(t)}" if _s(t) else "",
        f"R{_s(r)}" if _s(r) else "",
        f"S{_s(s)}" if _s(s) else "",
    ]
    return " ".join(p for p in parts if p) or None


def _twp(t, td, r, rd, sec=None) -> str | None:
    """Township and range with their directions ("T8S R42E"), and the section where the map is
    one (0: the whole township's map)."""
    if not _s(t) or not _s(r):
        return None
    out = f"T{_s(t)}{_s(td) or ''} R{_s(r)}{_s(rd) or ''}"
    return f"{out} S{_s(sec)}" if _s(sec) and _s(sec) not in ("0", "00") else out


def _lot(v) -> str | None:
    return f"taxlot {_s(v).lstrip('0') or '0'}" if _s(v) else None


def _map(v) -> str | None:
    return f"map {_s(v)}" if _s(v) else None


def _ormap_legal(a: dict) -> str | None:
    """The legal pieces an ORMAP taxlot layer carries: township, range, section, taxlot."""
    return _text(
        _twp(
            a.get("Town"), a.get("TownDir"), a.get("Range"), a.get("RangeDir"), a.get("SecNumber")
        ),
        _lot(a.get("Taxlot")),
    )


async def _native_sr(client: httpx.AsyncClient, svc: Service, lat: float, lon: float, near: float):
    """For a layer that refuses outSR=4326 with GeoJSON yet answers GeoJSON in WGS84 without it
    (Linn County's): the usual query, less outSR."""
    params = {k: v for k, v in ARCGIS_PARAMS.items() if k != "outSR"}
    q = {"geometry": f"{lon:.6f},{lat:.6f}", **params}
    if near:
        q |= {"distance": str(near), "units": "esriSRUnit_Meter"}
    data = json_of(check(await client.get(svc.url, params=q, timeout=30), svc.name), svc.name)
    if isinstance(data, dict) and "error" in data:
        raise AdapterError(f"{svc.name} answered: {str(data['error'])[:200]}")
    return (data.get("features") or []) if isinstance(data, dict) else []


def _acres_in(text) -> float | None:
    """Acres written into a text field: "158.74 AC", "21.95 ACRES, ...", "... Acres 95.7, ..."."""
    t = str(text or "")
    m = re.search(r"(\d+(?:\.\d+)?)\s*AC(?:RES?)?\b", t, re.I) or re.search(
        r"\bACRES?\s+(\d+(?:\.\d+)?)", t, re.I
    )
    return _num(m.group(1)) if m else None


def _before_slashes(text) -> str | None:
    """A legal description cut where a record appends names after a run of slashes."""
    return _s(str(text or "").split("//")[0])


def _roll(pin, acres=None, legal=None, *, zoning=None, url=None):
    """A reader for a layer that keeps the parcel number, the assessor's (or deed) acres and the
    legal description each in one field, under the county's own names: many counties' tax
    software writes the same few (Illinois's as parcel_number, gross_acres and legal, or cut to
    ten letters in a shapefile). `pin` and `acres` may name several fields, tried in order; a
    legal description in lines split by "~" is joined. Nothing else in the record is read, so
    owner, taxpayer and mailing fields never are."""
    pins = (pin,) if isinstance(pin, str) else tuple(pin)
    acre_fields = () if acres is None else (acres,) if isinstance(acres, str) else tuple(acres)

    def read(a: dict) -> dict:
        return {
            "parcel_id": next((v for f in pins if (v := _s(a.get(f)))), None),
            "acres": next((x for f in acre_fields if (x := _num(a.get(f)))), None),
            "legal": _text(*str(a.get(legal) or "").split("~")) if legal else None,
            "zoning": _s(a.get(zoning)) if zoning else None,
            "record_url": _url(a.get(url)) if url else None,
        }

    return read


# Kansas DASC's ORKA layers that hold several counties name each parcel's county by its code.
KS_CODES = {
    "CM": "Comanche",
    "EK": "Elk",
    "CQ": "Chautauqua",
    "GY": "Gray",
    "CN": "Cheyenne",
    "RA": "Rawlins",
    "SH": "Sherman",
    "TH": "Thomas",
}


def _ks_orka(a: dict, roll: bool = True) -> dict:
    """A parcel in a DASC ORKA layer shared by several counties: the county from its code (so a
    parcel by a county line is named for its own county, whichever county's box asked), the
    KSPID, and, where the layer carries the appraiser's roll (`roll`), its acres and legal
    description. Without the roll the acres are unknown: the mapped acres stand."""
    county = KS_CODES.get(_s(a.get("CO_ABBR")) or "")
    return {
        **({"county": county} if county else {}),
        "parcel_id": _s(a.get("KSPID")),
        "acres": _num(a.get("ACRES")) if roll else None,
        "legal": _text(_s(a.get("LEGALDESCRIPTION"))) if roll else None,
        "zoning": None,
    }


def county(name: str, covers: str, state: str, url: str, bbox, county_name: str, read) -> Service:
    """A county's layer: every parcel in it is in that county."""
    return Service(
        name=name,
        covers=covers,
        state=state,
        url=url,
        bbox=bbox,
        read=lambda a: {"county": county_name, **read(a)},
    )


COUNTIES = [
    # Arizona (Yavapai is in app/parcels.py).
    county(
        "Mohave County Assessor parcels (Mohave County IT GIS)",
        "Mohave County, AZ",
        "AZ",
        "https://mcgis.mohave.gov/arcgis/rest/services/PARCELS/MapServer/14/query",
        (-114.74, 34.21, -112.53, 37.00),
        "Mohave",
        lambda a: {
            "parcel_id": _s(a.get("TAXPIN")) or _s(a.get("PARCEL")),
            "acres": _lot_acres(a.get("PARCEL_SIZE"), a.get("UNIT_TYPE")),
            "legal": _text(_s(a.get("LEGAL_DESCRIPTION"))),
            "zoning": None,
            "land_use": _title(_s(a.get("CLASS_CODE"))),
        },
    ),
    county(
        "Cochise County parcels with tax information (Cochise County GIS)",
        "Cochise County, AZ",
        "AZ",
        "https://services6.arcgis.com/Yxem0VOcqSy8T6TE/arcgis/rest/services/Cad_Parcel_TaxInfo/FeatureServer/0/query",
        (-110.47, 31.33, -109.04, 32.43),
        "Cochise",
        lambda a: {
            "parcel_id": _s(a.get("apn")),
            "acres": _num(a.get("parcel_size")),  # the assessor's; `acres` is the outline's
            "legal": _text(_s(a.get("legal_text"))),
            "zoning": None,
            "land_use": _title(_s(a.get("accttype"))),
        },
    ),
    county(
        # CC BY 4.0. Its Acreage field isn't reliable (1 on a 639-acre parcel), so it's unread.
        "Navajo County parcels (Navajo County IT GIS; CC BY 4.0)",
        "Navajo County, AZ",
        "AZ",
        "https://services.arcgis.com/cghC2lEIpJ2TRrs5/arcgis/rest/services/Parcels/FeatureServer/0/query",
        (-110.75, 34.10, -109.84, 35.43),
        "Navajo",
        lambda a: {
            "parcel_id": _s(a.get("APN")),
            "acres": None,
            "legal": _text(_s(a.get("Legal"))),
            "zoning": _s(a.get("Zoning")),
            "land_use": _title(_s(a.get("AccountType"))),
            "record_url": _url(a.get("ParcelDetailPath")),
        },
    ),
    county(
        "Coconino County parcels, open data (Coconino County GIS)",
        "Coconino County, AZ",
        "AZ",
        "https://services1.arcgis.com/Rlvx5g8pKeK13apH/arcgis/rest/services/Coconino_County_Parcels_Open_Data/FeatureServer/0/query",
        (-113.33, 34.32, -110.72, 37.00),
        "Coconino",
        lambda a: {"parcel_id": _s(a.get("APN")), "acres": None, "legal": None, "zoning": None},
    ),
    county(
        # Re-published under a dated name (Parcel8252025: August 2025); taxed land only.
        "Apache County parcels (Apache County, August 2025)",
        "Apache County, AZ",
        "AZ",
        "https://services8.arcgis.com/KyZIQDOsXnGaTxj2/arcgis/rest/services/Parcel8252025/FeatureServer/0/query",
        (-109.87, 33.74, -109.02, 35.71),
        "Apache",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_NUM")),
            "acres": None,  # SIZE has no unit given
            "legal": None,
            "zoning": None,
        },
    ),
    # California.
    county(
        "Nevada County parcels and property characteristics (Nevada County GIS)",
        "Nevada County, CA",
        "CA",
        "https://maps.nevadacountyca.gov/arcgis/rest/services/web_public/parcel_address_sdevw/MapServer/1/query",
        (-121.28, 39.01, -120.00, 39.53),
        "Nevada",
        lambda a: {
            "parcel_id": _s(a.get("APN")),
            "acres": _num(a.get("Acreage")),
            "legal": _text(
                _s(a.get("LegalDescription")),
                f"General plan {a['GPDES']}" if _s(a.get("GPDES")) else None,
            ),
            "zoning": _s(a.get("ZONING")),
            "record_url": _url(a.get("REPORT_URL")),
        },
    ),
    county(
        "Humboldt County parcels (Humboldt County GIS)",
        "Humboldt County, CA",
        "CA",
        "https://cty-gis-web.co.humboldt.ca.us/server/rest/services/Parcels/Parcels/MapServer/0/query",
        (-124.41, 40.00, -123.41, 41.47),
        "Humboldt",
        lambda a: {
            "parcel_id": _s(a.get("APN_12")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(
                f"General plan {a['GEN_PLAN']}" if _s(a.get("GEN_PLAN")) else None,
                _trs(a.get("TOWNSHIP"), a.get("RANGE"), a.get("SECTION")),
            ),
            "zoning": _s(a.get("ZONING")),
            "land_use": _s(a.get("DESCRIPTIO")),
        },
    ),
    county(
        "Mendocino County parcels, public (Mendocino County Information Services, GIS)",
        "Mendocino County, CA",
        "CA",
        "https://services5.arcgis.com/8y4r60VTvWj2wnDH/arcgis/rest/services/Parcels_Public_/FeatureServer/0/query",
        (-124.02, 38.75, -122.82, 40.02),
        "Mendocino",
        lambda a: {
            "parcel_id": _s(a.get("APN")),
            "acres": _num(a.get("ACRES")),  # 0 on many parcels: unknown
            "legal": _text(f"General plan {a['GEN_PLAN']}" if _s(a.get("GEN_PLAN")) else None),
            "zoning": None,
        },
    ),
    county(
        "Siskiyou County parcels, public (Siskiyou County GIS)",
        "Siskiyou County, CA",
        "CA",
        "https://services3.arcgis.com/JmPiYilyU1x5zuxM/arcgis/rest/services/Siskiyou_Parcels_Public/FeatureServer/0/query",
        (-123.73, 40.98, -121.44, 42.01),
        "Siskiyou",
        lambda a: {
            "parcel_id": _s(a.get("APN")),
            "acres": _num(a.get("Acres")),
            "legal": _text(
                _trs(a.get("Township"), a.get("Range"), a.get("Section")),
                "Williamson Act preserve" if _s(a.get("AgPreserve")) == "Yes" else None,
                "timber preserve" if _s(a.get("TimberPreserve")) == "Yes" else None,
            ),
            "zoning": _s(a.get("Zoning1")),
        },
    ),
    county(
        "Placer County parcels, public view (Placer County)",
        "Placer County, CA",
        "CA",
        "https://services9.arcgis.com/NENkjkswKTzMfG3A/arcgis/rest/services/County_Parcels_-_Public_View/FeatureServer/0/query",
        (-121.48, 38.70, -120.00, 39.33),
        "Placer",
        lambda a: {
            "parcel_id": _s(a.get("Apn")),
            "acres": _num(a.get("Acres")),  # the assessor's; GisAcres is the outline's
            "legal": None,
            "zoning": None,
            "record_url": _url(a.get("Assessment")),
        },
    ),
    county(
        "El Dorado County parcels, public view (County of El Dorado)",
        "El Dorado County, CA",
        "CA",
        "https://see-eldorado.edcgov.us/arcgis/rest/services/Parcels_Public_View/FeatureServer/0/query",
        (-121.15, 38.50, -119.88, 39.07),
        "El Dorado",
        lambda a: {
            "parcel_id": _s(a.get("PRCL_ID")),
            "acres": _num(a.get("ACREAGE")),
            "legal": _text(_s(a.get("LEGAL_DESCR")), _title(_s(a.get("SUBDIV_LIT")))),
            "zoning": None,
            "land_use": _title(_s(a.get("USE_CD_LITPRI"))),
        },
    ),
    county(
        "Shasta County parcels and land use (Shasta County)",
        "Shasta County, CA",
        "CA",
        "https://services2.arcgis.com/22p1CUjMjjRWlw6O/arcgis/rest/services/ParcelsLandUse/FeatureServer/0/query",
        (-123.07, 40.29, -121.32, 41.19),
        "Shasta",
        lambda a: {
            "parcel_id": _s(a.get("APN_Dash")) or _s(a.get("APN")),
            "acres": _num(_s(a.get("Recorded_Acres"))),
            "legal": None,
            "zoning": None,
            "land_use": _title(_s(a.get("LandUseDescription"))),
        },
    ),
    # Oregon: no queryable statewide layer (ORMAP's is token-only, ODF's display-only).
    county(
        "Josephine County taxlots (Josephine County GIS)",
        "Josephine County, OR",
        "OR",
        "https://services3.arcgis.com/qwqIu50nUr6wRrbz/arcgis/rest/services/JoCo_Taxlot/FeatureServer/0/query",
        (-124.04, 42.00, -123.23, 42.78),
        "Josephine",
        lambda a: {
            "parcel_id": _s(a.get("MapNum")),
            "acres": _num(a.get("LEGAL_ACRE")) or _num(a.get("ACREAGE")),
            "legal": _text(
                _trs(a.get("TWN"), a.get("RNG"), a.get("SEC")),
                f"taxlot {a['TAXLOT']}" if _s(a.get("TAXLOT")) else None,
            ),
            "zoning": _s(a.get("Zone")),
        },
    ),
    county(
        "Klamath County taxlots (Klamath County GIS Department)",
        "Klamath County, OR",
        "OR",
        "https://services.arcgis.com/H6Mh1bySxR4oHx6x/arcgis/rest/services/KC_Taxlots/FeatureServer/1/query",
        (-122.34, 41.98, -120.88, 43.62),
        "Klamath",
        lambda a: {
            "parcel_id": _s(a.get("MTL")),
            "acres": _num(a.get("VALUATION_ACRES")) or _num(a.get("ACREAGE")),
            "legal": _text(_s(a.get("LEGAL")), _title(_s(a.get("SUBDIVISION")))),
            "zoning": _s(a.get("Zone_")),
            "land_use": _title(_s(a.get("PCLSD"))),
            "record_url": _url(a.get("HelionLink")),
        },
    ),
    # Oregon counties (OWRD's 13-county view below fills gaps).
    county(
        "Jackson County taxlots (Jackson County GIS)",
        "Jackson County, OR",
        "OR",
        "https://jcportal.jacksoncountyor.gov/server/rest/services/Property/Taxlots2/FeatureServer/1/query",
        (-123.24, 42.0, -122.28, 43.0),
        "Jackson",
        lambda a: {
            "parcel_id": _s(a.get("MAPTAXLOT")),
            "acres": _num(a.get("ACREAGE")),
            "legal": _text(
                _twp(a.get("TOWNSHIP"), "S", a.get("RANGE"), None, a.get("SECTION")),
                _lot(a.get("TAXLOT")),
            ),
            "zoning": _s(a.get("ZONECLASS")),
        },
    ),
    county(
        "Deschutes County taxlots (Deschutes County GIS)",
        "Deschutes County, OR",
        "OR",
        "https://services1.arcgis.com/znO8Hz1SuVVohYhZ/arcgis/rest/services/Taxlots/FeatureServer/0/query",
        (-122.01, 43.61, -119.89, 44.4),
        "Deschutes",
        lambda a: {
            "parcel_id": _s(a.get("TAXLOT")),
            "acres": None,  # no acreage field: the mapped acres stand
            "legal": _text(
                _twp(a.get("TOWNSHIP"), "S", a.get("RANGE"), "E", a.get("SECTION")),
                _lot(a.get("PARCEL")),
            ),
            "zoning": None,
            "record_url": _url(a.get("DIAL")),
        },
    ),
    county(
        "Crook County taxlots (Crook County GIS, open data)",
        "Crook County, OR",
        "OR",
        "https://gis.crookcountyor.gov/server/rest/services/OpenData/TaxlotandTables/MapServer/0/query",
        (-121.11, 43.69, -119.65, 44.57),
        "Crook",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _map(a.get("MapNumber")),
            "zoning": None,
        },
    ),
    county(
        "Lane County public taxlots (Lane Council of Governments, LGDC)",
        "Lane County, OR",
        "OR",
        "https://services3.arcgis.com/NbWCmkRTtvyr63CT/arcgis/rest/services/Taxlot__Public/FeatureServer/0/query",
        (-124.23, 43.43, -121.76, 44.3),
        "Lane",
        lambda a: {
            "parcel_id": _s(a.get("maptaxlot")),
            "acres": _num(a.get("legal_area_acres")),
            "legal": _text(_map(a.get("taxmap_number")), _lot(a.get("taxlot"))),
            "zoning": _s(a.get("base_zone_code")),
            "land_use": _s(a.get("general_land_use_name")),
        },
    ),
    county(
        "Douglas County ORMAP taxlots (Douglas County GIS)",
        "Douglas County, OR",
        "OR",
        "https://gis.co.douglas.or.us/server/rest/services/Parcel/ORMAP_Parcels/MapServer/2/query",
        (-124.3, 42.69, -121.97, 43.95),
        "Douglas",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _ormap_legal(a),
            "zoning": None,
            "record_url": _url(a.get("REFLink")),
        },
    ),
    county(
        "Coos County taxlots (Coos County GIS online map)",
        "Coos County, OR",
        "OR",
        "https://services.arcgis.com/or6I5QjRIBzpPc8G/arcgis/rest/services/GIS_Online_February_2026/FeatureServer/4/query",
        (-124.56, 42.66, -123.7, 43.62),
        "Coos",
        lambda a: {
            "parcel_id": _s(a.get("TLID")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(_map(a.get("Map_No")), _lot(a.get("Parcel_No"))),
            "zoning": _s(a.get("PLAN_ZONE")),
        },
    ),
    county(
        "Curry County taxlots (Curry County, RLID map service)",
        "Curry County, OR",
        "OR",
        "https://gateway.maps.rlid.org/maps1/rest/services/Curry/GeneralMap/MapServer/20/query",
        (-124.71, 41.99, -123.71, 42.96),
        "Curry",
        lambda a: {
            "parcel_id": _s(str(a.get("CurryTaxlots_MapTaxlot") or "").replace(" ", "")),
            "acres": None,  # given per tax account (a taxlot can carry several), not per taxlot
            "legal": _text(
                _map(a.get("CurryTaxlots_MapNumber")), _lot(a.get("CurryTaxlots_Taxlot"))
            ),
            "zoning": None,
        },
    ),
    county(
        "Lake County taxlots (Lake County, hosted by Harney County GIS)",
        "Lake County, OR",
        "OR",
        "https://services3.arcgis.com/e3KSI9Py4B7m3xu6/arcgis/rest/services/Lake01_TL_Addresspoints/FeatureServer/1/query",
        (-121.36, 41.99, -119.35, 43.62),
        "Lake",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _ormap_legal(a),
            "zoning": None,
            "land_use": _title(_s(a.get("PrpClsDsc"))),
        },
    ),
    county(
        "Harney County taxlots (Harney County GIS)",
        "Harney County, OR",
        "OR",
        "https://services3.arcgis.com/e3KSI9Py4B7m3xu6/arcgis/rest/services/02_arcgis_online_Address_and_Tax_Lots_1/FeatureServer/1/query",
        (-119.95, 41.99, -118.19, 44.05),
        "Harney",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _text(_map(a.get("MapNumber")), _lot(a.get("Taxlot"))),
            "zoning": None,
        },
    ),
    county(
        "Malheur County taxlots (Malheur County GIS portal)",
        "Malheur County, OR",
        "OR",
        "https://services5.arcgis.com/ZfBm5CKxbEBYLP3J/arcgis/rest/services/County_GIS_Portal_WFL1/FeatureServer/16/query",
        (-118.24, 41.99, -116.89, 44.45),
        "Malheur",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TOTACRE")),
            "legal": _text(_map(a.get("MapNumber")), _lot(a.get("Taxlot"))),
            "zoning": _s(a.get("ZONING")),
        },
    ),
    county(
        "Wheeler County taxlots (Wheeler County, hosted by Harney County GIS)",
        "Wheeler County, OR",
        "OR",
        "https://services3.arcgis.com/e3KSI9Py4B7m3xu6/arcgis/rest/services/Wheeler01_TL/FeatureServer/0/query",
        (-120.5, 44.3, -119.65, 45.07),
        "Wheeler",
        lambda a: {
            "parcel_id": _s(a.get("MAPTAXLOT")),
            "acres": _num(a.get("TAXLOTACRE")),
            "legal": _text(
                _twp(a.get("TOWNSHIP"), "S", a.get("RANGE"), "E", a.get("SECTION")),
                _lot(a.get("TAXLOT")),
            ),
            "zoning": None,
        },
    ),
    county(
        "Gilliam County taxlots (Gilliam County, hosted by Harney County GIS)",
        "Gilliam County, OR",
        "OR",
        "https://services3.arcgis.com/e3KSI9Py4B7m3xu6/arcgis/rest/services/Gilliam01_TL/FeatureServer/6/query",
        (-120.66, 45.06, -119.76, 45.82),
        "Gilliam",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _text(_map(a.get("MapNumber")), _lot(a.get("Taxlot"))),
            "zoning": None,
        },
    ),
    county(
        "Union County tax accounts and lots (Union County GIS)",
        "Union County, OR",
        "OR",
        "https://services8.arcgis.com/2u6YTNFrXNL3rusb/arcgis/rest/services/UC_Accounts/FeatureServer/0/query",
        (-118.7, 44.95, -117.26, 45.87),
        "Union",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxLot")),
            "acres": _num(a.get("LAND_SIZE_")),
            "legal": None,
            "zoning": _s(a.get("ZONE")),
        },
    ),
    county(
        "Baker County taxlots (Baker County Assessor)",
        "Baker County, OR",
        "OR",
        "https://services3.arcgis.com/QNL6ESLaMOiSE2DQ/arcgis/rest/services/Baker_County_Oregon_Taxlot_Shapefile/FeatureServer/0/query",
        (-118.52, 44.25, -116.78, 45.09),
        "Baker",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _ormap_legal(a),
            "zoning": None,
        },
    ),
    dataclasses.replace(
        county(
            "Linn County public taxlots (Linn County Assessor)",
            "Linn County, OR",
            "OR",
            "https://gis.co.linn.or.us/public/rest/services/AssessmentTax/pub_taxlots_web/MapServer/0/query",
            (-123.27, 44.2, -121.79, 44.8),
            "Linn",
            lambda a: {
                "parcel_id": _s(a.get("PIN")),
                "acres": _num(a.get("TaxlotAcre")) or _num(a.get("ACRES")),
                "legal": None,
                "zoning": _s(a.get("ZONING")),
            },
        ),
        query=_native_sr,  # it refuses outSR=4326 with GeoJSON
    ),
    county(
        "Marion County parcels, open data view (Marion County GIS)",
        "Marion County, OR",
        "OR",
        "https://services1.arcgis.com/sYGZnQPdJ0azuLyn/arcgis/rest/services/Parcels_OpenDataView/FeatureServer/0/query",
        (-123.19, 44.68, -121.73, 45.29),
        "Marion",
        lambda a: {
            "parcel_id": _s(a.get("TAXLOT")),
            "acres": _num(a.get("ACRES")),
            "legal": None,
            "zoning": _s(a.get("ZONECODE")),
            "record_url": _url(a.get("REFLINK")),
        },
    ),
    county(
        "Polk County taxlots and accounts (Polk County GIS)",
        "Polk County, OR",
        "OR",
        "https://maps.co.polk.or.us/arcserv2/rest/services/Klop_core/Acct_35/FeatureServer/0/query",
        (-123.73, 44.71, -123.03, 45.08),
        "Polk",
        lambda a: {
            "parcel_id": _s(a.get("TaxlotTemp_ORTaxlot")),
            "acres": _num(a.get("TaxlotTemp_TaxlotAcre")),
            "legal": _text(_map(a.get("TaxlotTemp_MapNumber")), _lot(a.get("TaxlotTemp_TAXLOT"))),
            "zoning": None,
            "land_use": _title(_s(a.get("AcctTable_PrpClsDsc"))),
        },
    ),
    county(
        "Yamhill County taxlots (Yamhill County GIS)",
        "Yamhill County, OR",
        "OR",
        "https://services6.arcgis.com/toubSXwoan3LMhOW/arcgis/rest/services/AT_Taxlots/FeatureServer/1/query",
        (-123.79, 45.07, -122.84, 45.44),
        "Yamhill",
        lambda a: {
            "parcel_id": _s(a.get("maptaxlot")),
            "acres": _num(a.get("parcel_acres")),
            "legal": _lot(a.get("tl_no")),
            "zoning": _s(a.get("pl_zone")),
        },
    ),
    county(
        "Clackamas County taxlots (Clackamas County GIS, CMap)",
        "Clackamas County, OR",
        "OR",
        "https://services3.arcgis.com/I2eWXOndpF9m8oKC/arcgis/rest/services/Taxlots_CMap/FeatureServer/0/query",
        (-122.87, 44.88, -121.65, 45.47),
        "Clackamas",
        lambda a: {
            "parcel_id": _s(a.get("TLNO")),
            "acres": None,  # MAPACRES is the GIS map's: the mapped acres stand
            "legal": _map(a.get("MAPNUMBER")),
            "zoning": None,
        },
    ),
    county(
        "Hood River County taxlots, public (Hood River County GIS)",
        "Hood River County, OR",
        "OR",
        "https://services7.arcgis.com/xtfQPw7zwSRPkcfN/arcgis/rest/services/Tax_Lot_Parcels_Public/FeatureServer/54/query",
        (-121.93, 45.25, -121.44, 45.73),
        "Hood River",
        lambda a: {
            "parcel_id": _s(a.get("MAPTAXLOT")),
            "acres": _num(a.get("TAXLOT_ACRES")),
            "legal": _text(_map(a.get("MAPNUMBER")), _lot(a.get("TAXLOT"))),
            "zoning": None,
        },
    ),
    county(
        "Wasco County taxlots (Wasco County GIS and Assessor)",
        "Wasco County, OR",
        "OR",
        "https://public.co.wasco.or.us/gisserver/rest/services/Taxlots/MapServer/0/query",
        (-121.81, 44.82, -120.37, 45.71),
        "Wasco",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": None,  # only GIS-computed acres: the mapped acres stand
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Morrow County taxlots without ownership (Morrow County GIS)",
        "Morrow County, OR",
        "OR",
        "https://services6.arcgis.com/MQGnkVpUbcAxMorv/arcgis/rest/services/Taxlots_wo_Ownership/FeatureServer/18/query",
        (-120.01, 44.99, -119.14, 45.93),
        "Morrow",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),
            "legal": _ormap_legal(a),
            "zoning": None,
        },
    ),
    county(
        "Tillamook County taxlots (Tillamook County GIS)",
        "Tillamook County, OR",
        "OR",
        "https://services3.arcgis.com/JnnlTIrcZLzs7d68/arcgis/rest/services/Taxlots/FeatureServer/0/query",
        (-124.09, 45.04, -123.29, 45.79),
        "Tillamook",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": _num(a.get("TaxlotAcre")),  # often 0 here: unknown, the mapped acres stand
            "legal": _lot(a.get("Taxlot")),
            "zoning": None,
        },
    ),
    county(
        "Clatsop County taxlots (Clatsop County GIS)",
        "Clatsop County, OR",
        "OR",
        "https://delta.co.clatsop.or.us/server/rest/services/Taxlots/FeatureServer/1/query",
        (-124.16, 45.77, -123.35, 46.3),
        "Clatsop",
        lambda a: {
            "parcel_id": _s(a.get("TAXLOTKEY")),
            "acres": None,  # no acreage field
            "legal": _text(_map(a.get("MAPNUM")), _lot(a.get("Taxlot"))),
            "zoning": None,
        },
    ),
    county(
        "Columbia County taxlots (Columbia County GIS)",
        "Columbia County, OR",
        "OR",
        "https://gis.columbiacountymaps.com/server/rest/services/TaxlotWb/FeatureServer/0/query",
        (-123.37, 45.72, -122.76, 46.19),
        "Columbia",
        lambda a: {
            "parcel_id": _s(a.get("MAP_TAX")),
            "acres": _num(a.get("ACRES")),
            "legal": _map(a.get("MAPNUM")),
            "zoning": None,
        },
    ),
    county(
        "Umatilla County tax lots (Umatilla County GIS)",
        "Umatilla County, OR",
        "OR",
        "https://services3.arcgis.com/tNPgIZWOB0Efvm0g/arcgis/rest/services/Tax_Lots/FeatureServer/0/query",
        (-119.44, 44.99, -117.97, 46.01),
        "Umatilla",
        lambda a: {
            "parcel_id": _s(a.get("map_tax")) or _s(a.get("TLID")),
            "acres": _num(a.get("SUM_OF_ACR")),
            "legal": _text(_map(a.get("MAP")), _lot(a.get("Taxlot"))),
            "zoning": None,
        },
    ),
    county(
        "Sherman County taxlots, 2025 (via ODFW, merged by Oregon State University WHCMP)",
        "Sherman County, OR",
        "OR",
        "https://services1.arcgis.com/CD5mKowwN6nIaqd8/arcgis/rest/services/WHCMP_all_taxlots_2025_webVT/FeatureServer/136/query",
        (-121.04, 45.08, -120.35, 45.74),
        "Sherman",
        lambda a: {
            "parcel_id": _s(a.get("MapTaxlot")),
            "acres": None,  # GIS-computed only
            "legal": None,
            "zoning": None,
        },
    ),
    # Alaska (boroughs).
    county(
        "Kenai Peninsula Borough parcels, redacted view (Kenai Peninsula Borough)",
        "Kenai Peninsula Borough, AK",
        "AK",
        "https://services.arcgis.com/ba4DH9pIcqkXJVfl/arcgis/rest/services/Redacted_Parcels_view/FeatureServer/0/query",
        (-155.09, 58.62, -148.50, 61.46),
        "Kenai Peninsula Borough",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_ID")),
            "acres": _num(a.get("ACREAGE")),
            "legal": _text(_s(a.get("LEGAL")), _s(a.get("SUBNAME"))),
            "zoning": None,
            "land_use": _s(a.get("USE_TYPE_1")),
            "record_url": _url(a.get("PLAT")),
        },
    ),
    county(
        "Fairbanks North Star Borough parcels with tax roll (FNSB Assessing Department)",
        "Fairbanks North Star Borough, AK",
        "AK",
        "https://services.arcgis.com/f4rR7WnIfGBdVYFd/arcgis/rest/services/FNSB_Parcels_with_Taxroll_Information/FeatureServer/0/query",
        (-148.73, 64.24, -143.85, 65.45),
        "Fairbanks North Star Borough",
        lambda a: {
            "parcel_id": _s(a.get("PAN")),
            # The recorded plat's or deed's area, in the units it names.
            "acres": _lot_acres(a.get("LRM_GEOM_DOC_AREA"), a.get("LRM_GEOM_DOC_UNITS")),
            "legal": _text(
                _title(_s(a.get("PARCEL_SUB"))),
                f"Lot {a['PARCEL_LOT']}" if _s(a.get("PARCEL_LOT")) else None,
                f"Block {a['PARCEL_BLOCK']}" if _s(a.get("PARCEL_BLOCK")) else None,
            ),
            "zoning": None,
            "land_use": _s(a.get("Assessing_Primary_Use")),
        },
    ),
    # New Mexico.
    county(
        "Valencia County parcels (Valencia County)",
        "Valencia County, NM",
        "NM",
        "https://arcgisce2.co.valencia.nm.us/arcgis/rest/services/OnlineMap/MapServer/0/query",
        (-107.20, 34.44, -106.41, 34.96),
        "Valencia",
        lambda a: {
            "parcel_id": _s(a.get("UPC")),
            "acres": None,  # no acreage field
            "legal": _text(_s(a.get("LegalSumma"))),
            "zoning": None,
        },
    ),
    county(
        "Luna County land parcels (Luna County)",
        "Luna County, NM",
        "NM",
        "https://services2.arcgis.com/K9P1N7Y1EilGjehZ/arcgis/rest/services/LandParcels/FeatureServer/0/query",
        (-108.23, 31.78, -107.30, 32.61),
        "Luna",
        lambda a: {
            "parcel_id": _s(a.get("upc")),
            "acres": None,
            "legal": _text(
                _title(_s(a.get("GSCSBD"))),
                *(
                    f"{_title(_s(a.get(f'GSCTY{i}')))} {_s(a.get(f'GSTY{i}'))}"
                    for i in (2, 3, 4)
                    if _s(a.get(f"GSCTY{i}")) and _s(a.get(f"GSTY{i}"))
                ),
            ),
            "zoning": None,
        },
    ),
    # Nevada (the statewide layer's terms forbid sharing; Washoe's own allows use, not resale).
    county(
        "Washoe County Assessor parcels, nightly open data (Washoe County)",
        "Washoe County, NV",
        "NV",
        "https://services.arcgis.com/iCGWaR7ZHc5saRIl/arcgis/rest/services/Nightly_OpenData_Update/FeatureServer/1/query",
        (-120.01, 39.17, -119.17, 42.00),
        "Washoe",
        lambda a: {
            "parcel_id": _s(a.get("PIN")) or _s(a.get("APN")),
            "acres": _num(a.get("ACREAGE")),
            "legal": _text(
                _s(a.get("SUBNAME")) if _s(a.get("SUBNAME")) != "Not Available" else None,
                _trs(a.get("TOWNSHIP"), a.get("RANGE"), a.get("SECTION_")),
            ),
            "zoning": _s(a.get("Zoning")),
            "record_url": _url(a.get("MAPLINK")),
        },
    ),
    # Elsewhere, one county each.
    county(
        "Pennington County tax parcels, open data (Pennington County, SD)",
        "Pennington County, SD",
        "SD",
        "https://gis.rcgov.org/server/rest/services/OpenData/TaxParcels/FeatureServer/0/query",
        (-104.056, 43.685, -102.001, 44.514),
        "Pennington",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("Acres")),
            "legal": _text(
                _s(a.get("LegalDescription")),
                _s(a.get("Subdivision")),
                _trs(a.get("TownshipNumber"), a.get("RangeNumber"), a.get("Section")),
            ),
            "zoning": None,
            "land_use": _s(a.get("StateAbstract")),
        },
    ),
    county(
        "Marquette County parcels (Marquette County, MI)",
        "Marquette County, MI",
        "MI",
        "https://services2.arcgis.com/NaUfJymQDv9Piy8n/arcgis/rest/services/MqtParcels/FeatureServer/0/query",
        (-88.118, 45.985, -87.116, 46.966),
        "Marquette",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_ID")),
            "acres": _num(a.get("LEGAL_ACRE")),
            "legal": _text(_s(a.get("LEGAL_DESC"))),
            "zoning": _s(a.get("ZONING")),
        },
    ),
    county(
        "Bradford County parcels (Bradford County Planning and Mapping, via PASDA)",
        "Bradford County, PA",
        "PA",
        "https://mapservices.pasda.psu.edu/server/rest/services/pasda/BradfordCounty/MapServer/5/query",
        (-76.933, 41.540, -76.105, 42.007),
        "Bradford",
        lambda a: {
            "parcel_id": _s(a.get("ParcelJoin")),
            "acres": _num(a.get("ACREAGE")),
            "legal": _text(_s(a.get("MUNIC"))),
            "zoning": None,
        },
    ),
    county(
        # Re-published each year (Union_Webmap_2026).
        "Union County parcels, 2026 (Union County, GA)",
        "Union County, GA",
        "GA",
        "https://services.arcgis.com/ISpzx3B5ZsVA6e1Z/ArcGIS/rest/services/Union_Webmap_2026_WFL1/FeatureServer/1/query",
        (-84.18, 34.64, -83.78, 34.99),
        "Union",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("DEED_ACRE")),
            "legal": _text(_s(a.get("LEGAL_DESC")), _title(_s(a.get("Subdivision")))),
            "zoning": None,
        },
    ),
    county(
        "Atkinson County property information (Southern Georgia Regional Commission)",
        "Atkinson County, GA",
        "GA",
        "https://www.sgrcmaps.com/alma/rest/services/Atkinson/PropertyInformation/MapServer/1/query",
        (-83.14, 31.18, -82.63, 31.42),
        "Atkinson",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_NO")),
            "acres": _num(a.get("TOTALACRES")),
            "legal": _text(_s(a.get("LEGAL_DESC"))),
            "zoning": _s(a.get("ZONING")),
        },
    ),
    county(
        "Beckham County Assessor parcels (Beckham County, OK)",
        "Beckham County, OK",
        "OK",
        "https://services7.arcgis.com/2uPhy8KfHlaAyk3B/arcgis/rest/services/Parcel/FeatureServer/0/query",
        (-100.00, 35.03, -99.36, 35.51),
        "Beckham",
        lambda a: {
            "parcel_id": _s(a.get("parcelid")),
            "acres": _lot_acres(a.get("lotsize"), a.get("sizetype")),
            "legal": _text(_s(a.get("legal"))),
            "zoning": None,
        },
    ),
    # Missouri: no statewide layer, and about 70 counties' vendor (Integrity GIS) needs a
    # token; these publish openly. The Lake of the Ozarks counties are in AMEREN_LAKE below.
    county(
        "Bollinger County Assessor parcels (Bollinger County)",
        "Bollinger County, MO",
        "MO",
        "https://services6.arcgis.com/TyNXxLVlxt6cnCY2/arcgis/rest/services/ownerparcels/FeatureServer/0/query",
        (-90.227, 37.035, -89.856, 37.604),
        "Bollinger",
        lambda a: {
            "parcel_id": _s(a.get("parcel")),
            "acres": _num(a.get("deedacres")),
            "legal": _text(
                _s(a.get("legal1")),
                _s(a.get("legal2")),
                _s(a.get("legal3")),
                _s(a.get("legal4")),
                _twp(a.get("twp"), "N", a.get("rge"), None, a.get("sec")),
            ),
            "zoning": None,
        },
    ),
    county(
        "Taney County parcels (Taney County Regional Sewer District)",
        "Taney County, MO",
        "MO",
        "https://services3.arcgis.com/0sHiTyKr3p44oPQh/arcgis/rest/services/Parcel2/FeatureServer/0/query",
        (-93.32, 36.493, -92.76, 36.822),
        "Taney",
        lambda a: {
            "parcel_id": _s(a.get("uniformparcel_key")) or _s(a.get("PropertyNumber")),
            "acres": _num(a.get("acres")),
            "legal": _text(_s(a.get("legal_desc"))),
            "zoning": None,
        },
    ),
    county(
        "Iron County assessment parcels (SEMO Regional Planning Commission)",
        "Iron County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/Iron_CO/IronCo_Assessment/MapServer/0/query",
        (-91.16, 37.265, -90.53, 37.746),
        "Iron",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("LANDACRES")),
            "legal": _text(_s(a.get("LEGAL"))),
            "zoning": None,
        },
    ),
    county(
        "Madison County assessment parcels (SEMO Regional Planning Commission)",
        "Madison County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/Madison_CO/MadisonCo_Assessment/MapServer/5/query",
        (-90.555, 37.307, -90.134, 37.649),
        "Madison",
        lambda a: {
            "parcel_id": _s(a.get("FormattedP")),
            "acres": _num(a.get("DeedAcres")),
            "legal": _text(_s(a.get("FullLegalD")), _s(a.get("LegalDescr"))),
            "zoning": None,
        },
    ),
    county(
        "Perry County parcels (SEMO Regional Planning Commission)",
        "Perry County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/Perry_CO/PerryCo_PublicBase/MapServer/39/query",
        (-90.152, 37.559, -89.473, 37.911),
        "Perry",
        lambda a: {
            "parcel_id": _s(a.get("Parcel_Number")),
            "acres": _num(a.get("Assessed_Acres")),
            "legal": _text(_s(a.get("Legal"))),
            "zoning": None,
        },
    ),
    county(
        "Scott County assessment parcels (SEMO Regional Planning Commission)",
        "Scott County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/Scott_CO/ScottCo_Assessment/MapServer/0/query",
        (-89.792, 36.854, -89.308, 37.262),
        "Scott",
        lambda a: {
            "parcel_id": _s(a.get("PID")),
            "acres": _num(a.get("GAMA_AC")),  # the assessor's (text); GIS_ACRES is computed
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "St. Francois County parcels (SEMO Regional Planning Commission)",
        "St. Francois County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/StFrancois_CO/StFranCo_PublicBase/MapServer/39/query",
        (-90.652, 37.637, -90.105, 38.081),
        "St. Francois",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_NUMBER")),
            "acres": None,  # only GIS-computed acres (ACRES is text, in square feet)
            "legal": _text(_s(a.get("LEGAL"))),
            "zoning": None,
        },
    ),
    county(
        "Newton County parcels (City of Joplin GIS)",
        "Newton County, MO",
        "MO",
        "https://services1.arcgis.com/5olyYd7fCfTTiVp8/arcgis/rest/services/Newton_Parcels_09_23_2025/FeatureServer/0/query",
        (-94.623, 36.743, -94.054, 37.062),
        "Newton",
        lambda a: {
            "parcel_id": _s(a.get("parcel_no")),
            "acres": _num(a.get("acres")),
            "legal": _text(_s(a.get("leg_des"))),
            "zoning": None,
        },
    ),
    county(
        "Jasper County parcels (Joplin GIS)",
        "Jasper County, MO",
        "MO",
        "https://www.joplingis.org/hosting/rest/services/Hosted/JascoParcels52626_view/FeatureServer/0/query",
        (-94.623, 37.043, -94.047, 37.369),
        "Jasper",
        lambda a: {
            "parcel_id": _s(a.get("pin")),
            "acres": round(x, 2) if (x := _num(a.get("legal_ac"))) else None,
            "legal": _text(_s(a.get("legal_desc"))),
            "zoning": _s(a.get("zoning")),
        },
    ),
    county(
        "Franklin County parcels (Franklin County GIS)",
        "Franklin County, MO",
        "MO",
        "https://services7.arcgis.com/HM4C7tGF5KT34U6h/arcgis/rest/services/FRANKLIN_CO_ARCGIS_ONLINE_2_gdb/FeatureServer/37/query",
        (-91.374, 38.199, -90.727, 38.713),
        "Franklin",
        lambda a: {
            "parcel_id": _s(a.get("PID_NUMBER__MASTER_")),
            "acres": _num(a.get("DEEDED_ACREAGE")),
            "legal": _text(_s(a.get("LEGAL_DESCRIPTION"))),
            "zoning": _s(a.get("GISMaster_dbo_tblOwner_Zoning1")),
        },
    ),
    county(
        "Greene County parcels (City of Springfield GIS)",
        "Greene County, MO",
        "MO",
        "https://maps.springfieldmo.gov/arcgis/rest/services/Maps/MapServices/MapServer/48/query",
        (-93.631, 37.084, -93.056, 37.432),
        "Greene",
        lambda a: {
            "parcel_id": _s(a.get("DPIN")) or _s(a.get("PIN")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(_s(a.get("LEGAL1")), _s(a.get("LEGAL2")), _s(a.get("LEGAL3"))),
            "zoning": _s(a.get("PLAN_ZONING_LU")),
        },
    ),
    county(
        "Boone County Assessor parcels (City of Columbia GIS)",
        "Boone County, MO",
        "MO",
        "https://gis.gocolumbiamo.com/arcgis/rest/services/Energov/Energov_View/MapServer/0/query",
        (-92.575, 38.638, -92.099, 39.254),
        "Boone",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL")),
            "acres": None,  # no acreage field
            "legal": _text(_s(a.get("AS_TRACT_DESCR_DATA1")), _s(a.get("AS_TRACT_DESCR_DATA2"))),
            "zoning": None,
        },
    ),
    county(
        "Clay County parcels (Clay County GIS)",
        "Clay County, MO",
        "MO",
        "https://services7.arcgis.com/3c8lLdmDNevrTlaV/arcgis/rest/services/ClayCountyParcelService/FeatureServer/0/query",
        (-94.612, 39.105, -94.206, 39.461),
        "Clay",
        lambda a: {
            "parcel_id": _s(a.get("parcel_id")),
            "acres": None,  # GIS-computed only
            "legal": _text(_s(a.get("legal_desc"))),
            "zoning": None,
        },
    ),
    county(
        "Jefferson County tax parcels (Jefferson County GIS)",
        "Jefferson County, MO",
        "MO",
        "https://services1.arcgis.com/Ur3TPhgM56qvxaar/arcgis/rest/services/Tax_Parcels/FeatureServer/2/query",
        (-90.785, 37.998, -90.245, 38.507),
        "Jefferson",
        lambda a: {
            "parcel_id": _s(a.get("ParcelID")),
            "acres": None,  # GIS-computed only
            "legal": _text(_s(a.get("legal_desc"))),
            "zoning": None,
        },
    ),
    county(
        "Platte County parcels (City of Parkville GIS)",
        "Platte County, MO",
        "MO",
        "https://services.arcgis.com/KP64F8Xif9MkUwD4/arcgis/rest/services/Current_Parcels/FeatureServer/0/query",
        (-95.109, 39.15, -94.596, 39.539),
        "Platte",
        lambda a: {
            "parcel_id": _s(a.get("PARCELNUM")),
            "acres": None,  # GIS-computed only
            "legal": _text(_s(a.get("LEGALDSCR"))),
            "zoning": _s(a.get("Zoning")),
        },
    ),
    county(
        "St. Louis County parcels, open data (St. Louis County GIS)",
        "St. Louis County, MO",
        "MO",
        "https://maps.stlouisco.com/hosting/rest/services/OpenData/OpenData/FeatureServer/7/query",
        (-90.741, 38.381, -90.113, 38.895),
        "St. Louis",
        lambda a: {
            "parcel_id": _s(a.get("LOCATOR")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(_s(a.get("LEGAL"))),
            "zoning": _s(a.get("ZONING")),
        },
    ),
    county(
        "St. Charles County tax parcels, open data (St. Charles County GIS)",
        "St. Charles County, MO",
        "MO",
        "https://gis-dev.sccmo.org/scc_gis/rest/services/open_data/Tax_Information_o/FeatureServer/0/query",
        (-90.969, 38.53, -90.101, 38.972),
        "St. Charles",
        lambda a: {
            "parcel_id": _s(a.get("Parcel_ID")),
            "acres": _num(a.get("Parcel_Acres")),
            "legal": _text(_s(a.get("Legal"))),
            "zoning": None,
        },
    ),
    county(
        "Jackson County parcels (Jackson County GIS)",
        "Jackson County, MO",
        "MO",
        "https://jcgis.jacksongov.org/arcgis/rest/services/ParcelViewer/ParcelsAscendRelate/MapServer/1/query",
        (-94.613, 38.828, -94.1, 39.241),
        "Jackson",
        lambda a: {
            "parcel_id": _s(a.get("Name")) or _s(a.get("parcel_id")),
            "acres": _lot_acres(
                a.get("StatedArea"), {1: "sq ft", 2: "acres"}.get(a.get("StatedAreaUnit"))
            ),
            "legal": None,
            "zoning": None,
        },
    ),
    # Missouri, added 2026-11-07: nine more counties on a public agency's own server (the
    # county, its 911 board, a city or the regional planning commission). None states any
    # terms (service, item and copyright line blank, or only the publisher's name). Left out:
    # Lafayette, Shannon, Webster and New Madrid (a vendor's or a person's copy: ask the county
    # first), Howell (anyone can edit that layer) and Stone (currency unknown).
    county(
        "Cape Girardeau County parcels (SEMO Regional Planning Commission)",
        "Cape Girardeau County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/CapeGirardeau_CO/CapeCo_PublicBase/MapServer/1/query",
        (-89.867, 37.126, -89.42, 37.607),
        "Cape Girardeau",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            # The roll's acres, 0 on many parcels (unknown); CALC_ACRE is the outline's.
            "acres": _num(a.get("LEGAL_ACRE")) or _num(a.get("Main_Acres")),
            "legal": _text(_s(a.get("Main_Legal")), _s(a.get("Main_Leg_1"))),
            "zoning": None,
        },
    ),
    county(
        "Washington County assessment parcels (SEMO Regional Planning Commission)",
        "Washington County, MO",
        "MO",
        "https://maps.semogis.com/server/rest/services/Washington_CO/WashingtonCo_Assessment/MapServer/0/query",
        (-91.101, 37.734, -90.639, 38.207),
        "Washington",
        _roll("PIN", ("deedacres", "GROSS_ACRE"), "LEGAL_DESC"),
    ),
    county(
        "Cole County public parcels (Jefferson City and Cole County GIS, midmogis.org)",
        "Cole County, MO",
        "MO",
        "https://www.midmogis.org/server/rest/services/ColeCO/Public_Parcel/MapServer/0/query",
        (-92.496, 38.322, -92.003, 38.74),
        "Cole",
        # ACRES is the outline's own area (to 0.0000001 acre): unknown, the mapped acres stand.
        _roll(("PID_LABEL", "ParcelNumber", "PID"), None, "PropertyDesc"),
    ),
    county(
        "Buchanan County tax parcels (City of St. Joseph GIS)",
        "Buchanan County, MO",
        "MO",
        "https://services1.arcgis.com/VRLYGFxRjcY4tEg3/arcgis/rest/services/TaxParcels/FeatureServer/32/query",
        (-95.114, 39.53, -94.601, 39.822),
        "Buchanan",
        # GROSS_ACRES is the assessor's; GIS_ACRE the outline's.
        _roll("PROPERTY_NUMBER", "GROSS_ACRES", "LEGAL_DESCRIPTION", zoning="ZONECLASS"),
    ),
    county(
        "Callaway County parcels (City of Fulton Engineering)",
        "Callaway County, MO",
        "MO",
        "https://services6.arcgis.com/PkSd5H4bF0wttE05/arcgis/rest/services/Parcels/FeatureServer/2/query",
        (-92.227, 38.557, -91.633, 39.065),
        "Callaway",
        lambda a: {
            "parcel_id": _s(a.get("parcelid")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(
                _s(a.get("LEGAL")),
                _twp(a.get("PLS_TWP"), "N", a.get("PLS_RNG"), "W", a.get("PLS_SECT")),
            ),
            "zoning": None,
        },
    ),
    county(
        "Christian County parcels (City of Ozark GIS)",
        "Christian County, MO",
        "MO",
        "https://gis.ozarkmissouri.gov/hosting/rest/services/Layers/PARCELS_COUNTY/FeatureServer/0/query",
        (-93.611, 36.809, -92.902, 37.099),
        "Christian",
        _roll(("parcel_no", "pid_1"), "acres", "leg_des", url="link"),
    ),
    # Osage and Warren publish the same assessor export (deeded acres, legal); its MAPNAME and
    # PDF_NAME fields carry the owner's name and aren't read.
    county(
        "Osage County parcels (Osage County 911)",
        "Osage County, MO",
        "MO",
        "https://services2.arcgis.com/bHCR7EW2rtRWmtnn/arcgis/rest/services/OsageCo_Parcels/FeatureServer/0/query",
        (-92.196, 38.288, -91.64, 38.708),
        "Osage",
        _roll("PARCELPIN", "DEEDED_ACR", "LEGAL"),
    ),
    county(
        "Saline County parcels (Saline County E911 GIS)",
        "Saline County, MO",
        "MO",
        "https://services5.arcgis.com/UBmWJoPi1Hv4I6Qk/arcgis/rest/services/Saline_Parcel_Poly/FeatureServer/27/query",
        (-93.497, 38.928, -92.848, 39.412),
        "Saline",
        _roll(("PARCEL_ID", "PROPERTY_N"), "GROSS_ACRE", "LEGAL_DESC"),
    ),
    county(
        # The county's November 2023 roll (last edited February 2024).
        "Warren County parcels, 2023 roll (Warren County Joint Communications 911)",
        "Warren County, MO",
        "MO",
        "https://services9.arcgis.com/cBq8sJQnlaTIjTBI/arcgis/rest/services/WarrenCoMO_parcels_051321/FeatureServer/7/query",
        (-91.419, 38.547, -90.958, 38.993),
        "Warren",
        _roll("PARCELPIN", "DEEDED_ACR", "LEGAL"),
    ),
    county(
        "Mobile County Revenue Commission public parcels (Mobile County)",
        "Mobile County, AL",
        "AL",
        "https://services8.arcgis.com/HND1NcQt6vgOGn1z/arcgis/rest/services/MCRC_Public_Parcels/FeatureServer/1/query",
        (-88.43, 30.14, -87.92, 31.17),
        "Mobile",
        lambda a: {
            "parcel_id": _s(a.get("Parcel_Number")),
            "acres": _num(a.get("Acreage")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Baldwin County public parcels (Baldwin County Revenue Commission, KCS)",
        "Baldwin County, AL",
        "AL",
        "https://web6.kcsgis.com/kcsgis/rest/services/Baldwin/Baldwin_Public_ISV/MapServer/31/query",
        (-88.04, 30.15, -87.37, 31.32),
        "Baldwin",
        lambda a: {
            "parcel_id": _s(a.get("PID")),
            "acres": _num(a.get("DeededAcres")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": _s(a.get("ZoningCode")),
        },
    ),
    county(
        "Madison County public parcels (Madison County, KCS)",
        "Madison County, AL",
        "AL",
        "https://web3.kcsgis.com/kcsgis/rest/services/Madison/Madison_Public_ISV/MapServer/185/query",
        (-86.79, 34.48, -86.26, 34.99),
        "Madison",
        lambda a: {
            "parcel_id": _s(a.get("ParcelNum")),
            "acres": _num(a.get("Acres")),
            "legal": _text(_s(a.get("PropertyDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Jackson County public parcels (Jackson County, KCS)",
        "Jackson County, AL",
        "AL",
        "https://web3.kcsgis.com/kcsgis/rest/services/Jackson/Public_ISV_Jackson/MapServer/1/query",
        (-86.36, 34.46, -85.58, 34.99),
        "Jackson",
        lambda a: {
            "parcel_id": _s(a.get("PARCELID")),
            "acres": _num(a.get("DeededAcres")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Cullman County public parcels (Cullman County, KCS)",
        "Cullman County, AL",
        "AL",
        "https://al25portal.kcsgis.com/al25server/rest/services/Cullman_Public_ISV/MapServer/107/query",
        (-87.15, 33.86, -86.45, 34.31),
        "Cullman",
        lambda a: {
            "parcel_id": _s(a.get("PARCELID")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "DeKalb County public parcels (DeKalb County, KCS)",
        "DeKalb County, AL",
        "AL",
        "https://al28portal.kcsgis.com/al28server/rest/services/Dekalb_Public_ISV/MapServer/48/query",
        (-86.12, 34.2, -85.51, 34.86),
        "DeKalb",
        lambda a: {
            "parcel_id": _s(a.get("PARCELNUMBER")),
            "acres": _num(a.get("DeededAcres")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Lauderdale County parcels (Lauderdale County, KCS)",
        "Lauderdale County, AL",
        "AL",
        "https://al41portal.kcsgis.com/al41server/rest/services/Lauderdale_Parcels/MapServer/0/query",
        (-88.2, 34.73, -87.21, 35.01),
        "Lauderdale",
        lambda a: {
            "parcel_id": _s(a.get("ParcelNum")),
            "acres": _num(a.get("DeededAcres")),
            "legal": _text(_s(a.get("LegalDesc"))),
            "zoning": None,
        },
    ),
    county(
        "Limestone County public parcels (Limestone County GIS)",
        "Limestone County, AL",
        "AL",
        "https://gis.limestonecounty-al.gov/arcgis/rest/services/Limestone_Public_ISV_ReMap/MapServer/103/query",
        (-87.28, 34.55, -86.78, 35.0),
        "Limestone",
        lambda a: {
            "parcel_id": _s(a.get("ParcelNo")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "York County parcels (York County GIS)",
        "York County, SC",
        "SC",
        "https://services1.arcgis.com/2AGLxyiJoNiVHKwq/arcgis/rest/services/Parcels/FeatureServer/0/query",
        (-81.49, 34.82, -80.87, 35.16),
        "York",
        lambda a: {
            "parcel_id": _s(a.get("ParcelID")),
            "acres": _num(a.get("deededacres")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Lancaster County parcels (Lancaster County GIS)",
        "Lancaster County, SC",
        "SC",
        "https://services3.arcgis.com/rJcpRneDUBgTeCT3/arcgis/rest/services/LC_Parcels/FeatureServer/0/query",
        (-80.91, 34.46, -80.41, 35.08),
        "Lancaster",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("Deed_Acres")),  # ACRES is the GIS's
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Orangeburg County public tax parcels (Orangeburg County GIS)",
        "Orangeburg County, SC",
        "SC",
        "https://services2.arcgis.com/bUKn95BqgpYYTnx3/arcgis/rest/services/Main_Public_Tax_Parcel_Map_WFL1/FeatureServer/0/query",
        (-81.37, 33.18, -80.22, 33.71),
        "Orangeburg",
        lambda a: {
            "parcel_id": _s(a.get("MAPBLOLOT")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Horry County parcels (Horry County GIS)",
        "Horry County, SC",
        "SC",
        "https://www.horrycounty.org/parcelapp/rest/services/HorryCountyGISApp/MapServer/24/query",
        (-79.34, 33.57, -78.5, 34.3),
        "Horry",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("Acreage")),
            "legal": _text(_s(a.get("LegalDescr"))),
            "zoning": None,
        },
    ),
    county(
        "Spartanburg County CAMA parcels (Spartanburg County GIS)",
        "Spartanburg County, SC",
        "SC",
        "https://maps.spartanburgcounty.org/server/rest/services/GIS/CAMA_Parcels/MapServer/0/query",
        (-82.23, 34.58, -81.71, 35.2),
        "Spartanburg",
        lambda a: {
            "parcel_id": _s(a.get("MAPNUMBER")),
            "acres": _num(a.get("Acreage")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Anderson County property viewer parcels (Anderson County GIS)",
        "Anderson County, SC",
        "SC",
        "https://propertyviewer.andersoncountysc.org/arcgis/rest/services/PropertyViewer_2026/MapServer/36/query",
        (-82.99, 34.21, -82.31, 34.82),
        "Anderson",
        lambda a: {
            "parcel_id": _s(a.get("TMS")),
            "acres": _acres_in(a.get("DESCRIPTIO")),
            "legal": _text(_s(a.get("DESCRIPTIO"))),
            "zoning": None,
        },
    ),
    county(
        "Adams County parcels (Adams County GIS)",
        "Adams County, IL",
        "IL",
        "https://services3.arcgis.com/BXTAaNPMn1VANOeH/arcgis/rest/services/ParcelsOnlineMap/FeatureServer/0/query",
        (-91.51, 39.75, -90.91, 40.21),
        "Adams",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("Acres")),
            "legal": _text(_s(a.get("LegalDesc"))),
            "zoning": None,
        },
    ),
    county(
        "Macon County parcels (Macon County GIS)",
        "Macon County, IL",
        "IL",
        "https://services1.arcgis.com/a3k0qIja5SolIRYR/ArcGIS/rest/services/Parcels2021/FeatureServer/1/query",
        (-89.22, 39.65, -88.74, 40.06),
        "Macon",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("Acreage")),
            "legal": _text(_s(a.get("LegalDescr"))),
            "zoning": _s(a.get("Zoning")),
        },
    ),
    county(
        "Randolph County parcel fabric (Randolph County GIS)",
        "Randolph County, IL",
        "IL",
        "https://services5.arcgis.com/pweYHqdOby1TE9DD/arcgis/rest/services/PublishedFabric/FeatureServer/0/query",
        (-90.2, 37.81, -89.59, 38.22),
        "Randolph",
        lambda a: {
            "parcel_id": _s(a.get("parcel_num")),
            "acres": _num(a.get("gross_acre")),
            "legal": _text(_s(a.get("legal"))),
            "zoning": None,
        },
    ),
    # Illinois, added 2026-11-07: rural counties' own layers (the county's ArcGIS account or
    # server, or a city, village or regional planning commission publishing the county's
    # roll), each edited this year or last. None states any terms. Most carry the county tax
    # software's fields, so one reader (_roll) is told each layer's names. Acres are the
    # roll's gross (or deeded) acres; the GIS-computed ones aren't read.
    *(
        county(
            f"{name} County parcels ({host})",
            f"{name} County, IL",
            "IL",
            url,
            bbox,
            name,
            read,
        )
        for name, host, url, bbox, read in [
            (
                "Bond",
                "Bond County GIS",
                "https://services.arcgis.com/VbP0KHITyLTMBTy3/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-89.64, 38.74, -89.25, 39.029),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "Brown",
                "Brown County GIS",
                "https://services1.arcgis.com/aHxsJXn8GAlRIIIg/arcgis/rest/services/Parcels/FeatureServer/2/query",
                (-90.918, 39.838, -90.51, 40.106),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "Bureau",
                "Bureau County Supervisor of Assessments",
                "https://services7.arcgis.com/LiP3SciiR8VBXvcO/arcgis/rest/services/Parcel_BureauIL/FeatureServer/0/query",
                (-89.863, 41.148, -89.163, 41.586),
                _roll("ParcelNumber", "Acreage", "LegalDescription"),
            ),
            (
                "Christian",
                "Christian County GIS",
                "https://services.arcgis.com/Xn3XOQd1zDlYr9z7/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-89.536, 39.345, -89.023, 39.827),
                _roll("ParcelNumber", "RecordedAcres", "Description", zoning="CountyZoning"),
            ),
            (
                "Cumberland",
                "Cumberland County GIS",
                "https://services3.arcgis.com/wLNQBWR5Fy6KPoGg/arcgis/rest/services/Parcel_CumberlandIL/FeatureServer/0/query",
                (-88.472, 39.171, -88.007, 39.379),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "DeKalb",
                "DeKalb County GIS",
                "https://services7.arcgis.com/hEXJrPwm89CLXBYe/arcgis/rest/services/DeKalbIL_Parcels/FeatureServer/0/query",
                (-88.943, 41.628, -88.588, 42.154),
                _roll("Parcel_Number", "gross_current_acres", url="Compass_hyperlink"),
            ),
            (
                "Douglas",
                "Douglas County GIS",
                "https://services3.arcgis.com/HXjsHxkFFcZquC8P/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-88.474, 39.651, -87.936, 39.881),
                _roll("parcel_num", "gross_acre", "legal"),
            ),
            (
                "Edgar",
                "Edgar County GIS",
                "https://services5.arcgis.com/6VdFeKk2GI4rFk2D/arcgis/rest/services/Reach_Parcels/FeatureServer/0/query",
                (-87.969, 39.476, -87.531, 39.884),
                _roll("TWELVE_DIGIT_PIN", "TotalAcres", "ShortLegal"),
            ),
            (
                "Edwards",
                "Edwards County GIS",
                "https://services5.arcgis.com/anr3PwUmzQdlCbyr/arcgis/rest/services/REACHParcels/FeatureServer/0/query",
                (-88.151, 38.255, -87.937, 38.571),
                _roll("PIN", "GrossAcres", "Description"),
            ),
            (
                "Effingham",
                "City of Effingham GIS",
                "https://services5.arcgis.com/4aeqJB5xSs86LgEv/arcgis/rest/services/parcels/FeatureServer/0/query",
                (-88.807, 38.91, -88.36, 39.217),
                _roll("PARCELID", "GrossAcres", "LegalDesc"),
            ),
            (
                "Ford",
                "Ford County GIS",
                "https://services6.arcgis.com/rdrF6CgpwvNG5KF2/arcgis/rest/services/Parcels/FeatureServer/2/query",
                (-88.46, 40.398, -87.931, 40.998),
                _roll("ParcelNumber", "StatedGrossAcres", "Description"),
            ),
            (
                "Franklin",
                "Franklin County GIS",
                "https://services7.arcgis.com/gb3yKpyyBmugDAn1/arcgis/rest/services/Parcel_Franklin/FeatureServer/0/query",
                (-89.179, 37.861, -88.704, 38.127),
                _roll("parcel_num", "gross_acre", "short_lega"),
            ),
            (
                "Fulton",
                "Fulton County GIS",
                "https://services7.arcgis.com/O9Z7JkIFFJ6nOIIq/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-90.452, 40.183, -89.872, 40.715),
                _roll("parcel_num", ("gross_acre", "Deeded_Acr")),
            ),
            (
                "Grundy",
                "Grundy County GIS",
                "https://maps.grundyco.org/arcgis/rest/services/CountyWebsiteMaps/CountyParcelsBaseLayer_SPIE/MapServer/0/query",
                (-88.596, 41.108, -88.24, 41.464),
                _roll(
                    "Grundy_Master.SDEDATA.Parcel_Poly.PIN",
                    "GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.DeedAcres",
                    "GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.LegalDesc",
                    url="GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.TaxRecordCardURL",
                ),
            ),
            (
                "Hamilton",
                "Hamilton County GIS",
                "https://services3.arcgis.com/49YxBsMNEjT1wN6z/arcgis/rest/services/Parcels_Hamilton2/FeatureServer/0/query",
                (-88.707, 37.906, -88.37, 38.257),
                _roll("ParcelNumber", "TotalAcres", "ShortLegal"),
            ),
            (
                "Iroquois",
                "Iroquois County GIS",
                "https://services6.arcgis.com/6FZQl5a5SiSFMv8P/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-88.132, 40.485, -87.525, 41.011),
                _roll("ParcelNumber", "Acres", "LegalDescription"),
            ),
            (
                "Jackson",
                "City of Carbondale GIS",
                "https://services2.arcgis.com/lNrzIHYICuzkgTNM/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-89.681, 37.561, -89.15, 37.956),
                _roll(("PIN", "parcel_num"), "gross_acre", "legal"),
            ),
            (
                "Jasper",
                "Jasper County GIS",
                "https://services3.arcgis.com/11E0zsJ2JyIebDzH/arcgis/rest/services/REACH_Parcels/FeatureServer/0/query",
                (-88.363, 38.846, -87.945, 39.175),
                _roll("CountyPin", "gross_acres", "legal"),
            ),
            (
                "Jersey",
                "Jersey County GIS",
                "https://services5.arcgis.com/4E4kKjeF2wUJQ8Fi/arcgis/rest/services/Parcel_JerseyIL/FeatureServer/0/query",
                (-90.604, 38.923, -90.145, 39.263),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "Kankakee",
                "Kankakee County GIS",
                "https://services2.arcgis.com/wtCeg7DiC1GyX2L9/arcgis/rest/services/Parcels_and_Subdivisions_AGOL/FeatureServer/0/query",
                (-88.252, 40.994, -87.526, 41.299),
                _roll(("pin", "parcel_number"), "gross_acres", "legal_description"),
            ),
            (
                "LaSalle",
                "LaSalle County GIS",
                "https://gis.lasallecounty.org/arcgis/rest/services/TaxParcels/MapServer/0/query",
                (-89.168, 40.925, -88.586, 41.632),
                _roll("PIN", "LOTACRES", "LEGAL"),
            ),
            (
                "Lawrence",
                "Lawrence County GIS",
                "https://services2.arcgis.com/AtoBX9sHdZu4i3gx/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-87.913, 38.568, -87.495, 38.853),
                _roll(("IndexNumber", "GISPin"), "TotalAcres", "ParcelDescription"),
            ),
            (
                "Logan",
                "Tri-County Regional Planning Commission",
                "https://services.arcgis.com/pPTAs43AFhhk0pXQ/arcgis/rest/services/Logan_County_Parcels/FeatureServer/1/query",
                (-89.604, 39.916, -89.143, 40.326),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "Macoupin",
                "Macoupin County GIS",
                "https://services.arcgis.com/LYDdxoqTV7fw9teL/arcgis/rest/services/Reach_Parcels/FeatureServer/0/query",
                (-90.154, 38.998, -89.698, 39.524),
                _roll(("ParcelNumber", "GIS_PIN"), "GrossAcres", "LegalDescription"),
            ),
            (
                "McLean",
                "McLean County GIS Consortium",
                "https://services3.arcgis.com/ZntpsilxOye7y1YF/arcgis/rest/services/Parcels02192026/FeatureServer/0/query",
                (-89.27, 40.28, -88.459, 40.758),
                _roll(("Dash_PIN", "PIN"), "DEED_AC", url="Tax"),  # COMPUTED_AC: the outline's
            ),
            (
                "Morgan",
                "Morgan County GIS",
                "https://services3.arcgis.com/95PFahBF8eyGEfuc/arcgis/rest/services/TaxParcels/FeatureServer/0/query",
                (-90.6, 39.519, -89.923, 39.877),
                _roll("pin", "gross_acre", "legal"),
            ),
            (
                "Putnam",
                "Putnam County GIS",
                "https://services6.arcgis.com/Z2F3lckKXNBvWQZU/arcgis/rest/services/Parcel/FeatureServer/1/query",
                (-89.467, 41.103, -89.162, 41.323),
                _roll("ParcelNumber", "TotalAcres", "Description"),
            ),
            (
                "Rock Island",
                "Rock Island County GIS",
                "https://services9.arcgis.com/6FnscPPlUa9DXXOk/ArcGIS/rest/services/Parcels/FeatureServer/0/query",
                (-91.073, 41.326, -90.159, 41.783),
                _roll("parcel_number", "gross_acres", "legal"),  # GIS_acres_num: the outline's
            ),
            (
                "Shelby",
                "Shelby County GIS",
                "https://services6.arcgis.com/nVxsrc8f8eCUeWXM/arcgis/rest/services/REACH_Parcels/FeatureServer/0/query",
                (-89.14, 39.214, -88.47, 39.655),
                _roll("ParcelNumber", "Acreage", "LegalDescription"),
            ),
            (
                "St. Clair",
                "St. Clair County GIS",
                "https://services3.arcgis.com/zlwh2vfgpx3iW3YR/arcgis/rest/services/Parcel_for_parcel_viewer/FeatureServer/0/query",
                (-90.261, 38.219, -89.7, 38.661),
                # Its Acreage is the outline's own area (checked 2026-11-07: equal to four
                # decimals), not the assessor's, so acres read unknown and the mapped acres stand.
                _roll(("PARCELID", "PARCEL_NUMBER")),
            ),
            (
                "Tazewell",
                "Tazewell County GIS",
                "https://gis.tazewell-il.gov/arcgis/rest/services/Hosted/Parcel_Fabric_Layers_Map/FeatureServer/2/query",
                (-89.925, 40.319, -89.263, 40.749),
                _roll(("pin", "parcel_number"), "gross_acres", "legal"),
            ),
            (
                "Vermilion",
                "Vermilion County GIS",
                "https://services6.arcgis.com/am689ZyfXfdo9vCK/arcgis/rest/services/ReachParcels/FeatureServer/0/query",
                (-87.943, 39.868, -87.526, 40.492),
                _roll(("Assessor_PIN", "GIS_PIN"), "GrossAcres", "LegalDescription"),
            ),
            (
                "Wabash",
                "Wabash County GIS",
                "https://services7.arcgis.com/d0oAi0xAdGJbaKk8/arcgis/rest/services/Parcels/FeatureServer/0/query",
                (-87.993, 38.236, -87.645, 38.571),
                _roll("parcel_number", "gross_acres", "legal"),
            ),
            (
                "Warren",
                "Warren County Chief County Assessment Office",
                "https://services9.arcgis.com/RIfeUk3WiZQO2Wv1/arcgis/rest/services/Parcels_TaxRoll/FeatureServer/30/query",
                (-90.79, 40.627, -90.439, 41.069),
                _roll("Parcel_Number", "Gross_Acreage", "Legal_Description_1"),
            ),
            (
                "Wayne",
                "Wayne County Supervisor of Assessments",
                "https://services3.arcgis.com/uPUVi2srVxNIkSU7/arcgis/rest/services/Parcel_WayneIL/FeatureServer/0/query",
                (-88.703, 38.255, -88.147, 38.608),
                _roll("ParcelNumber", "TotalAcres", "ShortLegal"),
            ),
        ]
    ),
    county(
        "Woodbury County parcels (Woodbury County GIS)",
        "Woodbury County, IA",
        "IA",
        "https://services.arcgis.com/kd1jFI4TM5bZHeP8/arcgis/rest/services/Woodbury_County_IA_Parcel_Data_Feature/FeatureServer/0/query",
        (-96.5, 42.19, -95.66, 42.58),
        "Woodbury",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("land_acres")),
            "legal": _text(_s(a.get("legal"))),
            "zoning": _s(a.get("ZONING")),
        },
    ),
    county(
        "Pottawattamie County public parcels (Pottawattamie County GIS)",
        "Pottawattamie County, IA",
        "IA",
        "https://gis.pottcounty-ia.gov/arcgis/rest/services/PublicDataEnterprise/PublicData_Parcels/FeatureServer/0/query",
        (-96.02, 41.16, -95.15, 41.51),
        "Pottawattamie",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _num(a.get("NETACRES")),
            "legal": _text(_s(a.get("LEGAL"))),
            "zoning": _s(a.get("PRIMARYRURALZONING")),
        },
    ),
    county(
        "Johnson County parcels (Johnson County GIS)",
        "Johnson County, IA",
        "IA",
        "https://services1.arcgis.com/kinOpEPqSpu5VOlu/arcgis/rest/services/Parcels/FeatureServer/0/query",
        (-91.83, 41.42, -91.37, 41.86),
        "Johnson",
        lambda a: {
            "parcel_id": _s(a.get("PPN")),
            "acres": _num(a.get("Acres_Net")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Grundy County parcels (Grundy County GIS)",
        "Grundy County, IA",
        "IA",
        "https://services9.arcgis.com/OByJ3xhDbxAXgMbp/arcgis/rest/services/Parcels/FeatureServer/0/query",
        (-93.03, 42.21, -92.53, 42.56),
        "Grundy",
        lambda a: {
            "parcel_id": _s(a.get("PARCELID")),
            "acres": _num(a.get("CMSNETAC")),
            "legal": _text(_s(a.get("LEGALDESC"))),
            "zoning": None,
        },
    ),
    county(
        "Story County cadastral parcels (Story County GIS)",
        "Story County, IA",
        "IA",
        "https://apps.storycounty.com/arcgis/rest/services/Cadastral/FeatureServer/3/query",
        (-93.7, 41.86, -93.23, 42.21),
        "Story",
        lambda a: {
            "parcel_id": _s(a.get("PARCELID")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Lee County auditor parcels, public view (Lee County GIS)",
        "Lee County, IA",
        "IA",
        "https://services7.arcgis.com/zeL4k07rMtB4v9Yi/arcgis/rest/services/Auditor_Data_Public_View/FeatureServer/32/query",
        (-91.73, 40.37, -91.11, 40.82),
        "Lee",
        lambda a: {
            "parcel_id": _s(a.get("Name")),
            "acres": None,  # StatedArea's unit isn't stated
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Douglas County parcels (Douglas County GIS)",
        "Douglas County, KS",
        "KS",
        "https://services.arcgis.com/8O9UlSTnqjKptoda/arcgis/rest/services/Parcel/FeatureServer/0/query",
        (-95.513, 38.728, -95.043, 39.07),
        "Douglas",
        lambda a: {
            "parcel_id": _s(a.get("PID")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": _text(_s(a.get("legal"))),
            "zoning": None,
        },
    ),
    county(
        "Dickinson County parcels (Dickinson County GIS)",
        "Dickinson County, KS",
        "KS",
        "https://services6.arcgis.com/XBUaJ9z59sKeDhyY/arcgis/rest/services/Data_Dictionary/FeatureServer/15/query",
        (-97.384, 38.606, -96.885, 39.135),
        "Dickinson",
        lambda a: {
            "parcel_id": _s(a.get("PropertyNumber")),
            "acres": _num(a.get("vproplevel_TotalAcres")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Comanche County parcels (Kansas DASC, ORKA, CC0)",
        "Comanche County, KS",
        "KS",
        "https://services.kansasgis.org/arcgis3/rest/services/forka/CM_Parcels/MapServer/0/query",
        (-99.545, 36.999, -99.0, 37.384),
        "Comanche",
        lambda a: {
            "parcel_id": _s(a.get("KSPID")),
            "acres": _num(a.get("ACRES")),
            "legal": _text(_s(a.get("LEGALDESCRIPTION"))),
            "zoning": None,
        },
    ),
    county(
        "Elk County parcels (Kansas DASC, ORKA, CC0)",
        "Elk County, KS",
        "KS",
        "https://services.kansasgis.org/arcgis3/rest/services/forka/EagleView_Parcels/MapServer/0/query",
        (-96.527, 37.299, -95.961, 37.608),  # the county's outline: the layer holds Chautauqua too
        "Elk",
        _ks_orka,
    ),
    # Added 2026-11-07: the same DASC EagleView layer holds Chautauqua and Gray.
    county(
        "Chautauqua County parcels (Kansas DASC, ORKA, CC0)",
        "Chautauqua County, KS",
        "KS",
        "https://services.kansasgis.org/arcgis3/rest/services/forka/EagleView_Parcels/MapServer/0/query",
        (-96.526, 36.998, -95.964, 37.303),
        "Chautauqua",
        _ks_orka,
    ),
    county(
        "Gray County parcels (Kansas DASC, ORKA, CC0)",
        "Gray County, KS",
        "KS",
        "https://services.kansasgis.org/arcgis3/rest/services/forka/EagleView_Parcels/MapServer/0/query",
        (-100.666, 37.474, -100.214, 38.003),
        "Gray",
        _ks_orka,
    ),
    # DASC's ORKA layer for four northwest counties: outlines and KSPID only, no appraiser's
    # roll, so acres read unknown (the mapped acres stand). No terms stated (its copyright line
    # credits the counties, the Kansas Department of Revenue and DASC; the CC0 of DASC's other
    # ORKA layers isn't stated on this one).
    *(
        county(
            f"{name} County parcels (Kansas DASC, ORKA)",
            f"{name} County, KS",
            "KS",
            "https://services.kansasgis.org/arcgis4/rest/services/KS_Parcels_ORKA_EB/FeatureServer/0/query",
            bbox,
            name,
            lambda a: _ks_orka(a, roll=False),
        )
        for name, bbox in [
            ("Cheyenne", (-102.052, 39.568, -101.409, 40.004)),
            ("Rawlins", (-101.414, 39.567, -100.738, 40.003)),
            ("Sherman", (-102.05, 39.133, -101.389, 39.569)),
            ("Thomas", (-101.392, 39.133, -100.719, 39.569)),
        ]
    ),
    county(
        "Geary County parcels (Geary County GIS)",
        "Geary County, KS",
        "KS",
        "https://services6.arcgis.com/FV7KF2rCsQjt0P3e/arcgis/rest/services/GeCo_Parcel_Ownership/FeatureServer/0/query",
        (-96.967, 38.866, -96.494, 39.22),
        "Geary",
        lambda a: {
            "parcel_id": _s(a.get("PIN19")),
            "acres": _num(a.get("TOTACRES")),  # Acreage is computed
            "legal": _text(_s(a.get("LEGALDESC"))),
            "zoning": None,
        },
    ),
    county(
        "Franklin County appraiser parcels (Franklin County GIS)",
        "Franklin County, KS",
        "KS",
        "https://services1.arcgis.com/Cdr6tOjJ99MjOR6x/arcgis/rest/services/Appraiser_Parcel_Search_WFL1/FeatureServer/4/query",
        (-95.52, 38.378, -95.049, 38.751),
        "Franklin",
        lambda a: {
            "parcel_id": _s(a.get("PropertyNumber")),
            "acres": _acres_in(a.get("LegalDescription")),
            "legal": _text(_s(a.get("LegalDescription"))),
            "zoning": None,
        },
    ),
    county(
        "Fayette County PVA parcels (Lexington-Fayette Urban County Government)",
        "Fayette County, KY",
        "KY",
        "https://services1.arcgis.com/Mg7DLdfYcSWIaDnu/arcgis/rest/services/Parcel/FeatureServer/0/query",
        (-84.661, 37.845, -84.283, 38.212),
        "Fayette",
        lambda a: {
            "parcel_id": _s(a.get("PVANUM")),
            "acres": _num(a.get("PVA_ACRE")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Scott County parcels (Georgetown-Scott County Planning Commission)",
        "Scott County, KY",
        "KY",
        "https://gis.gscplanning.com/arcgis/rest/services/Parcels/MapServer/0/query",
        (-84.75, 38.11, -84.392, 38.493),
        "Scott",
        lambda a: {
            "parcel_id": _s(a.get("gscrep.DBO.Parcels_P.GIS_MapID")),
            "acres": _num(a.get("gscrep.DBO.PVAOwnership.Acre_PVA")),
            "legal": None,
            "zoning": _s(a.get("gscrep.DBO.Parcels_P.Zone")),
        },
    ),
    county(
        "Simpson County public parcels (Simpson County PVA)",
        "Simpson County, KY",
        "KY",
        "https://services6.arcgis.com/P3u2F80lQaN3sLkC/arcgis/rest/services/Public_Access_Parcels/FeatureServer/0/query",
        (-86.768, 36.631, -86.398, 36.889),
        "Simpson",
        lambda a: {
            "parcel_id": _s(a.get("PIDN")),
            "acres": None,  # GIS-computed only
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "McCracken County PVA parcels (McCracken County PVA)",
        "McCracken County, KY",
        "KY",
        "https://services1.arcgis.com/xkOPDyh2DVxtFEGe/arcgis/rest/services/PVAParcels/FeatureServer/1/query",
        (-88.927, 36.931, -88.48, 37.237),
        "McCracken",
        lambda a: {
            "parcel_id": _s(a.get("PIDN")),
            "acres": _acres_in(a.get("DESCRIPTIO")),  # ACRES is computed
            "legal": _text(_s(a.get("DESCRIPTIO"))),
            "zoning": None,
        },
    ),
    county(
        "Webster County parcels (Webster County, KY)",
        "Webster County, KY",
        "KY",
        "https://services3.arcgis.com/ghsX9CKghMvyYjBU/arcgis/rest/services/Ky_Webster_Parcels_WM_gdb/FeatureServer/0/query",
        (-87.944, 37.347, -87.375, 37.65),
        "Webster",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_ID")),
            "acres": None,  # GIS-computed only
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Calcasieu Parish parcels (Calcasieu Parish Police Jury open data)",
        "Calcasieu Parish, LA",
        "LA",
        "https://lak-dc-arcgis2.cppj.net/arcgis/rest/services/HubLayers/Parcels/FeatureServer/0/query",
        (-93.766, 30.038, -92.887, 30.49),
        "Calcasieu Parish",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": None,  # no acreage field
            "legal": None,
            "zoning": _s(a.get("ZONE")),
        },
    ),
    county(
        "East Baton Rouge Parish tax parcels (EBRGIS)",
        "East Baton Rouge Parish, LA",
        "LA",
        "https://services.arcgis.com/KYvXadMcgf0K1EzK/arcgis/rest/services/Tax_Parcels_2026/FeatureServer/0/query",
        (-91.311, 30.312, -90.844, 30.72),
        "East Baton Rouge Parish",
        lambda a: {
            "parcel_id": _s(a.get("ASSESSMENT_NUM")),
            "acres": _acres_in(a.get("LEGAL_DESCRIPTION")),
            "legal": _text(_s(a.get("LEGAL_DESCRIPTION"))),
            "zoning": None,
        },
    ),
    county(
        "Acadia Parish tax parcels (Acadia Parish Assessor)",
        "Acadia Parish, LA",
        "LA",
        "https://services3.arcgis.com/cWVjJ3EL88oVeYPk/arcgis/rest/services/Tax_Parcel_View/FeatureServer/0/query",
        (-92.635, 30.049, -92.139, 30.485),
        "Acadia Parish",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL_NO")),
            "acres": _acres_in(a.get("ACREAGE")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "St. Landry Parish parcels (St. Landry Parish)",
        "St. Landry Parish, LA",
        "LA",
        "https://services1.arcgis.com/fe3XWHMASK948q2c/arcgis/rest/services/StLandryParcels/FeatureServer/0/query",
        (-92.498, 30.296, -91.688, 30.852),
        "St. Landry Parish",
        lambda a: {
            "parcel_id": _s(a.get("PARCEL")),
            "acres": _num(a.get("DEED_ACRES")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "St. James Parish tax parcels (St. James Parish Assessor)",
        "St. James Parish, LA",
        "LA",
        "https://services7.arcgis.com/UgFir2NPOBP6GiJV/arcgis/rest/services/Tax_Parcels_View_2/FeatureServer/0/query",
        (-90.963, 29.89, -90.642, 30.166),
        "St. James Parish",
        lambda a: {
            "parcel_id": _s(a.get("PIN")),
            "acres": _acres_in(_before_slashes(a.get("Legal_desc"))),
            "legal": _text(_before_slashes(a.get("Legal_desc")), _s(a.get("Township_R"))),
            "zoning": None,
        },
    ),
    county(
        "South Kingstown parcels (Town of South Kingstown, AxisGIS feed)",
        "South Kingstown, RI",
        "RI",
        "https://services2.arcgis.com/zDoaAaxknjHlpdti/arcgis/rest/services/AxisGISDataSync/FeatureServer/20/query",
        (-71.626, 41.361, -71.447, 41.525),
        "South Kingstown",
        lambda a: {
            "parcel_id": _s(a.get("PARCCODE")),
            "acres": None,  # GIS-computed only: the mapped acres stand
            "legal": None,
            "zoning": _s(a.get("Zone")),
        },
    ),
    county(
        "Portsmouth parcels (Town of Portsmouth, AxisGIS feed)",
        "Portsmouth, RI",
        "RI",
        "https://services8.arcgis.com/eBM1JW3Jf2fRLgz7/arcgis/rest/services/AxisGISDataSync/FeatureServer/0/query",
        (-71.373, 41.514, -71.216, 41.667),
        "Portsmouth",
        lambda a: {
            "parcel_id": _s(a.get("ParcelNumber")),
            "acres": _num(a.get("LAND_AREA_IN_ACRES")),
            "legal": None,
            "zoning": _s(a.get("ZONE")),
        },
    ),
    county(
        "West Greenwich parcels (Town of West Greenwich, AxisGIS feed)",
        "West Greenwich, RI",
        "RI",
        "https://services2.arcgis.com/nyuz69VCoGyxGrxR/arcgis/rest/services/AxisGISDataSync/FeatureServer/0/query",
        (-71.789, 41.597, -71.545, 41.662),
        "West Greenwich",
        lambda a: {
            "parcel_id": _s(a.get("ParcelNumber")),
            "acres": None,  # no acreage field
            "legal": None,
            "zoning": _s(a.get("Zone1")),
        },
    ),
    county(
        "Narragansett parcels, 2024 (Town of Narragansett)",
        "Narragansett, RI",
        "RI",
        "https://services5.arcgis.com/gNCWvgyMokzjHsgX/arcgis/rest/services/2024_parcels/FeatureServer/1/query",
        (-71.522, 41.361, -71.418, 41.503),
        "Narragansett",
        lambda a: {
            "parcel_id": _s(a.get("ParcelID")),
            "acres": _lot_acres(a.get("ParcelArea"), a.get("ParcelAr_1")),
            "legal": None,
            "zoning": None,
        },
    ),
    county(
        "Cranston parcels (City of Cranston GIS)",
        "Cranston, RI",
        "RI",
        "https://arcgisserver.cranstonri.org/arcgis/rest/services/Parcels/FeatureServer/54/query",
        (-71.559, 41.73, -71.384, 41.807),
        "Cranston",
        lambda a: {
            "parcel_id": _s(a.get("Parcels_ParcelID")),
            "acres": _num(a.get("CAMAExtract_AreaAC")),
            "legal": None,
            "zoning": None,
        },
    ),
]


# Oregon Water Resources Department's public view of 13 counties' taxlots (Baker, Benton,
# Clackamas, Curry, Grant, Harney, Jackson, Jefferson, Klamath, Lake, Lincoln, Tillamook,
# Wheeler), refreshed together. Asked after the counties' own layers, it fills in where a
# county has none of its own (Benton, Grant, Jefferson, Lincoln). Its terms: "Selected
# counties permit viewing of boundaries to the public."
OREGON_OWRD = Service(
    name="Oregon taxlots, public view (Oregon Water Resources Department, from the counties)",
    covers="Oregon (13 counties, OWRD)",
    state="OR",
    url="https://gis.wrd.state.or.us/server/rest/services/tax/Tax_Lots_Public_View_WGS84/MapServer/2/query",
    bbox=(-124.71, 41.99, -116.46, 46.30),
    gaps=(
        "it holds 13 counties: Baker, Benton, Clackamas, Curry, Grant, Harney, Jackson, "
        "Jefferson, Klamath, Lake, Lincoln, Tillamook and Wheeler"
    ),
    read=lambda a: {
        "county": _s(a.get("county_name")),
        "parcel_id": _s(a.get("maptaxlot")),
        "acres": _num(a.get("taxlot_acre")),
        "legal": _text(
            _twp(
                a.get("township"),
                a.get("township_char"),
                a.get("range"),
                a.get("range_char"),
                a.get("sctn"),
            ),
            _lot(a.get("taxlot")),
        ),
        "zoning": None,
    },
)

# Ameren Missouri's parcels round the Lake of the Ozarks, updated weekly: nearly all of Camden
# County and the lake side of Benton, Miller and Morgan.
AMEREN_LAKE = Service(
    name="Lake of the Ozarks parcels (Ameren Missouri, from the counties)",
    covers="Lake of the Ozarks, MO (Camden, and parts of Benton, Miller, Morgan)",
    state="MO",
    url="https://services3.arcgis.com/GK4yWDv40zwmhEQx/arcgis/rest/services/Ameren_Counties/FeatureServer/1/query",
    bbox=(-93.528, 37.794, -92.176, 38.698),
    gaps="it holds Camden County and the lake side of Benton, Miller and Morgan only",
    read=lambda a: {
        "county": _s(a.get("County")),
        "parcel_id": _s(a.get("ParcelID")),
        "acres": _num(a.get("Acres")),
        "legal": _text(
            _s(a.get("LegalDesc")),
            _title(_s(a.get("Subdivision"))),
            _twp(a.get("Township"), None, a.get("Range"), None, a.get("Section")),
        ),
        "zoning": None,
    },
)
# The District of Columbia's parcels (DCGIS "Owner Polygons", the common ownership layer),
# rebuilt daily; CC BY 4.0. Its land area is in square feet.
DC_PARCELS = Service(
    name="District of Columbia owner polygons (DC Office of the Chief Technology Officer, DCGIS)",
    covers="District of Columbia",
    state="DC",
    url="https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Property_and_Land_WebMercator/FeatureServer/40/query",
    bbox=(-77.119, 38.802, -76.909, 38.996),
    read=lambda a: {
        "county": "District of Columbia",
        "parcel_id": _s(a.get("SSL")),
        "acres": _lot_acres(a.get("LANDAREA"), "sq ft"),
        "legal": _text(
            f"square {_s(a.get('SQUARE'))}" if _s(a.get("SQUARE")) else None,
            f"lot {_s(a.get('LOT'))}" if _s(a.get("LOT")) else None,
        ),
        "zoning": None,
    },
)
REGIONAL = [OREGON_OWRD, AMEREN_LAKE, DC_PARCELS]

if not any(s in SERVICES for s in COUNTIES):
    SERVICES.extend(COUNTIES)
    SERVICES.extend(REGIONAL)
