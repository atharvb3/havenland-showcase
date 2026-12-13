"""Land scout: what the land is like across an area, cell by cell, so a buyer can see where land
that suits them lies before looking at listings.

The area (up to MAX_SIDE_M a side, in the US) is cut into square cells of about CELL_MIN_M or
more. For each cell, from one area request per source:

- slope: the median slope and the share of ground under 15% (USGS 3DEP, as the site card);
- flood: the share in FEMA's 100-year floodplain (NFHL special flood hazard areas). The NFHL
  layer only draws zoomed in, so it is asked for at a low dpi: the server scales by dpi;
- wetland: the share in a mapped wetland (USFWS NWI);
- burn: the mean annual burn probability (USDA Forest Service, Wildfire Risk to Communities);
- septic and farmland: the share of the cell whose soil NRCS rates not or somewhat limited for
  septic absorption fields, and the share that is prime farmland or prime if drained, irrigated
  or protected. The soil map units come from USDA's gNATSGO 10 m raster (public domain; served
  by the Microsoft Planetary Computer), their ratings from Soil Data Access;
- road: the distance to the nearest mapped road (OpenStreetMap: the local extract where it
  covers the area, else Overpass);
- town: the distance to the nearest place of 1,000 people or more (GeoNames).

A layer that can't be read is "unknown" with the reason; its cells are never guessed. The
criteria are applied in the browser (web/src/scout), so moving a slider doesn't refetch.
"""

import asyncio
import hashlib
import io
import json
import math
import time
from datetime import UTC, datetime

import httpx
import numpy as np
from PIL import Image
from pydantic import Field

from app.adapters import osm, osm_local, ssurgo, towns
from app.adapters.base import USER_AGENT, AdapterError
from app.config import Settings
from app.land import M_PER_DEG, LandError, _export_params, decode_float_tiff, fetch_3dep
from app.models import Model
from app.soilmap import RULES, _units
from app.structures import in_us

MAX_SIDE_M = 40_000.0
MIN_SIDE_M = 1_000.0
CELL_MIN_M = 100.0
MAX_CELLS = 160  # a side
SUB = 4  # sub-samples a side per cell, for the shares
CACHE_DAYS = 30
GENTLE_PCT = 15.0

NFHL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/export"
NWI = (
    "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/"
    "Wetlands/MapServer/export"
)
BURN = (
    "https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/"
    "USFS_EDW_RMRS_WRC_BurnProbability/ImageServer/exportImage"
)
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/collections/gnatsgo-rasters/items"
SAS = "https://planetarycomputer.microsoft.com/api/sas/v1/token/gnatsgo-rasters"
# The NFHL flood zones draw only at 1:36,000 or closer; ask at a scale under that.
DRAW_SCALE = 20_000
MASK_TRIES = 3
MASK_TIMEOUT_S = 30.0
MASK_TILE_M = 8_000.0
MASK_PARALLEL = 4

SOURCES = {
    "slope": "USGS 3DEP elevation",
    "flood": "FEMA National Flood Hazard Layer (special flood hazard areas)",
    "wetland": "USFWS National Wetlands Inventory",
    "burn": "USDA Forest Service, Wildfire Risk to Communities (burn probability)",
    "soil": "USDA NRCS gNATSGO map units (Microsoft Planetary Computer) and Soil Data Access",
    "road": "OpenStreetMap",
    "town": "GeoNames cities1000 (CC BY 4.0)",
}


class ScoutLayer(Model):
    status: str  # "ok" or "unknown"
    source: str
    note: str | None = None
    # Row-major from the north-west cell; null where the cell has no value (e.g. no data).
    values: list[float | None] = Field(default_factory=list)


class Scout(Model):
    box: tuple[float, float, float, float]  # west, south, east, north
    cols: int
    rows: int
    cell_m: float
    layers: dict[str, ScoutLayer]
    retrieved_at: str


class ScoutError(ValueError):
    pass


