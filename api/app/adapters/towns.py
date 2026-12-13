"""Nearest town from GeoNames cities1000 (places with population >= 1,000; CC BY 4.0).

Towns don't move, so this is a local lookup instead of an Overpass query (which is slow over
the large radius a town search needs). The dataset is downloaded once into data/places.tsv.
"""

import asyncio
import io
import zipfile
from dataclasses import dataclass
from pathlib import Path

import httpx
import numpy as np

SOURCE = "GeoNames cities1000"
URL = "https://download.geonames.org/export/dump/cities1000.zip"
# Neighbourhoods, historical, abandoned, and destroyed places aren't towns you can drive to.
SKIP_CODES = {"PPLX", "PPLH", "PPLQ", "PPLW", "PPLCH"}
EARTH_KM = 6371.0

_lock = asyncio.Lock()
_loaded: dict[Path, "Places"] = {}


@dataclass
class Places:
    names: list[str]
    lat: np.ndarray
    lon: np.ndarray
    population: np.ndarray


def convert(raw_txt: str) -> str:
    """GeoNames dump rows -> our compact TSV: display name, lat, lon, population."""
    out = []
    for line in raw_txt.splitlines():
        f = line.split("\t")
        if len(f) < 15 or f[7] in SKIP_CODES:
            continue
        name, lat, lon, cc, admin1, pop = f[1], f[4], f[5], f[8], f[10], f[14] or "0"
        label = f"{name}, {admin1}" if cc == "US" and admin1 else f"{name}, {cc}"
        out.append(f"{label}\t{lat}\t{lon}\t{pop}")
    return "\n".join(out) + "\n"


async def download(client: httpx.AsyncClient, dest: Path) -> None:
    res = await client.get(URL, timeout=60)
    res.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(res.content)) as zf:
        raw = zf.read("cities1000.txt").decode("utf-8")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(convert(raw), encoding="utf-8")


def load(path: Path) -> Places:
    names, lats, lons, pops = [], [], [], []
    for line in path.read_text(encoding="utf-8").splitlines():
        label, lat, lon, pop = line.split("\t")
        names.append(label)
        lats.append(float(lat))
        lons.append(float(lon))
        pops.append(int(pop))
    return Places(names, np.array(lats), np.array(lons), np.array(pops))


async def get_places(client: httpx.AsyncClient, data_dir: Path) -> Places:
    path = data_dir / "places.tsv"
    async with _lock:
        if path not in _loaded:
            if not path.exists():
                await download(client, path)
            _loaded[path] = load(path)
    return _loaded[path]


def nearest_town(places: Places, lat: float, lon: float) -> tuple[str, float, int] | None:
    """(label, great-circle km, population) of the closest place."""
    if not places.names:
        return None
    p1, p2 = np.radians(lat), np.radians(places.lat)
    dphi = p2 - p1
    dlmb = np.radians(places.lon - lon)
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dlmb / 2) ** 2
    km = 2 * EARTH_KM * np.arcsin(np.sqrt(np.clip(a, 0, 1)))
    i = int(np.argmin(km))
    return places.names[i], round(float(km[i]), 2), int(places.population[i])
