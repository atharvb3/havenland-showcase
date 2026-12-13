"""Soil map: SSURGO map-unit polygons around a site or parcel, each with NRCS ratings.

Two Soil Data Access queries: the map-unit polygons clipped to a box (and, with a parcel, each
polygon's area inside it), then the dominant component of every map unit with NRCS's own
interpretations for septic fields, a house without a basement, an unpaved road and a
ground-mounted solar array, each with the reasons behind it. Nothing here is estimated; the
parcel shares are areas from the survey's own polygons.
"""

import hashlib
import json
import math
import re
from pathlib import Path

import httpx
from pydantic import BaseModel

from app.adapters import ssurgo
from app.adapters.base import AdapterError, now_iso
from app.land import M_PER_DEG

SOURCE = "USDA NRCS Soil Data Access (SSURGO map units and interpretations)"
VERSION = "v3"  # v3: pond floor and dam fill ratings

# What each map can be coloured by: our key -> NRCS interpretation (rule) name.
RULES = {
    "septic": "ENG - Septic Tank Absorption Fields",
    "dwelling": "ENG - Dwellings W/O Basements",
    "road": "ENG - Unpaved Local Roads and Streets",
    "solar": "ENG - Ground-based Solar Arrays, Soil-based Anchor Systems",
    # Ponds: how much the floor seeps, and the soil as dam fill (NRCS's WMS rules).
    "pond": "WMS - Pond Reservoir Area",
    "embankment": "WMS - Embankments, Dikes, and Levees",
}

HALF_M = 600.0  # the half-width around a site: the 3D view's detailed land square
MARGIN_M = 120.0  # around a parcel
MAX_HALF_M = 2500.0  # a 5 km box at most; SDA answers slowly beyond that

POLYGONS = """
SELECT p.mukey, mu.musym, mu.muname,
  p.mupolygongeo.STIntersection(geometry::STGeomFromText('{box}', 4326)).STAsText() AS wkt,
  {parcel_area} AS parcel_area
FROM mupolygon p
INNER JOIN mapunit mu ON mu.mukey = p.mukey
WHERE p.mupolygongeo.STIntersects(geometry::STGeomFromText('{box}', 4326)) = 1
"""

PARCEL_AREA = (
    "p.mupolygongeo.STIntersection(geometry::STGeomFromText('{ring}', 4326).MakeValid()).STArea()"
)

# The largest major component of each map unit, and its rating under each rule with up to three
# reasons (the rule's sub-rules that limit this soil, worst first). Topsoil: the bottom of its
# surface horizons (O and A, not transitional AB) within the top 30 cm, in cm; and the bottom of
# its first layer, for older surveys that number layers (H1, H2...) instead of naming them.
UNITS = """
SELECT mu.mukey, mu.farmlndcl, c.compname, c.comppct_r, c.drainagecl, c.hydgrp,
  (SELECT MAX(h.hzdepb_r) FROM chorizon h WHERE h.cokey = c.cokey AND h.hzdept_r < 30
     AND (h.hzname LIKE 'A%' OR h.hzname LIKE 'O%') AND h.hzname NOT LIKE 'AB%') AS topsoil_cm,
  (SELECT MIN(h.hzdepb_r) FROM chorizon h WHERE h.cokey = c.cokey AND h.hzdept_r = 0)
    AS surface_cm,
  ci.mrulename, ci.interphrc AS rating,
  (SELECT STRING_AGG(r.reason, '; ') FROM (
     SELECT TOP 3 r0.interphrc AS reason FROM cointerp r0
     WHERE r0.cokey = c.cokey AND r0.mrulename = ci.mrulename AND r0.ruledepth = 1
       AND r0.interphr > 0
     GROUP BY r0.interphrc ORDER BY MAX(r0.interphr) DESC
   ) r) AS reasons
FROM mapunit mu
CROSS APPLY (
  SELECT TOP 1 c0.cokey, c0.compname, c0.comppct_r, c0.drainagecl, c0.hydgrp FROM component c0
  WHERE c0.mukey = mu.mukey AND c0.majcompflag = 'Yes' ORDER BY c0.comppct_r DESC
) c
LEFT JOIN cointerp ci ON ci.cokey = c.cokey AND ci.ruledepth = 0 AND ci.mrulename IN ({rules})
WHERE mu.mukey IN ({mukeys})
"""


class SoilRating(BaseModel):
    rating: str | None = None  # NRCS's class, e.g. "Very limited"; None when not rated
    reasons: list[str] = []


