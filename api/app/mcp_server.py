"""Havenland as an MCP server: ask Claude (Desktop, Code, or any MCP client) about a piece of
land, and it answers from Havenland's own engine, sources and unknowns included.

Each tool calls the running Havenland API (HAVENLAND_API_URL, default http://127.0.0.1:8000),
so the answers are the app's: the same caches, the same sources, the same "unknown" where data
is missing. The model proposes; the engine measures. Nothing here computes a number the API
doesn't, except the land scout's scoring (the same rules as web/src/scout/score.ts).

Run (stdio, Windows PowerShell): api\\.venv\\Scripts\\python -m app.mcp_server
Claude Desktop / Code config: see docs/MCP.md.
"""

import math
import os
from typing import Any

import httpx
from mcp.server import MCPServer

API = os.getenv("HAVENLAND_API_URL", "http://127.0.0.1:8000").rstrip("/")
TIMEOUT_S = 180.0

INSTRUCTIONS = """Havenland answers questions about rural land in the US from free public data: \
elevation and slope (USGS 3DEP), soils (USDA NRCS), flood zones (FEMA), wetlands (USFWS), \
wildfire (USFS), climate, solar (NREL), groundwater (USGS), county parcels and zoning.
Rules for answering:
- Every value comes with its source and date; quote the source when you give a number.
- A null or "unknown" value means the data isn't there. Say so; never estimate it yourself.
- Parcel outlines are the county's mapped lines, not a survey. Zoning rules are entered from the \
ordinance with section and page; the county decides.
- To find land that fits criteria across an area, use scout_area; to judge one point, \
site_facts and how_it_fits; for a property line and the assessor's acres, parcel_at."""

server = MCPServer(name="havenland", title="Havenland land data", instructions=INSTRUCTIONS)
_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(base_url=API, timeout=TIMEOUT_S)
    return _client


async def _get(path: str, **params: Any) -> Any:
    try:
        res = await client().get(path, params={k: v for k, v in params.items() if v is not None})
    except httpx.HTTPError as err:
        why = type(err).__name__
        return {"error": f"The Havenland API at {API} didn't answer ({why}). Is it running?"}
    if res.status_code >= 400:
        try:
            detail = res.json().get("detail")
        except ValueError:
            detail = res.text[:300]
        return {"error": f"Havenland answered {res.status_code}: {detail}"}
    return res.json()


@server.tool()
async def find_place(query: str) -> Any:
    """Find a place, address or "lat, lon" in the US: candidates with coordinates and how well
    each matched (exact, or approximate)."""
    return await _get("/geocode", q=query)


@server.tool()
async def site_facts(lat: float, lon: float) -> Any:
    """Everything Havenland reads for a point: elevation, slope, soil, solar yield, climate,
    growing season, wind, nearby roads, water and towns, groundwater, flood zone, wildfire,
    seismic design category and radon zone. Each field has its value (null when unknown), its
    source and when it was read."""
    return await _get("/data", lat=lat, lon=lon)


@server.tool()
async def how_it_fits(lat: float, lon: float) -> Any:
    """Pass / watch / fail / unknown checks of a point for a homestead, food growing, solar
    and small cabins, each with the rule applied, the value it's based on, its source and a
    next step (e.g. "ask for a perc test")."""
    return await _get("/fit", lat=lat, lon=lon)


@server.tool()
async def parcel_at(lat: float, lon: float) -> Any:
    """The county's (or abroad, the cadastre's) mapped parcel at a point: parcel number,
    assessor's acres and the mapped acres, legal description, zoning code and land use where
    given, a link to the record, and the outline. Owner names are never returned."""
    found = await _get("/parcels/at", lat=lat, lon=lon)
    if isinstance(found, dict) and isinstance(found.get("ring"), list):
        # The outline can be hundreds of points; keep its size and box, not every vertex.
        ring = found["ring"]
        lons = [p[0] for p in ring]
        lats = [p[1] for p in ring]
        found = {
            **{k: v for k, v in found.items() if k != "ring"},
            "outline": {"points": len(ring), "box": [min(lons), min(lats), max(lons), max(lats)]},
        }
    return found


