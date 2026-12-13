"""Public land for sale: the few government sources that publish land for sale in a form that
can be read, and a directory of official sale pages to link to.

- **Arkansas Commissioner of State Lands (COSL)**: tax-delinquent land the state sells after
  its auctions, and the auctions running now, read from the auction site's own list (JSON).
  Parcel numbers match Arkansas's statewide parcel layer, so each opens through Havenland's
  parcel search. Read at most daily and cached. Owner names are dropped before anything is
  kept. **Flag:** the endpoint is the site's own, undocumented, and the site says "All rights
  reserved"; confirm with COSL (land@cosl.org) before any public launch (ATTRIBUTIONS).
- **BLM sale notices** in the Federal Register (its API, public domain): "Notice of Realty
  Action" sales of public land. Only competitive and modified-competitive sales are kept: direct
  sales go to a named buyer and aren't open to anyone.
- **A directory** of official pages that publish land for sale only as web pages or PDFs (county
  tax-deed lists, USDA's resales): linked, never read.

Prices and acres are as each source publishes them, with when they were read; an acreage of 0
in COSL's list means unknown. Tax-sale title can be clouded: every COSL item carries the
reminder to have the title checked.
"""

import json
import re
import time
from datetime import UTC, date, datetime
from pathlib import Path

import httpx

from app.adapters.base import AdapterError
from app.models import Model

COSL_GRID = "https://auction.cosl.org/auctions/grid_read"
COSL_HOME = "https://auction.cosl.org/"
FEDREG = "https://www.federalregister.gov/api/v1/documents.json"
CACHE_S = 24 * 3600
TITLE_NOTE = "Tax-sale land: have the title checked by a title company or attorney before you bid."


class ForSale(Model):
    source: str
    state: str
    county: str | None = None
    parcel_number: str | None = None
    acres: float | None = None  # as published; None where the source gives none (or 0)
    price: float | None = None  # the starting bid or price, as published
    current_bid: float | None = None
    bids: int | None = None
    ends: str | None = None
    plss: str | None = None
    title: str | None = None
    url: str
    note: str | None = None


class LandSales(Model):
    items: list[ForSale]
    source: str
    retrieved_at: str
    note: str | None = None


class SalePage(Model):
    name: str
    covers: str
    what: str
    format: str
    url: str
    checked: str


DIRECTORY = [
    SalePage(
        name="Arkansas Commissioner of State Lands auctions",
        covers="Arkansas",
        what="Tax-delinquent land: auctions, then post-auction sales",
        format="Web site (read by Havenland)",
        url=COSL_HOME,
        checked="2026-10-30",
    ),
    SalePage(
        name="Yavapai County parcels for sale under tax deed",
        covers="Yavapai County, AZ",
        what="Tax-deeded parcels sold over the counter (mostly slivers)",
        format="PDF, revised 04/02/2025",
        url="https://www.yavapaiaz.gov/files/sharedassets/public/v/1/mapping-and-properties/"
        "parcelsforsaleundertaxdeedsale-04022025-2.pdf",
        checked="2026-10-30",
    ),
    SalePage(
        name="Greene County, MO collector's tax sale list",
        covers="Greene County, MO",
        what="Tax sale: buys a certificate of purchase, not the land outright",
        format="PDF",
        url="https://greenecountymo.gov/files/file.php?id=46641",
        checked="2026-10-30",
    ),
    SalePage(
        name="USDA Farm Service Agency resales",
        covers="United States",
        what="Farm property the FSA holds and resells",
        format="Web search",
        url="https://properties.sc.egov.usda.gov/resales/public/searchFSA",
        checked="2026-10-30",
    ),
    SalePage(
        name="BLM Notices of Realty Action (Federal Register)",
        covers="Western states",
        what="Sales of public land; competitive sales are open to bidders",
        format="Federal Register notices (read by Havenland)",
        url="https://www.federalregister.gov/documents/search?conditions%5Bagencies%5D%5B%5D="
        "land-management-bureau&conditions%5Bterm%5D=%22notice+of+realty+action%22+sale",
        checked="2026-10-30",
    ),
]


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _cached(path: Path) -> dict | None:
    if path.exists() and time.time() - path.stat().st_mtime < CACHE_S:
        return json.loads(path.read_text(encoding="utf-8"))
    return None


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def cosl_items(rows: list[dict]) -> list[ForSale]:
    out = []
    for r in rows:
        twp, rng, sec = r.get("Township"), r.get("Range"), r.get("Section")
        plss = (
            f"T{twp} R{rng}" + (f" S{sec}" if sec not in (None, "", "0") else "")
            if twp and rng
            else None
        )
        out.append(
            ForSale(
                source="Arkansas Commissioner of State Lands",
                state="AR",
                county=(str(r.get("CoSLCountyName") or "").title() or None),
                parcel_number=r.get("CoSLParcelNumber"),
                acres=_num(r.get("Acreage")),
                price=_num(r.get("StartingBid")),
                current_bid=_num(r.get("CurrentBid")),
                bids=int(r.get("NumberOfBids") or 0),
                ends=r.get("End"),
                plss=plss,
                url=COSL_HOME,
                note=TITLE_NOTE,
            )
        )
    return out


