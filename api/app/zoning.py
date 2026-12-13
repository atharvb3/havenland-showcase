"""Zoning at a point: the district from the county's (or city's) own layer, and that district's
rules as the ordinance states them, each cited to its document, section and page.

The county comes from the Census Bureau's TIGERweb counties layer, then the county's own
source is asked:

- Yavapai County, AZ: the county's zoning layer (`ZONING`, e.g. R1L-175: use district R1L,
  density district 175). Inside a town it says INC: the town's zoning isn't read yet.
- Gallatin County, MT: the county's zoning districts layer, which also draws the unzoned land
  (`INNERZONE` UNZ): the one source here that says "unzoned" outright.
- Baxter County, AR: inside Mountain Home's city limits, the city's zoning layer; outside, the
  county code adopts no zoning (Chapter 13, Art. II restates the state law that allows one, and
  adopts no map or districts). That is shown as "no county zoning found in the code", not as
  "unzoned", with the one land-use rule the code does have (grading an acre or more).

Anywhere else, or when a layer doesn't answer, the status is "unknown". An empty answer is
never read as unzoned: city limits are holes in county layers, and streets are gaps.

Rules are entered by hand from the documents, read 2026-10-30 (RULES below); a rule with no
row is unknown. Licence: Yavapai's zoning layer is published for non-commercial use (its
item page; A.R.S. 39-121.03 for commercial use); the other layers state no terms. The
ordinances are law and are quoted briefly with their citations.
"""

import re
from datetime import UTC, datetime

import httpx

from app.adapters.base import AdapterError
from app.models import Model

COUNTIES = (
    "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query"
)
YAVAPAI = (
    "https://services1.arcgis.com/BajuNXbtZNiBKFkx/arcgis/rest/services/"
    "CountyZoning/FeatureServer/1/query"
)
GALLATIN = (
    "https://services3.arcgis.com/JuknJLoAEm9DTWXh/arcgis/rest/services/"
    "County_Zoning_Districts/FeatureServer/42/query"
)
MH_ZONING = (
    "https://services6.arcgis.com/JN2P87fjnROMhSfT/arcgis/rest/services/"
    "City_Zoning_View/FeatureServer/0/query"
)
MH_LIMITS = (
    "https://services6.arcgis.com/JN2P87fjnROMhSfT/arcgis/rest/services/"
    "Mountain_Home_City_Limits_View/FeatureServer/1/query"
)
TIMEOUT_S = 20.0

DOCS = {
    "yavapai": {
        "title": "Yavapai County Planning and Zoning Ordinance",
        "edition": "with updates through December 17, 2025 (file dated 3-31-26)",
        "url": "https://www.yavapaiaz.gov/files/sharedassets/public/v/2/development-and-permits/"
        "permits/development-services/documents/yc-zoning-code-update/2026-items/"
        "planning-and-zoning-ordinance-updated-3-31-26.pdf",
    },
    "mountain_home": {
        "title": "City of Mountain Home Zoning Ordinance",
        "edition": "Ordinance No. 2026-11, last updated April 2, 2026",
        "url": "https://www.mountainhomear.gov/utility/openPDF/cimhar/2026_Zoning_Ordinance.pdf"
        "?alt=media",
    },
    "bridger": {
        "title": "Bridger Canyon Zoning Regulation (Gallatin County, MT)",
        "edition": "adopted October 26, 1971, most recently amended February 8, 2024 "
        "(Resolution No. 2024-018)",
        # The county's own link (gallatinmt.gov/…/bc_02_08_24_0.pdf) went dead in Oct 2026;
        # the Internet Archive's copy of it, captured 2024-12-18.
        "url": "https://web.archive.org/web/20241218161838/https://www.gallatinmt.gov/sites/g/"
        "files/vyhlif606/f/pages/bc_02_08_24_0.pdf",
    },
    "baxter": {
        "title": "Baxter County Code of Ordinances, Chapter 13 (Urban / Rural Development)",
        "edition": "as published by Municode",
        "url": "https://mcclibrary.blob.core.usgovcloudapi.net/codecontent/50027/304366/"
        "Chapter%2013%20-%20Urban%20and%20Rural%20Development.pdf",
    },
}