@server.tool()
async def zoning_at(lat: float, lon: float) -> Any:
    """Zoning at a point: the district from the county's or city's own layer, and its rules as
    the ordinance states them (lot size, setbacks, height, coverage, ADUs, animals), each cited
    to section and page; "unzoned" only where a source says so; otherwise "unknown"."""
    return await _get("/zoning", lat=lat, lon=lon)


@server.tool()
async def soils_at(lat: float, lon: float) -> Any:
    """The soil map units around a point (USDA NRCS SSURGO): each unit's name, drainage,
    farmland class, topsoil depth and NRCS ratings for septic fields, a house without a
    basement, unpaved roads and ground-mounted solar, with the reasons for each rating."""
    m = await _get("/soils/map", lat=lat, lon=lon)
    if isinstance(m, dict) and "units" in m:
        m = {k: v for k, v in m.items() if k != "features"}  # polygons: too big to be useful here
    return m


@server.tool()
async def flood_and_wetlands(lat: float, lon: float, radius_m: float = 300) -> Any:
    """FEMA 100-year floodplain and USFWS wetland areas within radius_m (up to 600 m) of a
    point: how many, their zones or types, and their area; "unknown" when a source fails."""
    c = await _get("/constraints", lat=lat, lon=lon, radius_m=min(600, radius_m))
    if not isinstance(c, dict) or "flood" not in c:
        return c

    def summary(layer: dict) -> dict:
        areas = layer.get("areas") or []
        return {
            "status": layer.get("status"),
            "source": layer.get("source"),
            "count": len(areas),
            "kinds": sorted({str(a.get("label") or a.get("kind")) for a in areas})[:12],
            "note": layer.get("note"),
        }

    return {
        "radius_m": c.get("radius_m"),
        "flood": summary(c["flood"]),
        "wetlands": summary(c["wetlands"]),
        "retrieved_at": c.get("retrieved_at"),
    }


@server.tool()
async def list_sites() -> Any:
    """The sites saved in Havenland: id, name, point, and the drawn parcel's acres."""
    sites = await _get("/sites")
    if not isinstance(sites, list):
        return sites
    return [
        {
            "id": s.get("id"),
            "name": s.get("name"),
            "lat": s.get("lat"),
            "lon": s.get("lon"),
            "parcel_acres": (s.get("parcel") or {}).get("acres"),
            "has_scan": bool(s.get("splat_url")),
        }
        for s in sites
    ]


# --- Land scout -----------------------------------------------------------------------------

SHARE_LIMIT = 0.1
SOIL_SHARE = 0.5


def scout_tests(
    max_slope_pct: float,
    avoid_flood: bool,
    avoid_wetland: bool,
    max_burn_pct: float | None,
    septic: bool,
    prime: bool,
    max_road_m: float | None,
    max_town_km: float | None,
) -> list[tuple[str, str, Any]]:
    """The criteria that are on, as (id, layer, pass) — the rules of web/src/scout/score.ts."""
    t: list[tuple[str, str, Any]] = [("slope", "slope_pct", lambda v: v <= max_slope_pct)]
    if avoid_flood:
        t.append(("flood", "flood_share", lambda v: v <= SHARE_LIMIT))
    if avoid_wetland:
        t.append(("wetland", "wetland_share", lambda v: v <= SHARE_LIMIT))
    if max_burn_pct is not None:
        t.append(("burn", "burn_prob", lambda v: v <= max_burn_pct / 100))
    if septic:
        t.append(("septic", "septic_share", lambda v: v >= SOIL_SHARE))
    if prime:
        t.append(("prime", "prime_share", lambda v: v >= SOIL_SHARE))
    if max_road_m is not None:
        t.append(("road", "road_m", lambda v: v <= max_road_m))
    if max_town_km is not None:
        t.append(("town", "town_km", lambda v: v <= max_town_km))
    return t


