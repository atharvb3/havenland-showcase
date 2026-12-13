"""Real land for the 3D view (Phase 6, free path): an elevation grid plus an aerial photo of
the square around a point, fetched once and cached in data/land/.

Elevation: USGS 3DEP (lidar where flown, else 10 m; US public domain), falling back to AWS
Terrain Tiles (Terrarium; global, ~5 m in the US) when 3DEP can't answer.
Imagery: USGS NAIP (~0.6 m aerial photos, US public domain), falling back to the USGS imagery
basemap (~2 m) when NAIP can't answer. Google Photorealistic 3D Tiles, when configured, are
loaded straight in the browser instead (web/src/scene/land.ts).
"""

import asyncio
import io
import math
from datetime import UTC, datetime
from pathlib import Path

import httpx
import numpy as np
from PIL import Image
from pydantic import BaseModel

M_PER_DEG = 111_320
DEM_N = 513  # samples per side; ~2.3 m spacing over 1.2 km
IMAGE_PX = 4000  # ~0.3 m per pixel over 1.2 km: NAIP's native resolution (the service's max)

# The 3D view shows the parcel in full detail, then coarser rings out to the horizon, so the
# land doesn't stop at a hard edge: (half-width m, elevation samples per side, photo px).
RINGS = {
    "near": (600, DEM_N, IMAGE_PX),
    "mid": (4800, 257, 2048),  # ~37 m elevation, ~4.7 m photo
    "far": (24000, 193, 1024),  # ~250 m elevation, ~47 m photo
}

THREEDEP = (
    "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
)
NAIP = (
    "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"
)
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
USGS_TILES = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"

_locks: dict[str, asyncio.Lock] = {}


class LandDem(BaseModel):
    url: str
    n: int
    min_m: float
    max_m: float
    center_m: float
    source: str


class LandImagery(BaseModel):
    url: str
    size_px: int
    source: str


class Land(BaseModel):
    lat: float
    lon: float
    radius_m: float
    retrieved_at: str
    dem: LandDem
    imagery: LandImagery | None
    note: str | None = None


class LandError(Exception):
    """`coverage=True` means the source has no data here (a stable answer worth caching);
    otherwise it was down or erroring, and the fallback result shouldn't be kept."""

    def __init__(self, message: str, coverage: bool = False):
        super().__init__(message)
        self.coverage = coverage


def bbox(lat: float, lon: float, radius_m: float) -> tuple[float, float, float, float]:
    """(west, south, east, north) of the square of half-width radius_m around the point."""
    dlat = radius_m / M_PER_DEG
    dlon = radius_m / (M_PER_DEG * math.cos(math.radians(lat)))
    return lon - dlon, lat - dlat, lon + dlon, lat + dlat


R_MERC = 6378137.0