def grid_for(box: tuple[float, float, float, float]) -> tuple[int, int, float, float, float]:
    """(cols, rows, cell_m, width_m, height_m) for a box; ScoutError when it's out of range."""
    w, s, e, n = box
    if not (w < e and s < n):
        raise ScoutError("The box must run west to east and south to north")
    lat = (s + n) / 2
    width = (e - w) * M_PER_DEG * math.cos(math.radians(lat))
    height = (n - s) * M_PER_DEG
    side = max(width, height)
    if side > MAX_SIDE_M:
        raise ScoutError(f"Scout an area up to {MAX_SIDE_M / 1000:g} km a side; zoom in")
    if side < MIN_SIDE_M:
        raise ScoutError(f"Scout an area at least {MIN_SIDE_M / 1000:g} km a side")
    if not in_us(lat, (w + e) / 2):
        raise ScoutError("Land scout covers the United States")
    cell = max(CELL_MIN_M, side / MAX_CELLS)
    cols = max(1, round(width / cell))
    rows = max(1, round(height / cell))
    return cols, rows, cell, width, height


def per_cell(a: np.ndarray, rows: int, cols: int, how: str = "mean") -> np.ndarray:
    """Fold a fine grid (row 0 north) into cells: each cell takes the fine pixels whose centre
    falls in it. NaN pixels are left out; a cell with none is NaN."""
    h, w = a.shape
    ri = np.minimum((np.arange(h) + 0.5) * rows / h, rows - 1).astype(int)
    ci = np.minimum((np.arange(w) + 0.5) * cols / w, cols - 1).astype(int)
    out = np.full((rows, cols), np.nan)
    flat = (ri[:, None] * cols + ci[None, :]).ravel()
    vals = a.astype(float).ravel()
    ok = ~np.isnan(vals)
    if how == "mean":
        s = np.bincount(flat[ok], weights=vals[ok], minlength=rows * cols)
        c = np.bincount(flat[ok], minlength=rows * cols)
        with np.errstate(invalid="ignore", divide="ignore"):
            res = np.where(c > 0, s / np.maximum(c, 1), np.nan)
        return res.reshape(rows, cols)
    # Median: few pixels a cell, so a sort per cell is cheap enough.
    order = np.argsort(flat[ok], kind="stable")
    keys = flat[ok][order]
    v = vals[ok][order]
    bounds = np.searchsorted(keys, np.arange(rows * cols + 1))
    res = out.ravel()
    for k in range(rows * cols):
        a0, a1 = bounds[k], bounds[k + 1]
        if a1 > a0:
            res[k] = float(np.median(v[a0:a1]))
    return res.reshape(rows, cols)


