"""Public and protected land at a point, from the Protected Areas Database of the United States
(PAD-US 3.0, USGS Gap Analysis Project; public domain), its "Fee" ownership layer with DOD and
tribal land, as USGS publishes it on ArcGIS Online.

A point inside a national park, a national forest, state land or tribal land isn't land a
person can buy and build on; a conservation easement on private land can forbid building. The
site card says so, with the unit's name and manager, before anything is planned there. Not being
in PAD-US doesn't prove land is private: PAD-US is a compilation and has gaps.

The code lists below are the layer's own coded-value domains (read from the service, 2026-10-31).
"""

import hashlib
import json
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

from app.adapters.base import AdapterError, check, json_of
from app.models import Model

URL = (
    "https://services.arcgis.com/v01gqwM5QqNysAAi/ArcGIS/rest/services/Fee_Manager/FeatureServer"
    "/0/query"
)
SOURCE = "USGS Gap Analysis Project, Protected Areas Database of the US (PAD-US 3.0)"
FIELDS = "Category,Own_Type,Own_Name,Mang_Type,Mang_Name,Des_Tp,Unit_Nm,Pub_Access,GAP_Sts"
CACHE_DAYS = 30
TIMEOUT_S = 20.0

TYPES = {
    "FED": "Federal", "TRIB": "American Indian Lands", "STAT": "State",
    "DIST": "Regional Agency Special District", "LOC": "Local Government",
    "NGO": "Non-Governmental Organization", "PVT": "Private", "JNT": "Joint",
    "UNK": "Unknown", "TERR": "Territorial", "DESG": "Designation",
}  # fmt: skip
DESIGNATIONS = {
    "NP": "National Park", "NM": "National Monument", "NCA": "Conservation Area",
    "NF": "National Forest", "NG": "National Grassland", "PUB": "National Public Lands",
    "NT": "National Scenic or Historic Trail", "NWR": "National Wildlife Refuge",
    "WA": "Wilderness Area", "WSR": "Wild and Scenic River", "WSA": "Wilderness Study Area",
    "MPA": "Marine Protected Area", "NRA": "National Recreation Area",
    "NSBV": "National Scenic, Botanical or Volcanic Area",
    "NLS": "National Lakeshore or Seashore", "IRA": "Inventoried Roadless Area",
    "ACEC": "Area of Critical Environmental Concern", "RNA": "Research Natural Area",
    "REC": "Recreation Management Area", "RMA": "Resource Management Area",
    "WPA": "Watershed Protection Area", "REA": "Research or Educational Area",
    "HCA": "Historic or Cultural Area", "MIT": "Mitigation Land or Bank", "MIL": "Military Land",
    "ACC": "Access Area", "SDA": "Special Designation Area",
    "PROC": "Approved or Proclamation Boundary", "FOTH": "Federal Other or Unknown",
    "ND": "Not Designated", "TRIBL": "Native American Land Area", "SP": "State Park",
    "SW": "State Wilderness", "SCA": "State Conservation Area", "SREC": "State Recreation Area",
    "SHCA": "State Historic or Cultural Area", "SRMA": "State Resource Management Area",
    "SOTH": "State Other or Unknown", "LP": "Local Park", "LCA": "Local Conservation Area",
    "LREC": "Local Recreation Area", "LHCA": "Local Historic or Cultural Area",
    "LRMA": "Local Resource Management Area", "LOTH": "Local Other or Unknown",
    "PCON": "Private Conservation", "PPRK": "Private Park",
    "PREC": "Private Recreation or Education", "PHCA": "Private Historic or Cultural",
    "PAGR": "Private Agricultural", "PRAN": "Private Ranch", "PFOR": "Private Forest Stewardship",
    "POTH": "Private Other or Unknown", "CONE": "Conservation Easement",
    "RECE": "Recreation or Education Easement", "HCAE": "Historic or Cultural Easement",
    "AGRE": "Agricultural Easement", "RANE": "Ranch Easement",
    "FORE": "Forest Stewardship Easement", "OTHE": "Other Easement", "UNKE": "Unknown Easement",
    "UNK": "Unknown", "OCS": "Outer Continental Shelf Area", "FACY": "Facility",
}  # fmt: skip
ACCESS = {"OA": "Open Access", "RA": "Restricted Access", "XA": "Closed", "UK": "Unknown"}
PUBLIC_OWNERS = {"FED", "STAT", "LOC", "DIST", "TRIB", "TERR", "JNT"}