class Citation(Model):
    doc: str  # the document's title
    edition: str
    url: str
    section: str
    page: str


class ZoningRule(Model):
    id: str  # min_lot_sqft, front_ft, rear_ft, side_ft, street_side_ft, max_height_ft, …
    label: str
    value: float | None = None  # the number, in `unit`; None for a rule stated in words
    unit: str | None = None
    text: str  # as the ordinance states it
    cite: Citation


class Zoning(Model):
    # zoned | unzoned (the source says so) | no_county_zoning (none found in the county's
    # code) | unknown
    status: str
    county: str | None = None
    jurisdiction: str | None = None
    district: str | None = None
    district_name: str | None = None
    source: str | None = None
    rules: list[ZoningRule] = []
    other_rules: list[ZoningRule] = []  # land-use law that isn't zoning (e.g. grading permits)
    notes: list[str] = []
    licence: str | None = None
    retrieved_at: str


def cite(doc: str, section: str, page: str) -> Citation:
    d = DOCS[doc]
    return Citation(doc=d["title"], edition=d["edition"], url=d["url"], section=section, page=page)


# --- Yavapai County -------------------------------------------------------------------------

# The density table printed under each residential district (§§410-413; the same numbers in
# each): min lot (sq ft), min lot width and depth, front, rear, interior side, exterior side
# setbacks (ft), max stories, max height (ft), max lot coverage (%).
YAVAPAI_DENSITY = {
    "7.5": (7_500, 75, 20, 25, 7, 10, 2, 30, 50),
    "10": (10_000, 80, 20, 25, 7, 10, 2, 30, 40),
    "12": (12_000, 90, 20, 25, 7, 10, 2, 30, 40),
    "18": (18_000, 100, 30, 30, 10, 15, 2, 30, 25),
    "25": (25_000, 130, 30, 30, 10, 15, 2, 30, 20),
    "35": (35_000, 145, 40, 40, 20, 20, 2, 30, 15),
    "70": (70_000, 200, 50, 50, 25, 30, 2, 30, 15),
    "2A": (87_120, 225, 50, 50, 25, 30, 2, 30, 10),
    "175": (175_000, 300, 50, 50, 30, 50, 2, 30, 10),
    "5A": (217_800, 325, 50, 50, 40, 50, 2, 30, 10),
    "10A": (435_600, 500, 50, 50, 50, 50, 2, 30, 5),
    "36A": (1_568_160, 500, 50, 50, 50, 50, 2, 30, 5),
}
# Each district's section, the page its table is on, its name, the densities its table lists.
YAVAPAI_DISTRICTS = {
    "R1L": ("410", "38", "Residential; Single Family Limited to site built structures only", None),
    "RMM": (
        "411",
        "39",
        "Residential; Single Family; site built, factory built and Multi-Sectional "
        "Manufactured Homes, no single-wide manufactured homes",
        None,
    ),
    "R1": (
        "412",
        "40",
        "Residential; Single Family; site built, multi-sectional and manufactured",
        None,
    ),
    "RCU": (
        "413",
        "41",
        "Residential; Single-Family; Rural",
        ("2A", "175", "5A", "10A", "36A"),
    ),
}