class SoilUnit(BaseModel):
    mukey: str
    symbol: str | None
    name: str | None
    farmland_class: str | None
    component: str | None  # the largest major component, which the ratings describe
    pct_of_map_unit: int | None
    drainage: str | None
    hydrologic_group: str | None
    # Topsoil depth, cm: to the bottom of the O and A horizons where the survey names them
    # ("horizons"), else to the bottom of its first layer ("surface layer"); None without either.
    topsoil_cm: float | None = None
    topsoil_basis: str | None = None
    ratings: dict[str, SoilRating]
    parcel_pct: float | None = None  # share of the drawn parcel, from the survey's polygons


class SoilMap(BaseModel):
    box: tuple[float, float, float, float]  # west, south, east, north
    units: list[SoilUnit]
    features: dict  # GeoJSON FeatureCollection; each feature's properties carry its mukey
    parcel_unmapped_pct: float | None = None  # parcel area the survey has no polygon for
    source: str = SOURCE
    retrieved_at: str
    note: str | None = None


# --- geometry ---------------------------------------------------------------------------


def box_around(
    lat: float, lon: float, ring: list[tuple[float, float]] | None
) -> tuple[float, float, float, float]:
    """A square-ish box: ±HALF_M around the site, grown to hold the parcel plus a margin."""
    m_lon = M_PER_DEG * math.cos(math.radians(lat))
    west, east = lon - HALF_M / m_lon, lon + HALF_M / m_lon
    south, north = lat - HALF_M / M_PER_DEG, lat + HALF_M / M_PER_DEG
    if ring:
        west = min(west, min(p[0] for p in ring) - MARGIN_M / m_lon)
        east = max(east, max(p[0] for p in ring) + MARGIN_M / m_lon)
        south = min(south, min(p[1] for p in ring) - MARGIN_M / M_PER_DEG)
        north = max(north, max(p[1] for p in ring) + MARGIN_M / M_PER_DEG)
    if (east - west) * m_lon > 2 * MAX_HALF_M or (north - south) * M_PER_DEG > 2 * MAX_HALF_M:
        raise AdapterError("The parcel is too large for the soil map (5 km across at most)")
    return (round(west, 6), round(south, 6), round(east, 6), round(north, 6))


def ring_wkt(ring: list[tuple[float, float]]) -> str:
    pts = list(ring) + [ring[0]]
    return "POLYGON((" + ", ".join(f"{x:.7f} {y:.7f}" for x, y in pts) + "))"


def box_wkt(box: tuple[float, float, float, float]) -> str:
    w, s, e, n = box
    return ring_wkt([(w, s), (e, s), (e, n), (w, n)])


def planar_area(ring: list[tuple[float, float]]) -> float:
    """Shoelace area in square degrees: the same units as SQL Server's geometry STArea()."""
    total = 0.0
    for i, (x0, y0) in enumerate(ring):
        x1, y1 = ring[(i + 1) % len(ring)]
        total += x0 * y1 - x1 * y0
    return abs(total) / 2


_NUMBER_PAIR = re.compile(r"^\s*(-?[\d.]+(?:[eE]-?\d+)?)\s+(-?[\d.]+(?:[eE]-?\d+)?)")


def _nest(text: str, i: int) -> tuple[list, int]:
    """Parse '( ... )' starting at text[i] == '(' into nested lists; leaves are [x, y]."""
    out: list = []
    i += 1
    start = i
    while i < len(text):
        ch = text[i]
        if ch == "(":
            child, i = _nest(text, i)
            out.append(child)
            start = i
            continue
        if ch in ",)":
            chunk = text[start:i].strip()
            if chunk:
                m = _NUMBER_PAIR.match(chunk)
                if not m:
                    raise ValueError(f"bad coordinate {chunk!r}")
                out.append([round(float(m[1]), 6), round(float(m[2]), 6)])
            if ch == ")":
                return out, i + 1
            start = i + 1
        i += 1
    raise ValueError("unbalanced parentheses")


def wkt_polygons(wkt: str) -> list[list[list[list[float]]]]:
    """POLYGON, MULTIPOLYGON or a GEOMETRYCOLLECTION of them -> GeoJSON polygon coordinates.
    Lines and points (an intersection's slivers along the box edge) are dropped."""
    polygons: list = []
    for m in re.finditer(r"(MULTIPOLYGON|POLYGON)\s*(EMPTY|\()", wkt):
        if m[2] == "EMPTY":
            continue
        body, _ = _nest(wkt, m.end() - 1)
        if m[1] == "POLYGON":
            polygons.append(body)
        else:
            polygons.extend(body)
    return [
        [ring for ring in poly if len(ring) >= 4] for poly in polygons if poly and len(poly[0]) >= 4
    ]


# --- fetch ------------------------------------------------------------------------------