def score_scout(scout: dict, tests: list[tuple[str, str, Any]]) -> dict:
    cols, rows, cell = scout["cols"], scout["rows"], scout["cell_m"]
    layers = scout["layers"]
    n = cols * rows
    status = [0] * n  # 1 match, 2 near, 3 no, 4 unknown
    only = {tid: 0 for tid, _, _ in tests}
    for i in range(n):
        fails = unknown = 0
        last = ""
        for tid, layer, ok in tests:
            lay = layers.get(layer) or {}
            v = lay.get("values")[i] if lay.get("status") == "ok" else None
            if v is None:
                unknown += 1
            elif not ok(v):
                fails += 1
                last = tid
        if fails == 0:
            status[i] = 4 if unknown else 1
        elif fails == 1 and not unknown:
            status[i] = 2
            only[last] += 1
        else:
            status[i] = 3
    a = cell * cell
    # Largest connected matching areas, with a point inside each.
    seen = [False] * n
    clusters = []
    for start in range(n):
        if status[start] != 1 or seen[start]:
            continue
        stack, members = [start], []
        seen[start] = True
        while stack:
            i = stack.pop()
            members.append(i)
            r, c = divmod(i, cols)
            for j in (i - 1 if c else -1, i + 1 if c < cols - 1 else -1,
                      i - cols if r else -1, i + cols if r < rows - 1 else -1):  # fmt: skip
                if j >= 0 and not seen[j] and status[j] == 1:
                    seen[j] = True
                    stack.append(j)
        clusters.append(members)
    clusters.sort(key=len, reverse=True)
    w, s, e, nn = scout["box"]
    out = []
    for members in clusters[:6]:
        mr = sum(i // cols for i in members) / len(members)
        mc = sum(i % cols for i in members) / len(members)
        pick = min(members, key=lambda i: (i // cols - mr) ** 2 + (i % cols - mc) ** 2)
        r, c = divmod(pick, cols)
        out.append(
            {
                "acres": round(len(members) * a / 4046.86, 1),
                "lat": round(nn - (r + 0.5) / rows * (nn - s), 6),
                "lon": round(w + (c + 0.5) / cols * (e - w), 6),
            }
        )
    kinds = (("fits", 1), ("misses_one", 2), ("misses_more", 3), ("unknown", 4))
    acres = {k: round(sum(1 for x in status if x == v) * a / 4046.86, 1) for k, v in kinds}
    return {
        "acres": acres,
        "kept_out_only_by": {k: round(v * a / 4046.86, 1) for k, v in only.items() if v},
        "largest_fits": out,
        "unknown_layers": [
            {"layer": layer, "why": (layers.get(layer) or {}).get("note")}
            for _, layer, _ in tests
            if (layers.get(layer) or {}).get("status") != "ok"
        ],
    }


@server.tool()
async def scout_area(
    west: float,
    south: float,
    east: float,
    north: float,
    max_slope_pct: float = 15,
    avoid_flood: bool = True,
    avoid_wetland: bool = True,
    max_burn_pct: float | None = 1,
    septic: bool = True,
    prime_farmland: bool = False,
    max_road_m: float | None = 800,
    max_town_km: float | None = 40,
) -> Any:
    """Find where land that fits lies across an area (up to 40 km a side, US), cell by cell
    from public maps: median slope, FEMA floodplain, wetlands, wildfire chance a year (%),
    septic-suitable soil, prime farmland, distance to a road and to a town of 1,000+. Returns
    the acres that fit, those kept out by one criterion only, and the largest fitting areas with
    a point in each (open one with site_facts). Can take a minute or two for a big area."""
    if not all(math.isfinite(v) for v in (west, south, east, north)):
        return {"error": "the box needs four numbers"}
    scout = await _get("/scout", west=west, south=south, east=east, north=north)
    if not isinstance(scout, dict) or "layers" not in scout:
        return scout
    tests = scout_tests(max_slope_pct, avoid_flood, avoid_wetland, max_burn_pct, septic,
                        prime_farmland, max_road_m, max_town_km)  # fmt: skip
    result = score_scout(scout, tests)
    return {
        "box": scout["box"],
        "cell_m": scout["cell_m"],
        **result,
        "sources": sorted({(v or {}).get("source") for v in scout["layers"].values()} - {None}),
        "retrieved_at": scout.get("retrieved_at"),
        "not_checked": "zoning, water rights, access easements, or whether land is for sale",
    }


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