def yavapai_rules(code: str) -> tuple[str | None, list[ZoningRule], list[str]]:
    """(district name, rules, notes) for a Yavapai zoning code such as R1L-175."""
    use, _, dense = code.strip().partition("-")
    if use not in YAVAPAI_DISTRICTS:
        return (
            None,
            [],
            [f"Rules for {use or code} districts aren't entered yet: see the ordinance."],
        )
    section, page, name, listed = YAVAPAI_DISTRICTS[use]
    notes: list[str] = []
    if not dense:
        # §410 (and each district): "Where no Zoning/Density District has been combined, then
        # all provisions of Density District 10 shall prevail."
        dense = "10"
        notes.append(
            "No density district is combined with this zoning, so Density District 10 applies "
            f"(§{section}, p. 35-41)."
        )
    row = YAVAPAI_DENSITY.get(dense)
    if row is None or (listed and dense not in listed):
        return name, [], [f"Density district {dense} isn't in the §{section} table entered here."]
    lot, width, front, rear, side, street, stories, height, cover = row
    at = cite("yavapai", f"§{section} Zoning/Density Regulations, density {dense}", page)
    rules = [
        ZoningRule(id="min_lot_sqft", label="Smallest lot", value=lot, unit="sq ft",
                   text=f"{lot:,} sq ft per dwelling", cite=at),
        ZoningRule(id="min_width_ft", label="Lot width and depth", value=width, unit="ft",
                   text=f"{width} ft at least", cite=at),
        ZoningRule(id="front_ft", label="Front setback", value=front, unit="ft",
                   text=f"{front} ft", cite=at),
        ZoningRule(id="rear_ft", label="Rear setback", value=rear, unit="ft",
                   text=f"{rear} ft", cite=at),
        ZoningRule(id="side_ft", label="Side setback (interior)", value=side, unit="ft",
                   text=f"{side} ft", cite=at),
        ZoningRule(id="street_side_ft", label="Side setback (street)", value=street, unit="ft",
                   text=f"{street} ft", cite=at),
        ZoningRule(id="max_stories", label="Most storeys", value=stories, unit="storeys",
                   text=f"{stories} stories", cite=at),
        ZoningRule(id="max_height_ft", label="Tallest building", value=height, unit="ft",
                   text=f"{height} ft (when given in stories and feet, the feet govern: §540)",
                   cite=at),
        ZoningRule(id="max_coverage_pct", label="Most lot coverage", value=cover, unit="%",
                   text=f"{cover}% of the lot", cite=at),
        ZoningRule(id="building_spacing_ft", label="Space between buildings", value=5, unit="ft",
                   text="Min Building Spacing is 5 Feet all classes", cite=at),
        ZoningRule(
            id="dwelling",
            label="Main dwelling",
            text="Dwelling unit (site built) for one (1) family on any one (1) lot"
            if use == "R1L"
            else f"{name}; all R1L uses also allowed",
            cite=cite("yavapai", "§410.A" if use == "R1L" else f"§{section}.A",
                      "35" if use == "R1L" else page),
        ),
        ZoningRule(
            id="adu",
            label="Accessory dwellings",
            value=1000,
            unit="sq ft each",
            text="One attached and one detached ADU, each up to 1,000 sq ft of interior "
            "habitable area; one more detached ADU up to 1,500 sq ft on a lot of an acre or "
            "more. Rear and side setbacks 5 ft; the front setback as for the house.",
            cite=cite("yavapai", "§537.A, §537.B.1, §537.B.3", "96-97"),
        ),
    ]  # fmt: skip
    if use == "R1L" or use in ("RMM", "R1", "RCU"):
        rules.append(
            ZoningRule(
                id="farm_animals_min_sqft",
                label="Farm animals",
                value=70_000,
                unit="sq ft lot",
                text="Farm animals on lots of no less than 70,000 sq ft, up to the Allowed "
                "Animal Chart (§501.E), swine no more than 5; barns and stables keep the "
                "dwelling's setbacks. Up to 8 chickens (no roosters) on smaller lots.",
                cite=cite("yavapai", "§410.G.1" + ("" if use == "R1L" else f" (via §{section}.A)"),
                          "35-36"),
            )
        )  # fmt: skip
    if use == "RCU":
        notes.append("RCU: no lot or parcel zoned RCU may be under 2 acres (§413, p. 41).")
    return name, rules, notes


# --- Mountain Home, AR ----------------------------------------------------------------------