def merc_box(box: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    """A (west, south, east, north) degree box in Web Mercator metres (EPSG:3857)."""
    w, s, e, n = box

    def y(lat: float) -> float:
        return R_MERC * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

    return R_MERC * math.radians(w), y(s), R_MERC * math.radians(e), y(n)


def _export_params(
    box: tuple[float, float, float, float], size: int | tuple[int, int], fmt: str
) -> dict:
    """An ArcGIS export for a degree box, asked in Web Mercator.

    ArcGIS widens the extent to the image's shape: asked in degrees, a box that's square on
    the ground (narrower in latitude than longitude) came back 1/cos(lat) taller than asked,
    stretching everything north-south (22% at Prescott's latitude). Mercator is conformal, so a
    box square on the ground is square there too, and a box's ground shape is its shape there:
    the server keeps the extent as asked."""
    w, h = (size, size) if isinstance(size, int) else size
    return {
        "bbox": ",".join(f"{v:.3f}" for v in merc_box(box)),
        "bboxSR": 3857,
        "imageSR": 3857,
        "size": f"{w},{h}",
        "format": fmt,
        "f": "image",
    }


def _image(raw: bytes, what: str) -> Image.Image:
    """Decode an image answer fully; a truncated or garbled one (3DEP sends a cut-off TIFF
    outside its coverage) is a LandError, so the fallback source gets its turn."""
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        return img
    except (OSError, ValueError, Image.DecompressionBombError) as err:
        raise LandError(f"{what} sent an image that can't be read ({err})") from err


def decode_float_tiff(raw: bytes) -> np.ndarray:
    img = _image(raw, "3DEP")
    if img.mode != "F":
        raise LandError(f"Elevation service returned a {img.mode} image, not float elevations")
    z = np.asarray(img, dtype=np.float32).copy()
    z[(z < -1000) | (z > 9000)] = np.nan  # no-data sentinels
    return z


async def fetch_3dep(client: httpx.AsyncClient, box, n: int | tuple[int, int]) -> np.ndarray:
    params = {
        **_export_params(box, n, "tiff"),
        "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation",
    }
    res = await client.get(THREEDEP, params=params, timeout=60)
    if res.status_code != 200 or not res.headers.get("content-type", "").startswith("image/"):
        raise LandError(f"3DEP answered {res.status_code}: {res.text[:200]!r}")
    z = await asyncio.to_thread(decode_float_tiff, res.content)
    if np.isnan(z).mean() > 0.2:
        raise LandError("3DEP has no elevation here (outside US coverage)", coverage=True)
    return z


def _tile_xy(lat: float, lon: float, z: int) -> tuple[float, float]:
    n = 2**z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


async def _stitch(client, url: str, box, z: int, decode) -> tuple[np.ndarray, tuple]:
    """Fetch the web-mercator tiles covering box; return (stitched array, pixel bounds)."""
    west, south, east, north = box
    x0, y0 = _tile_xy(north, west, z)
    x1, y1 = _tile_xy(south, east, z)
    tiles = [(x, y) for y in range(int(y0), int(y1) + 1) for x in range(int(x0), int(x1) + 1)]

    async def get(x, y):
        res = await client.get(url.format(z=z, x=x, y=y), timeout=30)
        if res.status_code != 200:
            raise LandError(f"tile {z}/{x}/{y} answered {res.status_code}")
        return decode(res.content)

    arrays = await asyncio.gather(*(get(x, y) for x, y in tiles))
    cols = int(x1) - int(x0) + 1
    rows = [
        np.concatenate(arrays[r * cols : (r + 1) * cols], axis=1)
        for r in range(len(arrays) // cols)
    ]
    mosaic = np.concatenate(rows, axis=0)
    tile_px = arrays[0].shape[0]
    px = (
        (x0 - int(x0)) * tile_px,
        (y0 - int(y0)) * tile_px,
        (x1 - int(x0)) * tile_px,
        (y1 - int(y0)) * tile_px,
    )
    return mosaic, px


def _resample(mosaic: np.ndarray, px: tuple, n: int) -> np.ndarray:
    """Bilinear-resample the pixel window px=(left, top, right, bottom) to n x n (row 0 north)."""
    left, top, right, bottom = px
    xs = np.linspace(left, right, n) - 0.5
    ys = np.linspace(top, bottom, n) - 0.5
    x0 = np.clip(np.floor(xs).astype(int), 0, mosaic.shape[1] - 2)
    y0 = np.clip(np.floor(ys).astype(int), 0, mosaic.shape[0] - 2)
    fx = np.clip(xs - x0, 0, 1)[None, :]
    fy = np.clip(ys - y0, 0, 1)[:, None]
    m = mosaic.astype(np.float32)
    if m.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    a = m[y0][:, x0]
    b = m[y0][:, x0 + 1]
    c = m[y0 + 1][:, x0]
    d = m[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def _terrarium(raw: bytes) -> np.ndarray:
    rgb = np.asarray(_image(raw, "Terrain Tiles").convert("RGB"), dtype=np.float32)
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


async def fetch_terrarium(client: httpx.AsyncClient, box, n: int) -> np.ndarray:
    mosaic, px = await _stitch(client, TERRARIUM, box, _zoom_for(box, n, max_zoom=14), _terrarium)
    return _resample(mosaic, px, n).astype(np.float32)


async def fetch_naip(client: httpx.AsyncClient, box, size: int) -> bytes:
    res = await client.get(NAIP, params=_export_params(box, size, "jpg"), timeout=90)
    if res.status_code != 200 or not res.headers.get("content-type", "").startswith("image/"):
        raise LandError(f"NAIP answered {res.status_code}: {res.text[:200]!r}")
    rgb = np.asarray(_image(res.content, "NAIP").convert("RGB"))
    # Outside its coverage NAIP answers one flat colour: white in places, black in others
    # (Canada, Mexico). Real photos vary.
    if rgb.std() < 2 and (rgb.mean() > 250 or rgb.mean() < 5):
        raise LandError("NAIP has no imagery here", coverage=True)
    return res.content


def _zoom_for(box, size: int, tile_px: int = 256, max_zoom: int = 16) -> int:
    """The lowest web-mercator zoom whose tiles are at least as sharp as size px over box."""
    deg_per_px = (box[2] - box[0]) / size
    z = math.ceil(math.log2(360 / (tile_px * deg_per_px)))
    return max(1, min(max_zoom, z))


async def fetch_usgs_tiles(client: httpx.AsyncClient, box, size: int) -> bytes:
    def decode(raw):
        return np.asarray(_image(raw, "USGS imagery").convert("RGB"))

    mosaic, px = await _stitch(client, USGS_TILES, box, _zoom_for(box, size), decode)
    img = _resample(mosaic, px, size).clip(0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, "JPEG", quality=88)
    return buf.getvalue()


def _m_per_px(radius_m: float, px: int) -> str:
    """Ground size of one photo pixel as fetched (NAIP itself is 0.3-0.6 m, depending on state)."""
    m = 2 * radius_m / px
    return f"~{m:.1f} m" if m < 10 else f"~{m:.0f} m"


# Bumped when what's fetched for a key changes: v2 asks ArcGIS in Web Mercator (before it,
# grids came back stretched north-south; see _export_params).
CACHE_VERSION = "v2"


def _cache_key(lat: float, lon: float, radius_m: float, n: int, px: int) -> str:
    key = f"{lat:.5f}_{lon:.5f}_{radius_m:g}_{n}_{px}".replace("-", "m")
    return f"{key}_{CACHE_VERSION}"


async def get_land(
    client: httpx.AsyncClient,
    data_dir: Path,
    lat: float,
    lon: float,
    radius_m: float,
    n: int | None = None,
    px: int | None = None,
) -> Land:
    n, px = n or DEM_N, px or IMAGE_PX
    key = _cache_key(lat, lon, radius_m, n, px)
    folder = data_dir / "land" / key
    meta_path = folder / "land.json"
    lock = _locks.setdefault(key, asyncio.Lock())
    async with lock:
        if meta_path.exists():
            return Land.model_validate_json(meta_path.read_text(encoding="utf-8"))

        box = bbox(lat, lon, radius_m)
        notes = []
        transient = False  # a better source was down: show the fallback, but retry next time
        try:
            z = await fetch_3dep(client, box, n)
            dem_source = "USGS 3DEP (lidar where available, else 10 m)"
        except (LandError, httpx.HTTPError) as err:
            transient |= not getattr(err, "coverage", False)
            notes.append(f"3DEP unavailable ({err}); used AWS Terrain Tiles")
            try:
                z = await fetch_terrarium(client, box, n)
            except (LandError, httpx.HTTPError) as err2:
                raise LandError(f"No elevation source answered: {err2}") from err2
            dem_source = "AWS Terrain Tiles (Terrarium; SRTM/3DEP/others)"

        try:
            jpg = await fetch_naip(client, box, px)
            img_source = f"USGS NAIP aerial imagery, shown at {_m_per_px(radius_m, px)} per pixel"
        except (LandError, httpx.HTTPError) as err:
            transient |= not getattr(err, "coverage", False)
            notes.append(f"NAIP unavailable ({err}); used USGS imagery basemap")
            try:
                jpg = await fetch_usgs_tiles(client, box, px)
                img_source = f"USGS Imagery basemap, shown at {_m_per_px(radius_m, px)} per pixel"
            except (LandError, httpx.HTTPError) as err2:
                notes.append(f"No imagery ({err2})")
                jpg = None

        # Fill small no-data holes with the median so the mesh has no spikes.
        if np.isnan(z).any():
            z = np.where(np.isnan(z), np.nanmedian(z), z)
        folder.mkdir(parents=True, exist_ok=True)
        z.astype("<f4").tofile(folder / "dem.f32")
        if jpg:
            (folder / "image.jpg").write_bytes(jpg)

        c = n // 2
        base = f"/files/land/{key}"
        land = Land(
            lat=lat,
            lon=lon,
            radius_m=radius_m,
            retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
            dem=LandDem(
                url=f"{base}/dem.f32",
                n=n,
                min_m=round(float(z.min()), 2),
                max_m=round(float(z.max()), 2),
                center_m=round(float(z[c, c]), 2),
                source=dem_source,
            ),
            imagery=LandImagery(url=f"{base}/image.jpg", size_px=px, source=img_source)
            if jpg
            else None,
            note="; ".join(notes) or None,
        )
        if not transient:
            meta_path.write_text(land.model_dump_json(indent=2), encoding="utf-8")
        return land


def land_dir(data_dir: Path) -> Path:
    path = data_dir / "land"
    path.mkdir(parents=True, exist_ok=True)
    return path
