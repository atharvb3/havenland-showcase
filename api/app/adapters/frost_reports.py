"""Frost depth as reported to the National Weather Service's North Central River Forecast Center:
frost tubes, electronic probes and diggers' reports (construction, cemeteries) at about 300 sites
in the upper Midwest (WI, MN, MI, IL, ND, IA, SD, IN), 2004 to 2024.

NCRFC publishes the archive as one zip of yearly CSVs (inches below the surface, US government
work), read once into data/ncrfc/ and summarised there, refreshed yearly. NCRFC says the data
isn't quality-controlled, and some rows are impossible (-902 in, 420 in), so:

- a reading counts only from 0 to 120 in, November to April;
- a winter counts only with MIN_REPORTS readings, enough to catch its peak;
- a winter's peak is the deepest reading another of its next three deepest readings comes within
  a quarter of: a lone spike above every other report that winter isn't taken.

Used by soil_frost.py beside the NRCS soil-temperature stations.
"""

import csv
import io
import json
import statistics
import time
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check
from app.adapters.frost import km
from app.models import FrostReportSite, FrostReportWinter

SOURCE = "NWS North Central River Forecast Center frost depth reports (2004-2024)"
URL = "https://www.weather.gov/source/ncrfc/Frost%20Depth/Frost_Depth_Archive.zip"
PAGE = "https://www.weather.gov/ncrfc/lmi_frostdepthmap"
MAX_AGE_S = 365 * 86400
MAX_KM = 50.0
MIN_REPORTS = 8
MIN_WINTERS = 3
MAX_IN = 120.0
# NCRFC's service area, roughly: points outside don't need the archive.
BOX = (36.0, -104.5, 49.5, -82.0)  # south, west, north, east


def in_area(lat: float, lon: float) -> bool:
    s, w, n, e = BOX
    return s <= lat <= n and w <= lon <= e


def peak(readings: list[float]) -> float | None:
    vals = sorted((d for d in readings if 0 <= d <= MAX_IN), reverse=True)
    for i, v in enumerate(vals):
        if v == 0:
            return 0.0
        if any(o >= 0.75 * v for o in vals[i + 1 : i + 4]):
            return v
    return None


def summarise(files: dict[str, str]) -> dict:
    """Yearly CSV texts -> {nws_id: {name, state, lat, lon, winters: {winter: [peak, n]}}}."""
    sites: dict[str, dict] = {}
    readings: dict[str, dict[int, list[float]]] = defaultdict(lambda: defaultdict(list))
    for text in files.values():
        for r in csv.DictReader(io.StringIO(text)):
            try:
                depth = float(r["frostdepth(in)"])
                t = datetime.strptime(r["datetime(GMT)"].strip(), "%m/%d/%Y %H:%M")
                lat, lon = float(r["latitude"]), float(r["longitude"])
            except (KeyError, ValueError, TypeError):
                continue
            if t.month not in (11, 12, 1, 2, 3, 4):
                continue
            sid = r["nws_id"].strip()
            sites[sid] = {
                "name": r.get("sitename", "").strip(),
                "state": r.get("sitestate", "").strip(),
                "lat": lat,
                "lon": lon,
            }
            readings[sid][t.year + 1 if t.month >= 11 else t.year].append(depth)
    out = {}
    for sid, by_winter in readings.items():
        winters = {}
        for w, vals in by_winter.items():
            if len(vals) < MIN_REPORTS:
                continue
            p = peak(vals)
            if p is not None:
                winters[str(w)] = [p, len(vals)]
        if winters:
            out[sid] = {**sites[sid], "winters": winters}
    return out


async def summary(client: httpx.AsyncClient, data_dir: Path) -> dict:
    folder = data_dir / "ncrfc"
    path = folder / "frost_depth_summary.json"
    if not path.exists() or time.time() - path.stat().st_mtime > MAX_AGE_S:
        res = check(
            await client.get(URL, headers={"User-Agent": USER_AGENT}, timeout=120), "NWS NCRFC"
        )
        try:
            with zipfile.ZipFile(io.BytesIO(res.content)) as z:
                files = {
                    n: z.read(n).decode("utf-8", errors="replace")
                    for n in z.namelist()
                    if n.endswith("_frost_depth.csv")
                }
        except zipfile.BadZipFile as err:
            raise AdapterError(f"NWS NCRFC's frost archive isn't a zip: {err}") from err
        if not files:
            raise AdapterError("NWS NCRFC's frost archive has no yearly files")
        folder.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(summarise(files)), encoding="utf-8")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        raise AdapterError(f"NWS NCRFC frost summary unreadable: {err}") from err


def nearest(sites: dict, lat: float, lon: float) -> FrostReportSite | None:
    best = None
    for sid, s in sites.items():
        if len(s["winters"]) < MIN_WINTERS:
            continue
        d = km(lat, lon, s["lat"], s["lon"])
        if d <= MAX_KM and (best is None or d < best[0]):
            best = (d, sid, s)
    if best is None:
        return None
    d, sid, s = best
    winters = [
        FrostReportWinter(winter=int(w), peak_in=p, reports=n)
        for w, (p, n) in sorted(s["winters"].items())
    ]
    return FrostReportSite(
        nws_id=sid,
        name=s["name"],
        state=s["state"],
        distance_km=round(d, 1),
        winters=winters,
        median_peak_in=statistics.median(w.peak_in for w in winters),
    )