# Article, page, name, min lot (sq ft) and its use, min width (ft); setbacks are the same in
# all three: front 30, side 10, street side 25, rear 25 ft; 3 stories and 50 ft.
MH_DISTRICTS = {
    "R-1": ("3-1-1", "10", "Residential R-1 (single-family dwellings)", 7_500, "Single-family"),
    "R-1A": ("3-1-2", "11", "Residential R-1A (two-family dwellings)", 10_000, "Two-family"),
    "R-2": (
        "3-1-3",
        "12",
        "Residential R-2 (single-, two- and multi-family, up to four units a structure)",
        7_500,
        "Single family",
    ),
}


def mh_rules(code: str) -> tuple[str | None, list[ZoningRule], list[str]]:
    d = MH_DISTRICTS.get(code)
    if d is None:
        return None, [], [f"Rules for the city's {code} district aren't entered yet."]
    art, page, name, lot, kind = d
    at = cite("mountain_home", f"Article {art}", page)
    rules = [
        ZoningRule(id="min_lot_sqft", label="Smallest lot", value=lot, unit="sq ft",
                   text=f"{kind} {lot:,} square feet", cite=at),
        ZoningRule(id="min_width_ft", label="Lot width", value=75, unit="ft",
                   text=f"{kind} 75 feet (at the front yard building line)", cite=at),
        ZoningRule(id="front_ft", label="Front setback", value=30, unit="ft",
                   text="Minimum of 30 feet from property line", cite=at),
        ZoningRule(id="side_ft", label="Side setback", value=10, unit="ft",
                   text="Minimum of 10 feet from each property line", cite=at),
        ZoningRule(id="street_side_ft", label="Side setback (street)", value=25, unit="ft",
                   text="Minimum of 25 feet from property line", cite=at),
        ZoningRule(id="rear_ft", label="Rear setback", value=25, unit="ft",
                   text="Minimum of 25 feet from property line or center of alley if one "
                   "exists", cite=at),
        ZoningRule(id="max_stories", label="Most storeys", value=3, unit="storeys",
                   text="3 stories", cite=at),
        ZoningRule(id="max_height_ft", label="Tallest building", value=50, unit="ft",
                   text="Maximum height of a structure shall be 3 stories and not exceed 50 "
                   "feet", cite=at),
    ]  # fmt: skip
    notes = [
        "Which uses are allowed is in the ordinance's Appendix A, which isn't in the published "
        "text: uses (homes, ADUs, animals) are unknown here."
    ]
    return name, rules, notes


# --- Baxter County, AR ----------------------------------------------------------------------

BAXTER_GRADING = ZoningRule(
    id="grading_permit_acres",
    label="Site development permit",
    value=1,
    unit="acre",
    text="No person shall conduct clearing or grading activity that would require the "
    "uncovering of one acre or more without first obtaining a site development permit from "
    "Baxter County. Not required for nursery and agricultural operations, or an individual "
    "land owner for personal use where the area disturbed is no closer than 300 feet to a "
    "navigable waterway.",
    cite=cite("baxter", "§1320.01(2)(a)-(b)", "13-5"),
)


# --- Lookups --------------------------------------------------------------------------------


async def _features(client: httpx.AsyncClient, url: str, lat: float, lon: float, fields: str):
    params = {
        "geometry": f"{lon:.6f},{lat:.6f}",
        "geometryType": "esriGeometryPoint",
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": fields,
        "returnGeometry": "false",
        "f": "json",
    }
    res = await client.get(url, params=params, timeout=TIMEOUT_S)
    if res.status_code != 200:
        raise AdapterError(f"{url.split('/services/')[-1]} answered {res.status_code}")
    data = res.json()
    if "error" in data:
        raise AdapterError(str(data["error"].get("message", data["error"])))
    return [f.get("attributes") or {} for f in data.get("features", [])]


