"""Find a parcel by its number (APN, PIN, tax ID) in a state, from the same public parcel layers
"Look up parcel" uses.

Which field holds a layer's parcel number is already written in its reader (`Service.read`);
it's found here by probing the reader one attribute at a time, so every layer the app reads is
searchable without listing the fields again. The number is tried as typed, in capitals, and
with spaces, dashes and dots taken out (counties write the same number "100-17-015G" or
"10017015G"), against each number field: as text, and as a number when it's all digits.

Only ArcGIS REST layers asked with the shared point query are searched (`Service.query` None);
layers with their own query (Texas's identify, cadastres abroad) aren't, and say so.
"""

import asyncio
import re
from functools import cache

import httpx

from app.adapters.base import AdapterError, check, json_of
from app.models import Model
from app.parcels import SERVICES, ParcelRecord, Service, pick_polygon, record_from

PROBE = "HVNPROBE7"
PARALLEL = 6


class _Probe(dict):
    """A record that remembers which attributes a reader asks for."""

    def __init__(self) -> None:
        super().__init__()
        self.asked: list[str] = []

    def get(self, key, default=None):  # type: ignore[override]
        self.asked.append(key)
        return default

    def __getitem__(self, key):
        self.asked.append(key)
        raise KeyError(key)

    def __contains__(self, key) -> bool:
        self.asked.append(key)
        return False


@cache
def id_fields(svc: Service) -> tuple[str, ...]:
    """The attribute names a service's reader takes its parcel number from, in its order."""
    probe = _Probe()
    try:
        svc.read(probe)
    except Exception:  # a reader may index into missing values; the keys asked so far count
        pass
    out: list[str] = []
    for key in dict.fromkeys(probe.asked):
        try:
            info = svc.read({key: PROBE})
        except Exception:
            continue
        if PROBE in str(info.get("parcel_id") or ""):
            out.append(key)
    return tuple(out)


def variants(number: str) -> list[str]:
    """The ways a parcel number may be written: as typed, in capitals, and compacted; and, for
    a number of three or more dashed groups led by a three-digit one (a county's code, as in
    "005-001-04352-000"), without that first group."""
    typed = " ".join(number.split())
    compact = _compact(typed)
    out = [typed, typed.upper(), compact]
    groups = typed.split("-")
    if len(groups) >= 4 and re.fullmatch(r"\d{3}", groups[0]):
        out.append("-".join(groups[1:]).upper())
    return list(dict.fromkeys(out))


def county_key(name: str | None) -> str:
    """A county's name for comparing: "Park County" and "PARK" are both "park"."""
    v = (name or "").lower()
    for word in (" county", " parish", " borough", " co.", " co"):
        v = v.removesuffix(word)
    return re.sub(r"[^a-z]", "", v)


