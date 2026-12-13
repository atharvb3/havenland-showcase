"""Slope statistics from an elevation grid around the point.

With OPENTOPO_API_KEY: OpenTopography's USGS 3DEP 10 m DEM (US), falling back to Copernicus
GLO-30 outside the US. Without a key: a coarse 9x9 grid from Open-Meteo's elevation API
(Copernicus GLO-90), so slope still shows something sourced, with a note saying it's coarse.
"""

import io
import math
import zipfile

import httpx
import numpy as np

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import Slope, Sourced

SOURCE_USGS = "OpenTopography · USGS 3DEP 10 m DEM"
SOURCE_COP30 = "OpenTopography · Copernicus GLO-30 DEM"
SOURCE_COARSE = "Open-Meteo Elevation API · Copernicus GLO-90 DEM"
SOURCE = SOURCE_USGS

OT_USGS = "https://portal.opentopography.org/API/usgsdem"
OT_GLOBAL = "https://portal.opentopography.org/API/globaldem"
OM_ELEVATION = "https://api.open-meteo.com/v1/elevation"

HALF_WINDOW_M = 300  # 600 m x 600 m window
COARSE_N, COARSE_SPACING_M = 9, 90
M_PER_DEG = 111_320


def cache_params(settings: Settings) -> str:
    return "opentopo" if settings.opentopo_api_key else "coarse"


def slope_stats(z: np.ndarray, dx_m: float, dy_m: float) -> Slope | None:
    """Slope from a north-up elevation grid (rows run north to south) with NaN for no-data."""
    if z.shape[0] < 3 or z.shape[1] < 3:
        return None
    gy, gx = np.gradient(z, dy_m, dx_m)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    valid = slope[~np.isnan(slope)]
    if valid.size == 0:
        return None
    return Slope(
        mean_deg=round(float(valid.mean()), 1),
        max_deg=round(float(valid.max()), 1),
        pct_under_8deg=round(float((valid < 8).mean() * 100), 1),
    )


def parse_aaigrid(raw: bytes) -> tuple[np.ndarray, float, float]:
    """ESRI ASCII grid (optionally zipped) -> (grid, cell_x, cell_y) in the file's units."""
    if raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            name = next((n for n in zf.namelist() if n.lower().endswith(".asc")), None)
            if not name:
                raise AdapterError("OpenTopography zip had no .asc grid")
            raw = zf.read(name)
    lines = raw.decode("ascii", errors="replace").splitlines()
    header: dict[str, float] = {}
    i = 0
    while i < len(lines):
        parts = lines[i].split()
        if len(parts) == 2 and parts[0][:1].isalpha():
            header[parts[0].lower()] = float(parts[1])
            i += 1
        else:
            break
    if "ncols" not in header or "nrows" not in header:
        raise AdapterError(f"OpenTopography didn't return a grid: {raw[:200]!r}")
    # GDAL writes `cellsize` for square cells, `dx`/`dy` otherwise.
    cell_x = header.get("cellsize", header.get("dx"))
    cell_y = header.get("cellsize", header.get("dy"))
    if not cell_x or not cell_y:
        raise AdapterError("OpenTopography grid had no cell size")
    z = np.array(" ".join(lines[i:]).split(), dtype=float)
    z = z.reshape(int(header["nrows"]), int(header["ncols"]))
    nodata = header.get("nodata_value")
    if nodata is not None:
        z[z == nodata] = np.nan
    return z, cell_x, cell_y


def _cell_metres(cell_x: float, cell_y: float, lat: float) -> tuple[float, float]:
    if cell_x < 1:  # geographic grid, cells in degrees
        return cell_x * M_PER_DEG * math.cos(math.radians(lat)), cell_y * M_PER_DEG
    return cell_x, cell_y


def _bbox(lat: float, lon: float) -> dict[str, float]:
    dlat = HALF_WINDOW_M / M_PER_DEG
    dlon = HALF_WINDOW_M / (M_PER_DEG * math.cos(math.radians(lat)))
    return {"south": lat - dlat, "north": lat + dlat, "west": lon - dlon, "east": lon + dlon}


async def _opentopo_grid(
    client: httpx.AsyncClient, url: str, params: dict
) -> tuple[np.ndarray, float, float]:
    res = check(await client.get(url, params=params), "OpenTopography")
    head = res.content.lstrip()[:200]
    if head[:1] == b"<" or b"error" in head.lower():
        raise AdapterError(f"OpenTopography: {res.text[:200].strip()}")
    return parse_aaigrid(res.content)


async def _fetch_opentopo(
    client: httpx.AsyncClient, lat: float, lon: float, key: str
) -> tuple[Slope | None, str, str]:
    common = {**_bbox(lat, lon), "outputFormat": "AAIGrid", "API_Key": key}
    try:
        z, cx, cy = await _opentopo_grid(client, OT_USGS, {"datasetName": "USGS10m", **common})
        source = SOURCE_USGS
    except AdapterError:
        # Outside 3DEP coverage: use the global 30 m Copernicus DEM instead.
        z, cx, cy = await _opentopo_grid(client, OT_GLOBAL, {"demtype": "COP30", **common})
        source = SOURCE_COP30
    dx, dy = _cell_metres(cx, cy, lat)
    note = f"600 m x 600 m window centred on the point, {dx:.0f} m cells"
    return slope_stats(z, dx, dy), source, note


def coarse_grid_points(lat: float, lon: float) -> tuple[list[float], list[float]]:
    """Row-major 9x9 grid; row 0 is the northernmost, matching slope_stats' convention."""
    dlat = COARSE_SPACING_M / M_PER_DEG
    dlon = COARSE_SPACING_M / (M_PER_DEG * math.cos(math.radians(lat)))
    half = COARSE_N // 2
    lats = [lat + (half - r) * dlat for r in range(COARSE_N) for _ in range(COARSE_N)]
    lons = [lon + (c - half) * dlon for _ in range(COARSE_N) for c in range(COARSE_N)]
    return lats, lons


async def _fetch_coarse(
    client: httpx.AsyncClient, lat: float, lon: float
) -> tuple[Slope | None, str, str]:
    lats, lons = coarse_grid_points(lat, lon)
    params = {
        "latitude": ",".join(f"{v:.6f}" for v in lats),
        "longitude": ",".join(f"{v:.6f}" for v in lons),
    }
    data = json_of(check(await client.get(OM_ELEVATION, params=params), "Open-Meteo"), "Open-Meteo")
    values = data.get("elevation")
    if not values or len(values) != COARSE_N * COARSE_N:
        raise AdapterError(f"Open-Meteo elevation returned {len(values or [])} points")
    z = np.array([np.nan if v is None else v for v in values], dtype=float)
    z = z.reshape(COARSE_N, COARSE_N)
    span = (COARSE_N - 1) * COARSE_SPACING_M
    note = (
        f"No OPENTOPO_API_KEY set, so this uses a coarse {COARSE_N}x{COARSE_N} grid at "
        f"{COARSE_SPACING_M} m spacing ({span} m window). Coarse grids smooth out steep ground; "
        "add a free OpenTopography key for 10 m slope."
    )
    return slope_stats(z, COARSE_SPACING_M, COARSE_SPACING_M), SOURCE_COARSE, note


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, settings: Settings) -> Sourced:
    if settings.opentopo_api_key:
        slope, source, note = await _fetch_opentopo(client, lat, lon, settings.opentopo_api_key)
    else:
        slope, source, note = await _fetch_coarse(client, lat, lon)
    if slope is None:
        return sourced(None, source, note="Elevation grid had no usable cells here")
    return sourced(slope, source, unit="degrees", note=note)