async def county_at(client: httpx.AsyncClient, lat: float, lon: float) -> tuple[str, str] | None:
    """(5-digit county FIPS, name) from the Census Bureau's TIGERweb, or None."""
    rows = await _features(client, COUNTIES, lat, lon, "GEOID,NAME")
    if not rows:
        return None
    return str(rows[0].get("GEOID")), str(rows[0].get("NAME"))


async def zoning_at(client: httpx.AsyncClient, lat: float, lon: float) -> Zoning:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    try:
        county = await county_at(client, lat, lon)
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return Zoning(
            status="unknown", notes=[f"Couldn't tell the county ({err})"], retrieved_at=now
        )
    if county is None:
        return Zoning(status="unknown", notes=["Not in a US county."], retrieved_at=now)
    fips, name = county
    try:
        if fips == "04025":
            return await _yavapai(client, lat, lon, name, now)
        if fips == "30031":
            return await _gallatin(client, lat, lon, name, now)
        if fips == "05005":
            return await _baxter(client, lat, lon, name, now)
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return Zoning(
            status="unknown",
            county=name,
            notes=[f"The zoning source didn't answer ({err}); try again."],
            retrieved_at=now,
        )
    return Zoning(
        status="unknown",
        county=name,
        notes=[
            f"Havenland doesn't read zoning for {name} yet. Ask the county's planning office, "
            "or check its zoning map and ordinance."
        ],
        retrieved_at=now,
    )


async def _yavapai(client, lat, lon, county, now) -> Zoning:
    rows = await _features(client, YAVAPAI, lat, lon, "ZONING,ZONE_USE,ZONE_DENSE")
    source = "Yavapai County zoning layer (CountyZoning)"
    licence = (
        "Yavapai County publishes this layer for non-commercial use (A.R.S. 39-121.03 for "
        "commercial use)."
    )
    code = str(rows[0].get("ZONING") or "").strip() if rows else ""
    if not code:
        return Zoning(status="unknown", county=county, source=source, licence=licence,
                      notes=["The county's layer has no zoning at this point."],
                      retrieved_at=now)  # fmt: skip
    if code == "INC":
        return Zoning(
            status="unknown",
            county=county,
            jurisdiction="an incorporated town",
            source=source,
            licence=licence,
            notes=["Inside an incorporated town: the town's own zoning applies, and Havenland "
                   "doesn't read it yet."],
            retrieved_at=now,
        )  # fmt: skip
    name, rules, notes = yavapai_rules(code)
    return Zoning(
        status="zoned",
        county=county,
        jurisdiction="Yavapai County (unincorporated)",
        district=code,
        district_name=name,
        source=source,
        rules=rules,
        notes=notes
        + [
            "The density row may not apply to a non-conforming parcel, or where a platted "
            "subdivision or Planned Area Development sets its own; private covenants (CC&Rs) "
            "aren't checked."
        ],
        licence=licence,
        retrieved_at=now,
    )


async def _gallatin(client, lat, lon, county, now) -> Zoning:
    rows = await _features(client, GALLATIN, lat, lon, "DISTRICT_N,INNERZONE,ZONED")
    source = "Gallatin County zoning districts layer"
    if not rows:
        return Zoning(status="unknown", county=county, source=source,
                      notes=["No district at this point: likely inside a city, whose zoning "
                             "Havenland doesn't read yet."],
                      retrieved_at=now)  # fmt: skip
    a = rows[0]
    if str(a.get("INNERZONE") or "").upper() == "UNZ" or str(a.get("ZONED") or "").upper() == (
        "UNZONED"
    ):
        return Zoning(
            status="unzoned",
            county=county,
            jurisdiction="Gallatin County",
            source=source,
            notes=[
                "The county's own zoning layer marks this land UNZONED. Subdivision, floodplain, "
                "septic and building rules still apply."
            ],
            retrieved_at=now,
        )
    area = str(a.get("DISTRICT_N") or "").strip()
    code = str(a.get("INNERZONE") or "").strip()
    if area.upper() == "BRIDGER CANYON" and code:
        name, rules, notes = bridger_rules(code)
        return Zoning(
            status="zoned",
            county=county,
            jurisdiction="Bridger Canyon Zoning District (Gallatin County)",
            district=code,
            district_name=name or "Bridger Canyon",
            source=source,
            rules=rules,
            notes=notes,
            retrieved_at=now,
        )
    return Zoning(
        status="zoned",
        county=county,
        jurisdiction=f"{area.title()} Zoning District (Gallatin County)"
        if area
        else "Gallatin County",
        district=code or area or None,
        district_name=area.title() or None,
        source=source,
        notes=["This district's rules aren't entered yet: see the district's regulations."],
        retrieved_at=now,
    )


