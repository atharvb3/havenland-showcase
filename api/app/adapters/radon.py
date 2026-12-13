"""EPA radon zone for the county under a site.

EPA's Map of Radon Zones (EPA 402-R-93-071) puts every US county in one of three zones by its
predicted average indoor radon screening level: Zone 1 over 4 pCi/L (highest potential), Zone 2
from 2 to 4, Zone 3 under 2. EPA publishes the county table as JSON (epa.gov/radon); it's read
once into data/ and refreshed yearly. The county comes from the Census Bureau's geographies
service (as for the load profile). A zone is a county's potential, not a reading: EPA says to
test every home, whatever the zone.
"""

import json
import time

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check, json_of, sourced
from app.adapters.loadprofile import county_at
from app.config import Settings
from app.models import Radon, Sourced

SOURCE = "US EPA Map of Radon Zones (county table, epa.gov/radon) · US Census geographies"
URL = "https://www.epa.gov/system/files/other-files/2024-06/radon-zones-202406.json"
MAX_AGE_S = 365 * 86400
MEANING = {
    1: "highest potential: predicted average indoor radon over 4 pCi/L",
    2: "moderate potential: predicted average 2 to 4 pCi/L",
    3: "low potential: predicted average under 2 pCi/L",
}
# State FIPS -> postal code, as EPA's "County, ST" key uses.
STATES = {
    "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT",
    "10": "DE", "11": "DC", "12": "FL", "13": "GA", "15": "HI", "16": "ID", "17": "IL",
    "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD",
    "25": "MA", "26": "MI", "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE",
    "32": "NV", "33": "NH", "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND",
    "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD",
    "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA", "54": "WV",
    "55": "WI", "56": "WY", "72": "PR",
}  # fmt: skip


def cache_params(_settings: Settings) -> str:
    return "v1"


async def table(client: httpx.AsyncClient, settings: Settings) -> list[dict]:
    path = settings.data_dir / "radon_zones.json"
    if not path.exists() or time.time() - path.stat().st_mtime > MAX_AGE_S:
        res = await client.get(URL, headers={"User-Agent": USER_AGENT}, timeout=60)
        data = json_of(check(res, "EPA radon zones"), "EPA radon zones")
        path.write_text(json.dumps(data), encoding="utf-8")
    raw = path.read_text(encoding="utf-8-sig")
    return json.loads(raw).get("data") or []


def zone_for(rows: list[dict], county: dict) -> dict | None:
    """EPA's row for a Census county: "Basename, ST", a city's row where the county is a city."""
    st = STATES.get(str(county.get("STATE")))
    if not st:
        return None
    key = f"{county.get('BASENAME')}, {st}".lower()
    hits = [r for r in rows if str(r.get("County,State", "")).lower() == key]
    if not hits:
        return None
    is_city = str(county.get("NAME", "")).lower().endswith(" city")
    hits.sort(key=lambda r: str(r.get("STATE", "")).endswith("-CITY") != is_city)
    return hits[0]


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, settings: Settings) -> Sourced:
    county = await county_at(client, lat, lon)
    if not county:
        return sourced(None, SOURCE, note="Not in a US county")
    try:
        rows = await table(client, settings)
    except (ValueError, OSError) as err:
        raise AdapterError(f"EPA radon zones unreadable: {err}") from err
    row = zone_for(rows, county)
    zone = str((row or {}).get("Zone", ""))
    if not zone.isdigit():
        return sourced(None, SOURCE, note=f"EPA's table has no zone for {county.get('NAME')}")
    z = int(zone)
    value = Radon(zone=z, county=str(county.get("NAME")), state=STATES[str(county["STATE"])])
    note = (
        f"Zone {z}, {MEANING.get(z, '')}. "
        "A county's potential, not a reading: EPA says to test every home."
    )
    return sourced(value, SOURCE, note=note)
