"""The design air freezing index at the nearest NOAA station: how cold a winter gets, once in a
hundred years, in °F-days below freezing.

NOAA NCEI's 1981-2010 supplemental normals give each of 5,600 US stations' air freezing index
return periods (1.1 to 100 years, fitted to a generalized extreme value distribution; Bilotta et
al. 2015). NCEI says to use the 100-year value for frost-protected shallow foundations: it's the
"design air freezing index" the IRC (R403.3) and ASCE 32 size them from. The ordinary footing
depth (the frost line) isn't in any national dataset: the local building department sets it
(IRC Table R301.2(1)), except where a state's code sets it by county (app/frost_lines.py:
Minnesota), which is added here. Two static text files (about 1 MB, US government work), read
once into data/ and refreshed yearly.

Not the same as the site card's per-winter freezing index (ERA5, the last ten winters): this is
a long record's extreme at a station, which may sit at another elevation.
"""

import math
import time

import httpx

from app import frost_lines
from app.adapters.base import USER_AGENT, AdapterError, Uncacheable, check, sourced
from app.adapters.loadprofile import county_at
from app.config import Settings
from app.models import Frost, Sourced

SOURCE = "NOAA NCEI 1981-2010 Normals, air freezing index return periods"
BASE = "https://www.ncei.noaa.gov/data/normals-old/1981-2010/supplemental"
RTP_URL = f"{BASE}/products/air-freezing-index/rtp-tavg-afzndx.txt"
INV_URL = f"{BASE}/station-inventories/afi-inventory.txt"
MAX_AGE_S = 365 * 86400
MAX_KM = 80.0  # no station nearer: unknown
PERIODS = (1.1, 1.25, 2, 2.5, 3.3, 5, 10, 20, 25, 50, 100)  # years, the file's column order
FLAGS = {
    "C": "complete record",
    "S": "standard (a few years missing)",
    "R": "representative (an incomplete record, scaled)",
    "P": "provisional (10+ years)",
    "Q": "quasi-normal (a short record)",
}


def cache_params(_settings: Settings) -> str:
    return "v3"


async def _file(client: httpx.AsyncClient, settings: Settings, url: str, name: str) -> str:
    folder = settings.data_dir / "ncei_afi"
    path = folder / name
    if not path.exists() or time.time() - path.stat().st_mtime > MAX_AGE_S:
        res = check(
            await client.get(url, headers={"User-Agent": USER_AGENT}, timeout=60), "NOAA NCEI"
        )
        folder.mkdir(parents=True, exist_ok=True)
        path.write_text(res.text, encoding="utf-8")
    return path.read_text(encoding="utf-8")


def parse_inventory(text: str) -> dict[str, dict]:
    """Station id -> lat, lon, elevation (m), state and name."""
    out = {}
    for line in text.splitlines():
        if len(line) < 40:
            continue
        try:
            out[line[0:11]] = {
                "lat": float(line[12:20]),
                "lon": float(line[21:30]),
                "elev_m": float(line[31:37]),
                "state": line[38:40].strip(),
                "name": line[41:71].strip(),
            }
        except ValueError:
            continue
    return out


def parse_return_periods(text: str) -> dict[str, list[tuple[int | None, str]]]:
    """Station id -> eleven (value °F-days, flag) pairs, in PERIODS order. Columns as NCEI's
    readme gives them: id 1-11, then each value in 5 columns and its flag in 1, from column 19."""
    out = {}
    for line in text.splitlines():
        if len(line) < 94:
            continue
        vals = []
        for k in range(11):
            start = 18 + k * 7
            raw, flag = line[start : start + 5].strip(), line[start + 5 : start + 6].strip()
            try:
                v = int(raw)
            except ValueError:
                v = None
            vals.append((v if v is not None and v >= 0 else None, flag))
        out[line[0:11]] = vals
    return out


def station_name(raw: str) -> str:
    """NOAA's "MTN HOME 1 NNW" as "Mtn Home 1 NNW": compass points stay capitals."""
    return " ".join(
        w if w.isupper() and len(w) <= 3 and set(w) <= set("NSEW") else w.title()
        for w in raw.split()
    )


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def nearest(inv: dict, rtp: dict, lat: float, lon: float) -> tuple[str, float] | None:
    best = None
    for sid, s in inv.items():
        row = rtp.get(sid)
        if not row or row[-1][0] is None:
            continue
        d = km(lat, lon, s["lat"], s["lon"])
        if best is None or d < best[1]:
            best = (sid, d)
    return best


async def code_depth(client: httpx.AsyncClient, lat: float, lon: float):
    """The state rule's footing depth for frost at a point, or None (and why not, if it failed).
    Census is asked for the county only inside a state that has a table."""
    if not frost_lines.in_a_table_state(lat, lon):
        return None, None
    try:
        return frost_lines.code_depth(await county_at(client, lat, lon)), None
    except (AdapterError, httpx.HTTPError) as err:
        return None, f"The county couldn't be read for the state's footing depth: {err}"


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, settings: Settings
) -> Sourced | Uncacheable:
    try:
        inv = parse_inventory(await _file(client, settings, INV_URL, "afi-inventory.txt"))
        rtp = parse_return_periods(await _file(client, settings, RTP_URL, "rtp-tavg-afzndx.txt"))
    except (OSError, UnicodeError) as err:
        raise AdapterError(f"NOAA's freezing index files unreadable: {err}") from err
    code, code_err = await code_depth(client, lat, lon)
    hit = nearest(inv, rtp, lat, lon)
    notes = []
    if hit is None or hit[1] > MAX_KM:
        notes.append(f"No NOAA freezing-index station within {MAX_KM:.0f} km.")
        value = Frost() if code else None
    else:
        sid, dist = hit
        s, row = inv[sid], rtp[sid]
        value = Frost(
            station_id=sid,
            station=f"{station_name(s['name'])}, {s['state']}",
            distance_km=round(dist, 1),
            station_elevation_m=s["elev_m"],
            design_afi_f_days=row[-1][0],
            typical_afi_f_days=row[2][0],
            record=FLAGS.get(row[-1][1]),
        )
        notes.append(
            "The 100-year air freezing index: NCEI says to use it for frost-protected shallow "
            "foundations (IRC R403.3)."
        )
    source = SOURCE
    if code and value is not None:
        value = value.model_copy(
            update={
                "code_depth_ft": code.depth_ft,
                "code_zone": code.zone,
                "code_county": code.county,
                "code_rule": code.rule,
                "code_url": code.url,
                "code_published": code.published,
                "code_note": code.note,
            }
        )
        source = f"{SOURCE} · {code.rule} (read {code.read}) · US Census geographies"
        notes.append(f"{code.rule} sets the footing depth for frost in {code.county}.")
    else:
        notes.append("The frost line for ordinary footings is set by the building department.")
    result = sourced(value, source, unit="°F-days", note=" ".join(notes))
    if code_err:  # shown, but asked again next time rather than kept for a month
        result.note = f"{result.note} {code_err}"
        return Uncacheable(result)
    return result