def _fine(cols: int, rows: int) -> tuple[int, int]:
    """A fine grid SUB times the cells, kept under 1,600 pixels a side. Its shape is the box's
    shape on the ground, as the Mercator exports need (land._export_params)."""
    k = min(SUB, 1600 // max(cols, rows)) or 1
    return cols * k, rows * k


def _box_str(box) -> str:
    return ",".join(f"{v:.7f}" for v in box)


async def _slope(client, box, cols, rows, width, height) -> dict[str, np.ndarray]:
    fw, fh = _fine(cols, rows)
    last: Exception | None = None
    for _ in range(MASK_TRIES):  # 3DEP too fails now and then under load
        try:
            z = await fetch_3dep(client, box, (fw, fh))  # rows north first, as the cells
            break
        except (LandError, httpx.HTTPError) as err:
            last = err
    else:
        raise AdapterError(f"3DEP didn't answer ({str(last) or type(last).__name__})")
    dy, dx = height / z.shape[0], width / z.shape[1]
    gy, gx = np.gradient(z.astype(float), dy, dx)
    pct = 100 * np.hypot(gx, gy)
    return {
        "slope_pct": per_cell(pct, rows, cols, "median"),
        "gentle_share": per_cell(
            np.where(np.isnan(pct), np.nan, (pct < GENTLE_PCT).astype(float)), rows, cols
        ),
    }


def tiles(box, fw: int, fh: int, width: float, height: float, tile_m: float):
    """Split a box (and its fw x fh pixel grid) into tiles of at most tile_m a side: yields
    (sub-box, column range, row range). Pixel edges are spread evenly in degrees, as the cells."""
    w, s, e, n = box
    nx = max(1, math.ceil(width / tile_m))
    ny = max(1, math.ceil(height / tile_m))
    xs = [round(i * fw / nx) for i in range(nx + 1)]
    ys = [round(j * fh / ny) for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            c0, c1, r0, r1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
            sub = (
                w + (e - w) * c0 / fw,
                n - (n - s) * r1 / fh,
                w + (e - w) * c1 / fw,
                n - (n - s) * r0 / fh,
            )
            yield sub, (c0, c1), (r0, r1)


async def _draw(client, url: str, params: dict, what: str) -> np.ndarray:
    """One drawing as an alpha mask. FEMA's map server is erratic (the same drawing takes 1 s
    or 40, or comes back broken): a few tries, each with its own limit."""
    last: Exception | None = None
    for _ in range(MASK_TRIES):
        try:
            res = await client.get(url, params=params, timeout=MASK_TIMEOUT_S)
            if res.status_code != 200 or not res.headers.get("content-type", "").startswith(
                "image/"
            ):
                raise AdapterError(f"{what} answered {res.status_code}: {res.text[:120]!r}")
            img = np.asarray(Image.open(io.BytesIO(res.content)).convert("RGBA"))
            return img[..., 3] > 0
        except (httpx.HTTPError, AdapterError, OSError) as err:
            last = err
    why = str(last) or type(last).__name__
    raise AdapterError(f"{what} didn't draw the area ({why})")


async def _mask(
    client, url: str, box, cols, rows, width, height, extra: dict, what: str
) -> np.ndarray:
    """A map service's drawing of a layer as a mask (any drawn pixel counts), asked in tiles of
    at most MASK_TILE_M: big drawings are what time out."""
    fw, fh = _fine(cols, rows)
    dpi = max(1, min(96, int(DRAW_SCALE * 0.0254 / (width / fw))))
    mask = np.zeros((fh, fw), dtype=bool)
    gate = asyncio.Semaphore(MASK_PARALLEL)

    async def one(sub, cr, rr):
        params = {
            **_export_params(sub, (cr[1] - cr[0], rr[1] - rr[0]), "png32"),
            "dpi": dpi,
            "transparent": "true",
            **extra,
        }
        async with gate:
            mask[rr[0] : rr[1], cr[0] : cr[1]] = await _draw(client, url, params, what)

    await asyncio.gather(*(one(*t) for t in tiles(box, fw, fh, width, height, MASK_TILE_M)))
    return per_cell(mask.astype(float), rows, cols)


async def _burn(client, box, cols, rows) -> np.ndarray:
    fw, fh = _fine(cols, rows)
    params = {
        **_export_params(box, (fw, fh), "tiff"),
        "pixelType": "F32",
        "interpolation": "RSP_NearestNeighbor",
    }
    res = await client.get(BURN, params=params, timeout=60)
    if res.status_code != 200 or not res.headers.get("content-type", "").startswith("image/"):
        raise AdapterError(f"USFS wildfire answered {res.status_code}: {res.text[:120]!r}")
    a = await asyncio.to_thread(decode_float_tiff, res.content)
    a = np.where(a < 0, np.nan, a / 10_000)  # published per 10,000
    return per_cell(a, rows, cols)


def read_mukeys(href: str, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """gNATSGO map-unit keys at points (one raster tile), 0 off the tile or where unmapped.

    Reads one decimated window of the tile (in its own Albers grid) around the points, then
    takes the nearest pixel to each point. Split out so tests can stand in for the raster."""
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import from_bounds

    out = np.zeros(lons.shape, dtype=np.int64)
    with rasterio.open(href) as ds:
        xs, ys = transform("EPSG:4326", ds.crs, lons.ravel().tolist(), lats.ravel().tolist())
        xs, ys = np.asarray(xs), np.asarray(ys)
        b = ds.bounds
        inside = (xs >= b.left) & (xs < b.right) & (ys > b.bottom) & (ys <= b.top)
        if not inside.any():
            return out
        x0, x1 = xs[inside].min(), xs[inside].max()
        y0, y1 = ys[inside].min(), ys[inside].max()
        win = from_bounds(x0, y0, x1, y1, transform=ds.transform).round_offsets().round_lengths()
        win = win.intersection(rasterio.windows.Window(0, 0, ds.width, ds.height))
        # About two raster pixels per point a side is plenty for nearest sampling.
        side = int(math.sqrt(inside.sum())) * 2 + 2
        shape = (min(int(win.height), side), min(int(win.width), side))
        a = ds.read(1, window=win, out_shape=shape)
        wt = rasterio.windows.transform(win, ds.transform)
        sx = (wt.a * win.width) / shape[1]
        sy = (wt.e * win.height) / shape[0]
        col = np.clip(((xs - wt.c) / sx).astype(int), 0, shape[1] - 1)
        row = np.clip(((ys - wt.f) / sy).astype(int), 0, shape[0] - 1)
        vals = a[row, col].astype(np.int64)
        vals[(vals < 0) | (vals >= 2_147_483_647)] = 0
        flat = out.ravel()
        flat[inside] = vals[inside]
        return flat.reshape(lons.shape)


async def _soil(client, box, cols, rows) -> dict[str, np.ndarray]:
    w, s, e, n = box
    fw, fh = _fine(cols, rows)
    lons = w + (np.arange(fw) + 0.5) * (e - w) / fw
    lats = n - (np.arange(fh) + 0.5) * (n - s) / fh
    lon_g, lat_g = np.meshgrid(lons, lats)
    stac = await client.get(STAC, params={"bbox": _box_str(box), "limit": 20}, timeout=30)
    if stac.status_code != 200:
        raise AdapterError(f"Planetary Computer answered {stac.status_code}")
    items = [f for f in stac.json().get("features", []) if "mukey" in f.get("assets", {})]
    if not items:
        raise AdapterError("no gNATSGO soil raster covers this area")
    tok = await client.get(SAS, timeout=30)
    if tok.status_code != 200:
        raise AdapterError(f"Planetary Computer token answered {tok.status_code}")
    token = tok.json()["token"]
    keys = np.zeros(lon_g.shape, dtype=np.int64)
    for it in items:
        href = f"{it['assets']['mukey']['href']}?{token}"
        for attempt in range(MASK_TRIES):  # the raster is read over HTTP: a dropped read retries
            try:
                got = await asyncio.to_thread(read_mukeys, href, lon_g, lat_g)
                break
            except Exception as err:  # rasterio and GDAL raise their own I/O errors
                if attempt == MASK_TRIES - 1:
                    raise AdapterError(f"the gNATSGO soil raster didn't read ({err})") from err
        keys = np.where(keys == 0, got, keys)
    mukeys = sorted({int(k) for k in np.unique(keys) if k > 0})
    if not mukeys:
        raise AdapterError("no soil map units here")
    units = await _units(client, {str(k): {"symbol": None, "name": None} for k in mukeys}, None, {})
    septic_ok, prime = {}, {}
    for u in units:
        r = (u.ratings["septic"].rating or "").lower()
        septic_ok[int(u.mukey)] = (
            1.0
            if r in ("not limited", "somewhat limited")
            else 0.0
            if r == "very limited"
            else np.nan
        )
        fc = (u.farmland_class or "").lower()
        prime[int(u.mukey)] = (
            1.0
            if fc.startswith("all areas are prime") or fc.startswith("prime farmland if")
            else 0.0
            if fc
            else np.nan
        )
    look_s = np.vectorize(lambda k: septic_ok.get(int(k), np.nan), otypes=[float])
    look_p = np.vectorize(lambda k: prime.get(int(k), np.nan), otypes=[float])
    return {
        "septic_share": per_cell(look_s(keys), rows, cols),
        "prime_share": per_cell(look_p(keys), rows, cols),
    }


def distance_cells(mask: np.ndarray) -> np.ndarray:
    """Distance (in cells) from every cell to the nearest marked one: a two-pass chamfer
    transform (1 along rows and columns, √2 diagonally); inf when nothing is marked."""
    rows, cols = mask.shape
    d = np.where(mask, 0.0, np.inf)
    r2 = math.sqrt(2)
    for i in range(rows):
        for j in range(cols):
            if i:
                d[i, j] = min(d[i, j], d[i - 1, j] + 1)
                if j:
                    d[i, j] = min(d[i, j], d[i - 1, j - 1] + r2)
                if j < cols - 1:
                    d[i, j] = min(d[i, j], d[i - 1, j + 1] + r2)
            if j:
                d[i, j] = min(d[i, j], d[i, j - 1] + 1)
    for i in range(rows - 1, -1, -1):
        for j in range(cols - 1, -1, -1):
            if i < rows - 1:
                d[i, j] = min(d[i, j], d[i + 1, j] + 1)
                if j < cols - 1:
                    d[i, j] = min(d[i, j], d[i + 1, j + 1] + r2)
                if j:
                    d[i, j] = min(d[i, j], d[i + 1, j - 1] + r2)
            if j < cols - 1:
                d[i, j] = min(d[i, j], d[i, j + 1] + 1)
    return d


def rasterize_lines(lines: list[np.ndarray], box, cols: int, rows: int) -> np.ndarray:
    """Mark the cells any [[lon, lat], ...] line passes through (sampled at a third of a cell)."""
    w, s, e, n = box
    mask = np.zeros((rows, cols), dtype=bool)
    for pts in lines:
        for a, b in zip(pts[:-1], pts[1:], strict=False):
            steps = max(
                1,
                int(3 * max(abs(b[0] - a[0]) * cols / (e - w), abs(b[1] - a[1]) * rows / (n - s))),
            )
            t = np.linspace(0, 1, steps + 1)
            x = a[0] + (b[0] - a[0]) * t
            y = a[1] + (b[1] - a[1]) * t
            c = np.floor((x - w) / (e - w) * cols).astype(int)
            r = np.floor((n - y) / (n - s) * rows).astype(int)
            ok = (c >= 0) & (c < cols) & (r >= 0) & (r < rows)
            mask[r[ok], c[ok]] = True
    return mask


async def _roads(client, settings: Settings, box, cols, rows, cell) -> tuple[np.ndarray, str]:
    w, s, e, n = box
    lat, lon = (s + n) / 2, (w + e) / 2
    index = osm_local.get(settings.data_dir)
    if index and index.covers(s, w) and index.covers(n, e):
        half = max((e - w) * M_PER_DEG * math.cos(math.radians(lat)), (n - s) * M_PER_DEG) / 2
        lines = [
            pts for _, _, pts in await asyncio.to_thread(index.within, lat, lon, half, ["road"])
        ]
        source = "OpenStreetMap (local Geofabrik extract)"
    else:
        q = f'[out:json][timeout:50];way[highway~"{osm.ROADS}"]({s},{w},{n},{e});out geom;'
        res = await client.post(
            settings.overpass_url, data={"data": q}, headers={"User-Agent": USER_AGENT}, timeout=60
        )
        if res.status_code != 200:
            raise AdapterError(f"Overpass answered {res.status_code}")
        lines = [
            np.array([[g["lon"], g["lat"]] for g in el.get("geometry", [])])
            for el in res.json().get("elements", [])
            if len(el.get("geometry", [])) > 1
        ]
        source = "OpenStreetMap via Overpass API"
    mask = rasterize_lines(lines, box, cols, rows)
    if not mask.any():
        # No road in the box: the distance is more than the box can show, not zero.
        return np.full((rows, cols), np.nan), source + " (no road inside the area)"
    return await asyncio.to_thread(lambda: distance_cells(mask) * cell), source


async def _towns(client, settings: Settings, box, cols, rows) -> np.ndarray:
    places = await towns.get_places(client, settings.data_dir)
    w, s, e, n = box
    lat0 = (s + n) / 2
    pad = 2.0  # degrees around the box, plenty for the nearest town
    near = (
        (places.lat > s - pad)
        & (places.lat < n + pad)
        & (places.lon > w - pad)
        & (places.lon < e + pad)
    )
    if not near.any():
        return np.full((rows, cols), np.nan)
    tl, tn = places.lat[near], places.lon[near]
    lats = n - (np.arange(rows) + 0.5) * (n - s) / rows
    lons = w + (np.arange(cols) + 0.5) * (e - w) / cols
    kx = math.cos(math.radians(lat0))
    best = np.full((rows, cols), np.inf)
    for i in range(len(tl)):
        dx = (lons[None, :] - tn[i]) * kx
        dy = lats[:, None] - tl[i]
        best = np.minimum(best, np.hypot(dx, dy) * M_PER_DEG / 1000)
    return best


def _values(a: np.ndarray, digits: int) -> list[float | None]:
    return [None if not math.isfinite(v) else round(float(v), digits) for v in a.ravel()]


def _key(box) -> str:
    return hashlib.sha1(_box_str(box).encode()).hexdigest()[:16]


async def scout(
    client: httpx.AsyncClient, settings: Settings, box: tuple[float, float, float, float]
) -> Scout:
    box = tuple(round(v, 5) for v in box)  # type: ignore[assignment]
    cols, rows, cell, width, height = grid_for(box)
    path = settings.data_dir / "scout" / f"{_key(box)}.json"
    if path.exists() and (time.time() - path.stat().st_mtime) / 86400 < CACHE_DAYS:
        return Scout.model_validate_json(path.read_text(encoding="utf-8"))

    tasks = {
        "slope": _slope(client, box, cols, rows, width, height),
        "flood": _mask(
            client,
            NFHL,
            box,
            cols,
            rows,
            width,
            height,
            {"layers": "show:28", "layerDefs": json.dumps({"28": "SFHA_TF='T'"})},
            "FEMA NFHL",
        ),
        "wetland": _mask(
            client, NWI, box, cols, rows, width, height, {"layers": "show:0"}, "USFWS NWI"
        ),
        "burn": _burn(client, box, cols, rows),
        "soil": _soil(client, box, cols, rows),
        "road": _roads(client, settings, box, cols, rows, cell),
        "town": _towns(client, settings, box, cols, rows),
    }
    got = await asyncio.gather(*tasks.values(), return_exceptions=True)
    layers: dict[str, ScoutLayer] = {}

    def fail(names: list[str], key: str, err: BaseException) -> None:
        why = str(err) or type(err).__name__
        for name in names:
            layers[name] = ScoutLayer(status="unknown", source=SOURCES[key], note=why[:200])

    for key, res in zip(tasks, got, strict=True):
        if key == "slope":
            if isinstance(res, BaseException):
                fail(["slope_pct", "gentle_share"], key, res)
            else:
                layers["slope_pct"] = ScoutLayer(
                    status="ok", source=SOURCES[key], values=_values(res["slope_pct"], 1)
                )
                layers["gentle_share"] = ScoutLayer(
                    status="ok", source=SOURCES[key], values=_values(res["gentle_share"], 2)
                )
        elif key == "soil":
            if isinstance(res, BaseException):
                fail(["septic_share", "prime_share"], key, res)
            else:
                for name in ("septic_share", "prime_share"):
                    layers[name] = ScoutLayer(
                        status="ok", source=SOURCES[key], values=_values(res[name], 2)
                    )
        elif key == "road":
            if isinstance(res, BaseException):
                fail(["road_m"], key, res)
            else:
                arr, source = res
                note = "no mapped road inside the area" if "no road" in source else None
                layers["road_m"] = ScoutLayer(
                    status="ok", source=source, note=note, values=_values(arr, 0)
                )
        else:
            name = {
                "flood": "flood_share",
                "wetland": "wetland_share",
                "burn": "burn_prob",
                "town": "town_km",
            }[key]
            if isinstance(res, BaseException):
                fail([name], key, res)
            else:
                digits = {"burn_prob": 5, "town_km": 1}.get(name, 2)
                layers[name] = ScoutLayer(
                    status="ok", source=SOURCES[key], values=_values(res, digits)
                )

    out = Scout(
        box=box,
        cols=cols,
        rows=rows,
        cell_m=round(cell, 1),
        layers=layers,
        retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )
    # Only a complete answer is cached; a failed source is asked again next time.
    if all(layer.status == "ok" for layer in layers.values()):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(out.model_dump_json(), encoding="utf-8")
    return out


__all__ = ["RULES", "Scout", "ScoutError", "scout", "ssurgo"]