def _key(box: tuple, ring: list[tuple[float, float]] | None) -> str:
    raw = json.dumps([VERSION, box, ring])
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def _int(v: object) -> int | None:
    try:
        return int(float(v))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def _float(v: object) -> float | None:
    try:
        return float(v)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


async def soil_map(
    client: httpx.AsyncClient,
    data_dir: Path,
    lat: float,
    lon: float,
    ring: list[tuple[float, float]] | None = None,
) -> SoilMap:
    box = box_around(lat, lon, ring)
    path = data_dir / "soils" / f"map_{_key(box, ring)}.json"
    if path.exists():
        return SoilMap.model_validate_json(path.read_text(encoding="utf-8"))

    # Only validated floats are formatted into the SQL.
    parcel_area = PARCEL_AREA.format(ring=ring_wkt(ring)) if ring else "NULL"
    rows = await ssurgo.query(client, POLYGONS.format(box=box_wkt(box), parcel_area=parcel_area))
    features = []
    meta: dict[str, dict] = {}
    in_parcel: dict[str, float] = {}
    for r in rows:
        mukey = str(r.get("mukey") or "")
        if not mukey.isdigit():
            continue
        polys = wkt_polygons(r.get("wkt") or "")
        if polys:
            geometry = (
                {"type": "Polygon", "coordinates": polys[0]}
                if len(polys) == 1
                else {"type": "MultiPolygon", "coordinates": polys}
            )
            features.append(
                {"type": "Feature", "properties": {"mukey": mukey}, "geometry": geometry}
            )
        meta.setdefault(mukey, {"symbol": r.get("musym"), "name": r.get("muname")})
        area = r.get("parcel_area")
        if area not in (None, ""):
            in_parcel[mukey] = in_parcel.get(mukey, 0.0) + float(area)

    if not meta:
        result = SoilMap(
            box=box,
            units=[],
            features={"type": "FeatureCollection", "features": []},
            retrieved_at=now_iso(),
            note="No SSURGO soil survey here (unsurveyed area, water, or outside US)",
        )
    else:
        result = SoilMap(
            box=box,
            units=await _units(client, meta, ring, in_parcel),
            features={"type": "FeatureCollection", "features": features},
            retrieved_at=now_iso(),
            note="Ratings are NRCS's, for each map unit's largest major component",
        )
        if ring:
            total = planar_area(ring)
            mapped = sum(u.parcel_pct or 0 for u in result.units)
            result.parcel_unmapped_pct = round(max(0.0, 100 - mapped), 1) if total else None
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(result.model_dump_json(), encoding="utf-8")
    return result


async def _units(
    client: httpx.AsyncClient,
    meta: dict[str, dict],
    ring: list[tuple[float, float]] | None,
    in_parcel: dict[str, float],
) -> list[SoilUnit]:
    rules = ", ".join(f"'{name}'" for name in RULES.values())
    mukeys = ", ".join(f"'{k}'" for k in sorted(meta))  # digits only, checked above
    rows = await ssurgo.query(client, UNITS.format(rules=rules, mukeys=mukeys))
    by_rule = {name: key for key, name in RULES.items()}
    total = planar_area(ring) if ring else 0.0

    def share(mukey: str) -> float | None:
        area = in_parcel.get(mukey)
        return round(100 * area / total, 1) if total and area is not None else None

    units = {
        mukey: SoilUnit(
            mukey=mukey,
            symbol=m["symbol"],
            name=m["name"],
            farmland_class=None,
            component=None,
            pct_of_map_unit=None,
            drainage=None,
            hydrologic_group=None,
            ratings={key: SoilRating() for key in RULES},
            parcel_pct=share(mukey),
        )
        for mukey, m in meta.items()
    }
    for r in rows:
        unit = units.get(str(r.get("mukey") or ""))
        if unit is None:
            continue
        # The component columns repeat on every rule's row.
        unit.farmland_class = r.get("farmlndcl") or None
        unit.component = r.get("compname") or None
        unit.pct_of_map_unit = _int(r.get("comppct_r"))
        unit.drainage = r.get("drainagecl") or None
        unit.hydrologic_group = r.get("hydgrp") or None
        named, first = _float(r.get("topsoil_cm")), _float(r.get("surface_cm"))
        unit.topsoil_cm = named if named is not None else first
        unit.topsoil_basis = (
            "horizons" if named is not None else "surface layer" if first is not None else None
        )
        key = by_rule.get(r.get("mrulename") or "")
        if key:
            reasons = [s.strip() for s in (r.get("reasons") or "").split(";") if s.strip()]
            unit.ratings[key] = SoilRating(rating=r.get("rating") or None, reasons=reasons)
    return sorted(units.values(), key=lambda u: (-(u.parcel_pct or 0), u.symbol or ""))