# --- Bridger Canyon Zoning District (Gallatin County, MT) ------------------------------------

# The county layer's codes in Bridger Canyon: AE or RF, with the PUD density the 1989 zoning map
# designates ("AEPD20", "RF-PD-20"); B-2, B-3, B-4 and PLI for the base area and public land.
BRIDGER_DISTRICTS = {
    "AE": ("Agriculture Exclusive", "4"),
    "RF": ("Recreation and Forestry", "5"),
}


def bridger_rules(code: str) -> tuple[str | None, list[ZoningRule], list[str]]:
    """(district name, rules, notes) for a Bridger Canyon code such as AEPD20 or RF-PD-20."""
    raw = code.upper().replace(" ", "")
    m = re.match(r"^(AE|RF)-?(?:PD-?(\d+))?$", raw)
    if not m:
        return (
            None,
            [],
            [
                f"Bridger Canyon district {code}: its rules (base-area business, public lands) "
                "aren't entered yet; see the Bridger Canyon Zoning Regulation."
            ],
        )
    base, pud = m.group(1), m.group(2)
    name, sec = BRIDGER_DISTRICTS[base]
    req = f"§{sec}.4"
    lot_page, height_page = ("22", "22-23") if base == "AE" else ("26", "26-27")
    lines = "All property lines 25 feet"
    rules = [
        ZoningRule(id="min_lot_sqft", label="Smallest parcel", value=40 * 43_560, unit="sq ft",
                   text="40 acres, except parcels created by a PUD (Section 11); the last parcel "
                   "of a division may round off if within 10% of 40 acres",
                   cite=cite("bridger", f"{req}.a", lot_page)),
        ZoningRule(id="front_ft", label="Setback from property lines", value=25, unit="ft",
                   text=lines, cite=cite("bridger", f"{req}.b", lot_page)),
        ZoningRule(id="side_ft", label="Side setback", value=25, unit="ft", text=lines,
                   cite=cite("bridger", f"{req}.b", lot_page)),
        ZoningRule(id="rear_ft", label="Rear setback", value=25, unit="ft", text=lines,
                   cite=cite("bridger", f"{req}.b", lot_page)),
        ZoningRule(id="road_setback_ft", label="Setback from a public road", value=125,
                   unit="ft", text="Public road right-of-way or road easement 125 feet",
                   cite=cite("bridger", f"{req}.b", lot_page)),
        ZoningRule(id="water_setback_ft", label="Setback from a stream", value=150, unit="ft",
                   text="Watercourse ordinary high water mark 150 feet; may be reduced with an "
                   "approved Watercourse Mitigation Plan (§12.10)",
                   cite=cite("bridger", f"{req}.b", lot_page)),
        ZoningRule(id="max_height_ft", label="Tallest building", value=35, unit="ft",
                   text="35 feet with a roof pitch of 1:4 or steeper; 25 feet with a flatter "
                   "roof; chimneys and cupolas up to 3 feet above",
                   cite=cite("bridger", f"{req}.c", height_page)),
        ZoningRule(id="dwelling", label="Main dwelling",
                   text="One principal single-family dwelling unit on each parcel created in "
                   "conformance with the regulation or existing at its original adoption",
                   cite=cite("bridger", "§4.2.b" if base == "AE" else "§5.2.a",
                             "21" if base == "AE" else "25")),
        ZoningRule(id="slope_max_pct", label="Steepest ground to build on", value=30, unit="%",
                   text="No buildings on portions of a lot over 30 percent slope; driveways and "
                   "roads not on cross slopes over 30 percent; no building may break the "
                   "ridgeline silhouette seen from an arterial road",
                   cite=cite("bridger", "§12.4", "63")),
        ZoningRule(id="foundation", label="Foundations",
                   text="All dwelling units including mobile homes and pre-fabricated structures "
                   "on permanent foundations (mortar or concrete); tie-downs, cinderblocks or "
                   "platforms don't count",
                   cite=cite("bridger", "§12.8", "65")),
    ]  # fmt: skip
    if base == "AE":
        rules.append(
            ZoningRule(id="adu", label="Accessory dwellings", value=1200, unit="sq ft",
                       text="One accessory dwelling unit, up to 1,200 sq ft of livable floor "
                       "area, within 150 ft of the house, sharing its meter and driveway; not "
                       "rented or sold separately",
                       cite=cite("bridger", "§4.2.c, §12.2", "21, 61-62"))
        )  # fmt: skip
    notes = []
    if base == "RF":
        notes.append("RF lists no accessory dwelling unit among its permitted uses (§5.2, p. 25).")
    if pud:
        notes.append(
            f"The county layer codes this land {code}: {base} with a planned-unit-development "
            f"density of {pud} on the zoning map, read by Havenland as one dwelling per {pud} "
            "acres through a PUD (Section 11). Density rights are as designated on the Bridger "
            "Canyon Zoning Map of February 23, 1989 (§11.9.b(1), p. 55), kept by the Clerk and "
            "Recorder: confirm with Gallatin County Planning."
        )
    notes.append(
        "The official zoning map in the Clerk and Recorder's office is the final authority "
        "(§1.5, p. 5); the county's GIS layer is a copy."
    )
    return f"{name} ({base})", rules, notes