class ProtectedArea(Model):
    name: str | None
    designation: str | None  # in words, from the layer's domain
    owner_type: str | None
    manager: str | None  # the managing agency's code as PAD-US writes it ("NPS", "USFS")
    manager_type: str | None
    access: str | None
    gap_status: str | None  # 1-2: managed for biodiversity; 3: multiple use; 4: no mandate
    category: str | None  # Fee (ownership) or Easement


class Protected(Model):
    # public: owned by a government or a tribe; easement: private, with a recorded easement;
    # none: not in PAD-US (not proof it's private); unknown: the service didn't answer.
    status: str
    areas: list[ProtectedArea] = []
    warning: str | None = None
    source: str = SOURCE
    retrieved_at: str
    note: str | None = None


def _area(a: dict) -> ProtectedArea:
    def text(k: str) -> str | None:
        v = a.get(k)
        return str(v).strip() or None if v is not None else None

    return ProtectedArea(
        name=text("Unit_Nm"),
        designation=DESIGNATIONS.get(a.get("Des_Tp") or "", text("Des_Tp")),
        owner_type=TYPES.get(a.get("Own_Type") or "", text("Own_Type")),
        manager=text("Mang_Name"),
        manager_type=TYPES.get(a.get("Mang_Type") or "", text("Mang_Type")),
        access=ACCESS.get(a.get("Pub_Access") or "", text("Pub_Access")),
        gap_status=text("GAP_Sts"),
        category=text("Category"),
    )


def read(data: dict, now: str) -> Protected:
    rows = [f.get("attributes") or {} for f in data.get("features") or []]
    areas = [_area(a) for a in rows]
    public = [a for a, raw in zip(areas, rows, strict=True) if raw.get("Own_Type") in PUBLIC_OWNERS]
    easement = [a for a in areas if (a.category or "").lower() == "easement"]
    if public:
        a = public[0]
        what = " ".join(x for x in (a.name, f"({a.designation})" if a.designation else None) if x)
        return Protected(
            status="public",
            areas=areas,
            warning=f"This point is in {what or 'public land'}, {a.owner_type or 'public'} land"
            f"{f' managed by {a.manager}' if a.manager else ''}: not land to buy and build on. "
            "Move the pin to the parcel you mean, or check the boundary with the agency.",
            retrieved_at=now,
        )
    if easement:
        a = easement[0]
        return Protected(
            status="easement",
            areas=areas,
            warning=f"PAD-US maps a {a.designation or 'conservation easement'} here"
            f"{f' ({a.name})' if a.name else ''}: an easement can limit or forbid building. "
            "Read the recorded easement before planning.",
            retrieved_at=now,
        )
    return Protected(
        status="none",
        areas=areas,
        retrieved_at=now,
        note="Not in PAD-US's public or protected land. PAD-US is a compilation and has gaps: "
        "it doesn't prove the land is private or free of easements.",
    )


async def protected_at(
    client: httpx.AsyncClient, data_dir: Path, lat: float, lon: float
) -> Protected:
    key = hashlib.sha1(f"v1|{lat:.5f}|{lon:.5f}".encode()).hexdigest()[:16]
    path = data_dir / "protected" / f"{key}.json"
    if path.exists() and (time.time() - path.stat().st_mtime) / 86400 < CACHE_DAYS:
        return Protected.model_validate_json(path.read_text(encoding="utf-8"))
    now = datetime.now(UTC).isoformat(timespec="seconds")
    params = {
        "geometry": f"{lon},{lat}",
        "geometryType": "esriGeometryPoint",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": FIELDS,
        "returnGeometry": "false",
        "f": "json",
    }
    try:
        res = check(await client.get(URL, params=params, timeout=TIMEOUT_S), "PAD-US")
        data = json_of(res, "PAD-US")
        if not isinstance(data, dict) or "error" in data:
            raise AdapterError(f"PAD-US error: {str(data.get('error', data))[:200]}")
    except (AdapterError, httpx.HTTPError) as err:
        return Protected(
            status="unknown",
            retrieved_at=now,
            note=f"PAD-US didn't answer ({str(err) or type(err).__name__}); reload to retry.",
        )
    out = read(data, now)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out.model_dump()), encoding="utf-8")
    return out