async def cosl_sales(client: httpx.AsyncClient, data_dir: Path, county: str | None) -> LandSales:
    """Arkansas's state-land sales, statewide or in one county (read daily, cached)."""
    key = (county or "all").strip().upper()
    path = data_dir / "land_sales" / f"cosl_{''.join(c for c in key if c.isalnum())}.json"
    rows = _cached(path)
    if rows is None:
        body = {"sort": "", "page": "1", "pageSize": "4000", "group": ""}
        body["filter"] = f"CoSLCountyName~eq~'{key}'" if county else ""
        res = await client.post(COSL_GRID, data=body, timeout=60)
        if res.status_code != 200:
            raise AdapterError(f"COSL answered {res.status_code}")
        data = res.json()
        # Owner names are never kept.
        rows = {
            "rows": [
                {k: v for k, v in r.items() if "owner" not in k.lower()}
                for r in (data.get("Data") or [])
            ],
            "read": _now(),
        }
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(rows), encoding="utf-8")
    items = cosl_items(rows["rows"])
    return LandSales(
        items=items,
        source="Arkansas Commissioner of State Lands (auction.cosl.org)",
        retrieved_at=rows["read"],
        note="Acres as COSL publishes them; most of its list gives none (unknown). Prices are "
        "starting bids. Open a parcel to see its mapped outline and acres.",
    )


def competitive(title: str, abstract: str = "") -> bool:
    """A sale open to bidders: competitive, modified competitive, sealed-bid or auction; not a
    direct (non-competitive) sale or conveyance to a named buyer, and not a plan amendment or
    classification that only mentions a sale."""
    t = " ".join(f"{title} {abstract}".lower().replace("-", " ").split())
    if any(w in t for w in ("non competitive", "noncompetitive", "direct sale", "(direct)")):
        return False
    head = " ".join(title.lower().replace("-", " ").split())
    selling = "sale" in head or "auction" in head
    return selling and any(w in t for w in ("competitive", "sealed bid", "auction"))


MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december"
DATE = re.compile(rf"\b({MONTHS})\s+(\d{{1,2}}),\s+(\d{{4}})", re.I)
RECENT_DAYS = 270  # a notice comes out 60 days or more before its sale, rarely over 6 months


def sale_date(text: str) -> date | None:
    """The latest date written in a notice's summary (the sale or bid-opening day), if any."""
    found = []
    for m in DATE.finditer(text or ""):
        try:
            found.append(datetime.strptime(" ".join(m.groups()), "%B %d %Y").date())
        except ValueError:
            continue
    return max(found) if found else None


async def blm_sales(
    client: httpx.AsyncClient, data_dir: Path, today: date | None = None
) -> LandSales:
    """BLM competitive sales of public land from the Federal Register (read daily, cached)."""
    path = data_dir / "land_sales" / "blm_fedreg.json"
    data = _cached(path)
    if data is None:
        params = {
            "conditions[agencies][]": "land-management-bureau",
            "conditions[term]": '"notice of realty action" sale',
            "conditions[type][]": "NOTICE",
            "per_page": "100",
            "order": "newest",
            "fields[]": ["title", "publication_date", "html_url", "abstract", "document_number"],
        }
        res = await client.get(FEDREG, params=params, timeout=60)
        if res.status_code != 200:
            raise AdapterError(f"The Federal Register answered {res.status_code}")
        data = {"results": res.json().get("results") or [], "read": _now()}
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")
    today = today or datetime.now(UTC).date()
    items = []
    for r in data["results"]:
        if not competitive(r.get("title") or "", r.get("abstract") or ""):
            continue
        when = sale_date(r.get("abstract") or "")
        try:
            published = date.fromisoformat(r.get("publication_date") or "")
        except ValueError:
            continue
        # Upcoming only: a sale date in the summary that's still ahead, or (most summaries give
        # none) a notice recent enough that its sale hasn't passed.
        if when is not None and when < today:
            continue
        if when is None and (today - published).days > RECENT_DAYS:
            continue
        items.append(
            ForSale(
                source="Bureau of Land Management, via the Federal Register",
                state="",
                title=r.get("title"),
                ends=when.isoformat() if when else None,
                url=r.get("html_url") or "",
                note=f"Published {published}. "
                + (
                    "Sale terms, acres and price are in the notice."
                    if when
                    else "The sale date, terms, acres and price are in the notice."
                ),
            )
        )
    return LandSales(
        items=items,
        source="Federal Register API (public domain)",
        retrieved_at=data["read"],
        note="Upcoming competitive and modified-competitive sales only (a sale date still ahead, "
        f"or a notice from the last {RECENT_DAYS} days); direct sales to a named buyer and "
        "past sales aren't listed.",
    )
