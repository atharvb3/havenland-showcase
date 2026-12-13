"""Design storms: NOAA Atlas 14 point precipitation frequency estimates (NOAA's Hydrometeorological
Design Studies Center, US public domain), the rainfall depths stormwater sizing starts from.

The PFDS text service gives, for a point, the rain that falls in each duration (5 minutes to 60
days) at each average recurrence interval (1 to 1000 years), partial-duration series. It's read
in inches, which PFDS gives to three significant figures (its metric table rounds to whole
millimetres), and converted to mm. Atlas 14 doesn't cover every state (the Pacific Northwest and
a few others are still on older atlases): there, and outside the US, the answer is "unknown"
with NOAA's reason.
"""

import re

import httpx
from pydantic import Field

from app.adapters.base import USER_AGENT, check, now_iso
from app.cache import ResponseCache, cache_key
from app.models import Model
from app.structures import in_us

URL = "https://hdsc.nws.noaa.gov/cgi-bin/new/fe_text_mean.csv"
SOURCE = "NOAA Atlas 14 precipitation frequency (PFDS), partial-duration series"

# Durations as PFDS labels them, in minutes.
_MINUTES = {"min": 1, "hr": 60, "day": 1440}


class Duration(Model):
    label: str
    minutes: int
    # Depth for each ARI in `aris`, mm.
    depths_mm: list[float]


class Rainfall(Model):
    status: str  # "ok" or "unknown"
    source: str
    note: str | None = None
    volume: str | None = None  # e.g. "NOAA Atlas 14 Volume 1 Version 5"
    project_area: str | None = None
    aris: list[int] = Field(default=[])
    durations: list[Duration] = Field(default=[])
    retrieved_at: str


def parse(text: str) -> Rainfall:
    """The PFDS text table, or "unknown" with its error message."""
    if m := re.search(r"ErrorMsg\s*=\s*'([^']*)'", text):
        return Rainfall(status="unknown", source=SOURCE, note=m[1].strip(), retrieved_at=now_iso())
    lines = [ln.strip() for ln in text.splitlines()]
    if not lines or "(inches)" not in lines[0]:
        return Rainfall(
            status="unknown",
            source=SOURCE,
            note=f"Unexpected answer: {text[:120]!r}",
            retrieved_at=now_iso(),
        )
    volume = lines[1] if len(lines) > 1 else None
    area = next(
        (ln.split(":", 1)[1].strip() for ln in lines if ln.startswith("Project area:")), None
    )
    aris: list[int] = []
    durations: list[Duration] = []
    for ln in lines:
        if ln.startswith("by duration for ARI"):
            aris = [int(v) for v in ln.split(":", 1)[1].strip(" ,").split(",") if v.strip()]
            continue
        if aris and (m := re.match(r"^(\d+)-(min|hr|day):,\s*(.+)$", ln)):
            values = [round(float(v) * 25.4, 1) for v in m[3].split(",") if v.strip()]
            if len(values) == len(aris):
                durations.append(
                    Duration(
                        label=f"{m[1]}-{m[2]}",
                        minutes=int(m[1]) * _MINUTES[m[2]],
                        depths_mm=values,
                    )
                )
        elif aris and durations:
            break  # the depth table ends at the first line that isn't a duration
    if not durations:
        return Rainfall(
            status="unknown",
            source=SOURCE,
            note="No depth table in the answer",
            retrieved_at=now_iso(),
        )
    return Rainfall(
        status="ok",
        source=SOURCE,
        volume=volume,
        project_area=area,
        aris=aris,
        durations=durations,
        retrieved_at=now_iso(),
    )


async def rainfall_at(
    client: httpx.AsyncClient, cache: ResponseCache, lat: float, lon: float
) -> Rainfall:
    if not in_us(lat, lon):
        return Rainfall(
            status="unknown",
            source=SOURCE,
            note="NOAA Atlas 14 covers the US only",
            retrieved_at=now_iso(),
        )
    key = cache_key("rainfall", round(lat, 3), round(lon, 3), "v2")
    if hit := cache.get(key):
        return Rainfall(**hit)
    params = {
        "lat": f"{lat:.4f}",
        "lon": f"{lon:.4f}",
        "data": "depth",
        "units": "english",
        "series": "pds",
    }
    try:
        res = await client.get(URL, params=params, headers={"User-Agent": USER_AGENT}, timeout=40)
        result = parse(check(res, "NOAA PFDS").text)
    except Exception as err:  # noqa: BLE001 - any failure is "unknown"
        return Rainfall(
            status="unknown",
            source=SOURCE,
            note=f"Couldn't reach NOAA's rainfall service: {err}"[:200],
            retrieved_at=now_iso(),
        )
    # A point outside Atlas 14 stays outside: cache that answer too, but not an outage.
    cache.set(key, result.model_dump())
    return result