def _mh_code(raw: str) -> str:
    """The city layer writes districts with a space ("R 2", "R 1A"); the ordinance with a dash."""
    return re.sub(r"^([A-Z])\s+", r"\1-", raw.strip())


async def _baxter(client, lat, lon, county, now) -> Zoning:
    inside = await _features(client, MH_LIMITS, lat, lon, "OBJECTID")
    if inside:
        rows = await _features(client, MH_ZONING, lat, lon, "Zone")
        raw = str(rows[0].get("Zone") or "").strip() if rows else ""
        source = "City of Mountain Home zoning layer"
        if not raw or raw == "None":
            return Zoning(status="unknown", county=county, jurisdiction="City of Mountain Home",
                          source=source,
                          notes=["Inside Mountain Home, but the city's layer has no zone for "
                                 "this parcel."],
                          retrieved_at=now)  # fmt: skip
        code = _mh_code(raw)
        name, rules, notes = mh_rules(code)
        return Zoning(
            status="zoned",
            county=county,
            jurisdiction="City of Mountain Home",
            district=code,
            district_name=name,
            source=source,
            rules=rules,
            notes=notes
            + [
                "The city's zoning applies within the entire city limits (Art. 1-2, p. 6). The "
                "city's layer has gaps and a few garbled rows: confirm with the city."
            ],
            retrieved_at=now,
        )
    return Zoning(
        status="no_county_zoning",
        county=county,
        jurisdiction="Baxter County (unincorporated)",
        source="Baxter County Code of Ordinances, Chapter 13",
        other_rules=[BAXTER_GRADING],
        notes=[
            "Outside Mountain Home's city limits. Baxter County's code (Chapter 13, Article II) "
            "restates the state law that lets a county adopt zoning, and adopts no zoning map or "
            "districts. Confirm with the county's planning office; deed restrictions may still "
            "apply."
        ],
        retrieved_at=now,
    )
