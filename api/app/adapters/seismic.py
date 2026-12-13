"""Seismic design values from the USGS Seismic Design Web Services (ASCE 7-22; no key).

The service returns the design spectral accelerations a structural engineer starts from at a
point: S_DS and S_D1 (short-period and 1-second design accelerations), the mapped MCE values
S_S and S_1, PGA_M, and the Seismic Design Category for the risk category and site class
asked. Havenland asks for risk category II (ordinary buildings, homes) and the default site
class (the soil isn't known until a geotechnical report): the engineer redoes this for the
real soil.
"""

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import Seismic, Sourced

SOURCE = "USGS Seismic Design Web Services (ASCE 7-22)"
URL = "https://earthquake.usgs.gov/ws/designmaps/asce7-22.json"
RISK_CATEGORY = "II"
SITE_CLASS = "Default"
OUTSIDE = "No design values here (outside the mapped US regions)"


def cache_params(_settings: Settings) -> str:
    return "v1"


def _g(v) -> float | None:
    try:
        return round(float(v), 3)
    except (TypeError, ValueError):
        return None


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    params = {
        "latitude": f"{lat:.5f}",
        "longitude": f"{lon:.5f}",
        "riskCategory": RISK_CATEGORY,
        "siteClass": SITE_CLASS,
        "title": "Havenland",
    }
    # The service redirects to its current path; follow it.
    res = check(await client.get(URL, params=params, follow_redirects=True), "USGS design maps")
    data = json_of(res, "USGS design maps")
    request = data.get("request", {}) if isinstance(data, dict) else {}
    # Outside its maps (anywhere abroad) the service answers status "error" with
    # "Location [lon, lat] out of bounds": that's an answer, not an outage.
    if request.get("status") == "error" and "out of bounds" in str(data.get("response")):
        return sourced(None, SOURCE, note=OUTSIDE)
    if request.get("status") != "success":
        raise AdapterError(f"USGS design maps answered: {str(data)[:200]}")
    d = data.get("response", {}).get("data", {})
    if d.get("sds") is None:
        return sourced(None, SOURCE, note=OUTSIDE)
    seismic = Seismic(
        sds=_g(d.get("sds")),
        sd1=_g(d.get("sd1")),
        ss=_g(d.get("ss")),
        s1=_g(d.get("s1")),
        pgam=_g(d.get("pgam")),
        sdc=d.get("sdc") or None,
        risk_category=RISK_CATEGORY,
        site_class="default",
    )
    note = (
        "ASCE 7-22 design values for risk category II (homes and ordinary buildings) and the "
        "default site class, used when the soil hasn't been tested. A structural engineer "
        "redoes them for the site's real soil."
    )
    return sourced(seismic, SOURCE, note=note)