def _quote(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


class ParcelSearch(Model):
    record: ParcelRecord | None
    lat: float | None = None  # a point inside the parcel (its outline's centroid area)
    lon: float | None = None
    searched: list[str]  # the layers asked
    not_searched: list[str]  # layers in the state that can't be asked by number
    # Other counties where a parcel has this number (asked for a county, it isn't shown when
    # it's only in another: these say where).
    elsewhere: list[str] = []


def searchable(state: str, county: str | None) -> tuple[list[Service], list[Service]]:
    """The state's US layers that can be asked by number (the county's first), and the rest."""
    here = [s for s in SERVICES if s.country == "US" and s.state == state.upper()]
    ok = [s for s in here if s.query is None and id_fields(s)]
    rest = [s for s in here if s not in ok]
    if county:
        c = county.lower().replace(" county", "").replace(" parish", "").strip()
        ok.sort(key=lambda s: 0 if c and c in s.covers.lower() else 1)
    return ok, rest


async def _get(client: httpx.AsyncClient, svc: Service, q: dict):
    """One query. A server that refuses paging ("Pagination is not supported", Grundy County
    IL's) is asked again without the page size, and the answer cut to it here."""
    data = json_of(check(await client.get(svc.url, params=q, timeout=30), svc.name), svc.name)
    err = data.get("error") if isinstance(data, dict) else None
    if err and "pagination" in str(err).lower() and "resultRecordCount" in q:
        n = int(q["resultRecordCount"])
        q = {k: v for k, v in q.items() if k != "resultRecordCount"}
        data = json_of(check(await client.get(svc.url, params=q, timeout=30), svc.name), svc.name)
        if isinstance(data, dict) and isinstance(data.get("features"), list):
            data["features"] = data["features"][:n]
    return data


async def _ask(client: httpx.AsyncClient, svc: Service, number: str) -> list[dict]:
    """The layer's parcels with this number (a statewide layer can hold it in several
    counties); [] when none."""
    for field in id_fields(svc):
        for v in variants(number):
            wheres = [f"UPPER({field}) = {_quote(v.upper())}"]
            if v.isdigit():
                wheres.append(f"{field} = {v}")
            for where in wheres:
                q = {
                    "where": where,
                    "outFields": "*",
                    "returnGeometry": "true",
                    "outSR": "4326",
                    "f": "geojson",
                    "resultRecordCount": "10",
                }
                try:
                    data = await _get(client, svc, q)
                except (httpx.HTTPError, AdapterError):
                    continue
                if not isinstance(data, dict) or "error" in data:
                    continue  # e.g. UPPER on a number field: the next form may work
                feats = [f for f in data.get("features") or [] if pick_polygon(f.get("geometry"))]
                if feats:
                    return feats
    # Last: the layer may write separators the person didn't ("100-17-015G" for 10017015G).
    # A LIKE with a wildcard between characters finds it; only a record whose number, compacted,
    # is the same is taken.
    want = _compact(number)
    if 4 <= len(want) <= 30:
        pattern = "%".join(want)
        for field in id_fields(svc):
            q = {
                "where": f"UPPER({field}) LIKE {_quote(pattern)}",
                "outFields": "*",
                "returnGeometry": "true",
                "outSR": "4326",
                "f": "geojson",
                "resultRecordCount": "20",
            }
            try:
                data = await _get(client, svc, q)
            except (httpx.HTTPError, AdapterError):
                continue
            if not isinstance(data, dict) or "error" in data:
                continue
            feats = [
                f
                for f in data.get("features") or []
                if _compact(str((f.get("properties") or {}).get(field) or "")) == want
                and pick_polygon(f.get("geometry"))
            ]
            if feats:
                return feats
    return []


def _compact(v: str) -> str:
    return re.sub(r"[\s\-.]", "", v).upper()


def _inside_point(ring: list[tuple[float, float]]) -> tuple[float, float]:
    """The ring's area centroid (lon, lat); fine for showing where a parcel is."""
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1], strict=True):
        cross = x0 * y1 - x1 * y0
        a += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(a) < 1e-15:
        return ring[0]
    return cx / (3 * a), cy / (3 * a)


async def parcel_by_number(
    client: httpx.AsyncClient, state: str, number: str, county: str | None = None
) -> ParcelSearch:
    ok, rest = searchable(state, county)
    gate = asyncio.Semaphore(PARALLEL)
    want = county_key(county)

    async def one(svc: Service):
        async with gate:
            return svc, await _ask(client, svc, number)

    def county_of(svc: Service, feat: dict) -> str | None:
        got = svc.read(feat.get("properties") or {}).get("county")
        return str(got).strip() if got else None

    def in_county(svc: Service, feat: dict) -> bool | None:
        """True in the county, False in another, None when the record doesn't say (Vermont's
        parcels are kept by towns): taken only when no record is known to be in the county."""
        got = county_of(svc, feat)
        if got:
            return county_key(got) == want
        if want in county_key(svc.covers.split(",")[0]):  # a county's own layer
            return True
        return None

    # The county's own layers first (in order), then the rest of the state's together. Asked for
    # a county, only a parcel in that county is taken: a statewide layer holds the same number in
    # other counties.
    first = [s for s in ok if want and want in county_key(s.covers.split(",")[0])]
    found: tuple[Service, dict] | None = None
    seen: list[tuple[Service, dict]] = []
    for batch in (first, [s for s in ok if s not in first]):
        for svc, feats in await asyncio.gather(*(one(s) for s in batch)):
            seen += [(svc, f) for f in feats]
        fits = [(s, f) for s, f in seen if not want or in_county(s, f)]
        maybe = [(s, f) for s, f in seen if want and in_county(s, f) is None]
        if fits or maybe:
            found = (fits or maybe)[0]
            break
    others = {county_of(s, f) for s, f in seen} - {None}
    if found:
        others.discard(county_of(*found))
    elsewhere = sorted(c for c in others if c)
    searched = [s.name for s in ok]
    not_searched = [s.name for s in rest]
    if not found:
        return ParcelSearch(
            record=None, searched=searched, not_searched=not_searched, elsewhere=elsewhere
        )
    hit, feat = found
    record = record_from(hit, feat, pick_polygon(feat.get("geometry")), 0)
    lon, lat = _inside_point([tuple(p) for p in record.ring])
    return ParcelSearch(
        record=record,
        lat=lat,
        lon=lon,
        searched=searched,
        not_searched=not_searched,
        elsewhere=elsewhere,
    )
