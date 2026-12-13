"""The directory and listings: people to find (builders, agents, designers, suppliers, regular
buyers and sellers) and places for sale, posted by their owners or agents.

- Directory: only people who turned on "Show me in the directory" (PublicProfile.listed), with
  only their public profile; an email only when they chose to show it. Licences are shown as
  the person entered them: Havenland doesn't check them, and says so.
- Listings: posted by a signed-in person, about land or a home, optionally from a saved site
  (whose land report the listing links to). The asking price and acres are the lister's own,
  shown as such. Text that tells who may or may not buy (the Fair Housing Act's advertising rule,
  42 U.S.C. 3604(c)) is refused with the reason.
- Examples (app/examples.py) come back alongside, each with example=True, unless asked not to;
  the web app badges them everywhere. They're made up and never stored.

Kept in data/accounts.sqlite beside the accounts; no outside service.
"""

import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from app.accounts import COOKIE, STATE, Accounts, Role, User, listing_problem

Kind = Literal["land", "home", "land_with_plans"]
Status = Literal["active", "pending", "sold", "withdrawn"]

# Phrases HUD has long treated as stating a preference or limit on who may buy (42 U.S.C.
# 3604(c)). Housing for older persons (55+, 62+) is exempt and isn't caught here.
FAIR_HOUSING = re.compile(
    r"\b(adults? only|no (?:children|kids|families|handicapped|disabled|wheelchairs|immigrants)"
    r"|singles only|(?:whites?|christians?|blacks?|hispanics?|muslims?|jews?|catholics?) only"
    r"|english[- ]speak(?:ing|ers) only|perfect for (?:a )?(?:white|christian) famil(?:y|ies))\b",
    re.I,
)


class ListingIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    kind: Kind
    status: Status = "active"
    price_usd: int | None = Field(default=None, ge=0, le=1_000_000_000)  # None: ask
    acres: float | None = Field(default=None, gt=0, le=1_000_000)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    place: str | None = Field(default=None, max_length=120)  # "Near Skull Valley, AZ"
    state: str | None = Field(default=None, pattern=STATE)
    site_id: str | None = Field(default=None, max_length=64, pattern=r"^[\w-]+$")
    description: str = Field(default="", max_length=5000)

    @field_validator("title", "description")
    @classmethod
    def _fair(cls, v: str) -> str:
        m = FAIR_HOUSING.search(v)
        if m:
            raise ValueError(
                f'"{m.group(0)}" states who may or may not buy, which the Fair Housing Act\'s '
                "advertising rule forbids (42 U.S.C. 3604(c)): describe the place, not the buyer"
            )
        return v.strip()


class Lister(BaseModel):
    id: str
    name: str
    type: Role
    brokerage: str | None = None
    listed: bool = False  # in the directory (so a link to their profile opens)
    messages: bool = True  # takes messages


class Listing(ListingIn):
    id: str
    lister: Lister
    created_at: str
    updated_at: str
    example: bool = False
    # Photo ids, cover first: /listing-photos/<id>.jpg (and <id>_t.jpg, a thumbnail).
    photos: list[str] = []
    # The saved site it was posted from has a 3D scan (a splat) to walk through, in Havenland.
    scan: bool = False


MAX_PHOTOS = 12
MAX_PHOTO_BYTES = 20 * 1024 * 1024
PHOTO_SIDE = 1600
THUMB_SIDE = 480


MAX_PIXELS = 50_000_000  # 50 megapixels: larger is refused before decoding


async def read_upload(request: Request, cap: int) -> bytes:
    """The request's body, refused (413) past `cap` bytes without reading the rest."""
    try:
        declared = int(request.headers.get("content-length") or 0)
    except ValueError:
        declared = 0
    if declared > cap:
        raise HTTPException(413, "Photos are taken up to 20 MB")
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > cap:
            raise HTTPException(413, "Photos are taken up to 20 MB")
    if not buf:
        raise HTTPException(413, "That photo was empty")
    return bytes(buf)


def clean_photo(data: bytes) -> tuple[bytes, bytes]:
    """(the photo, a thumbnail) as JPEGs: turned upright, scaled down, and re-encoded without
    its EXIF, so a phone photo's GPS position, camera and time never reach the listing."""
    import io

    from PIL import Image, ImageOps

    im = Image.open(io.BytesIO(data))
    if im.width * im.height > MAX_PIXELS:  # read from the header, before decoding
        raise ValueError("too many pixels")
    im = ImageOps.exif_transpose(im).convert("RGB")  # upright, then the EXIF is dropped
    out = []
    for side in (PHOTO_SIDE, THUMB_SIDE):
        copy = im.copy()
        copy.thumbnail((side, side))
        buf = io.BytesIO()
        copy.save(buf, format="JPEG", quality=85, optimize=True)  # no exif= passed: none kept
        out.append(buf.getvalue())
    return out[0], out[1]


class Person(BaseModel):
    id: str
    name: str
    type: Role
    state: str | None = None
    area: str | None = None
    about: str | None = None
    interests: list[str] = []
    trades: list[str] = []
    brokerage: str | None = None
    licence: str | None = None  # as the person entered it
    licence_state: str | None = None
    # The last check against the state's record (app/licences.py): verified, inactive,
    # not_found, no_source or unknown; its source, when, and the expiry on the record.
    licence_status: str | None = None
    licence_source: str | None = None
    licence_source_url: str | None = None
    licence_checked: str | None = None
    licence_expires: str | None = None
    licence_name_matches: bool | None = None
    no_state_licence: bool = False  # a builder saying their state doesn't license the trade
    # Designers: architect, designer (building designer) or engineer; their firm. Suppliers:
    # the business, and whether they deliver. Their services or goods are in `trades`.
    discipline: str | None = None
    firm: str | None = None
    delivers: bool | None = None
    email: str | None = None  # only when they chose to show it
    phone: str | None = None
    website: str | None = None
    joined: str
    listings: int = 0
    messages: bool = True  # whether they take messages (examples don't)
    example: bool = False


class SearchIn(BaseModel):
    """A listings search to keep, and be told about new matches."""

    kind: Kind | None = None
    state: str | None = Field(default=None, pattern=STATE)
    q: str | None = Field(default=None, max_length=100)
    min_price: int | None = Field(default=None, ge=0)
    max_price: int | None = Field(default=None, ge=0)


class SavedSearch(SearchIn):
    id: str
    created_at: str
    new: int = 0  # matching listings posted since it was last looked at


def matches(x: "Listing", s: SearchIn, include_closed: bool = False) -> bool:
    price = x.price_usd
    return (
        (include_closed or x.status in ("active", "pending"))
        and (s.kind is None or x.kind == s.kind)
        and (s.state is None or x.state == s.state)
        and (s.min_price is None or (price is not None and price >= s.min_price))
        and (s.max_price is None or (price is not None and price <= s.max_price))
        and _matches(f"{x.title} {x.place or ''} {x.description}", s.q)
    )


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def person(u: User, listings: int = 0) -> Person:
    p = u.public
    b = u.builder if u.role == "builder" else None
    a = u.agent if u.role == "agent" else None
    d = u.designer if u.role == "designer" else None
    s = u.supplier if u.role == "supplier" else None
    prof = b or a or d
    chk = prof.licence_check if prof else None
    return Person(
        licence_status=chk.status if chk else None,
        licence_source=chk.source if chk else None,
        licence_source_url=chk.source_url if chk else None,
        licence_checked=chk.checked_at if chk else None,
        licence_expires=chk.expires if chk else None,
        licence_name_matches=chk.name_matches if chk else None,
        no_state_licence=bool(b and b.no_state_licence and not b.licence),
        id=u.id,
        name=u.name,
        type=u.role,
        state=p.state or (a.licence_state if a else None) or (d.licence_state if d else None),
        area=p.area or (prof.area if prof else None) or (s.area if s else None),
        about=p.about or (prof.about if prof else None) or (s.about if s else None),
        interests=list(p.interests) if u.role == "regular" else [],
        trades=list(b.trades if b else d.services if d else s.supplies if s else []),
        brokerage=a.brokerage if a else None,
        discipline=d.discipline if d else None,
        firm=(d.firm if d else None) or (s.business if s else None),
        delivers=s.delivers if s else None,
        licence=prof.licence if prof else None,
        licence_state=prof.licence_state if prof else None,
        email=u.email if p.show_email else None,
        phone=p.phone,
        website=p.website,
        joined=u.created_at,  # a full time: the web app shows it in the viewer's time zone
        listings=listings,
        messages=p.messages,
    )


def _matches(text: str, q: str | None) -> bool:
    return not q or all(w in text.lower() for w in q.lower().split())


class Market:
    def __init__(self, accounts: Accounts, photos_dir=None):
        self.acc = accounts
        self.photos_dir = photos_dir
        with accounts.lock:
            accounts.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS listings (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS saved_listings (
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  listing_id TEXT NOT NULL, created_at TEXT NOT NULL,
                  PRIMARY KEY (user_id, listing_id)
                );
                CREATE TABLE IF NOT EXISTS saved_searches (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, created_at TEXT NOT NULL, seen_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS listing_photos (
                  id TEXT PRIMARY KEY,
                  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
                  idx INTEGER NOT NULL, created_at TEXT NOT NULL
                );
                """
            )
            accounts.conn.commit()

    def _rows(self, where: str = "", args: tuple = ()) -> list[Listing]:
        with self.acc.lock:
            rows = self.acc.conn.execute(
                f"SELECT * FROM listings {where} ORDER BY created_at DESC", args
            ).fetchall()
        out = []
        for r in rows:
            u = self.acc.get(r["user_id"])
            if u is None:
                continue
            out.append(
                Listing(
                    **ListingIn.model_validate_json(r["body"]).model_dump(),
                    id=r["id"],
                    lister=Lister(id=u.id, name=u.name, type=u.role,
                                  brokerage=u.agent.brokerage
                                  if u.agent and u.role == "agent" else None,
                                  listed=u.public.listed and not listing_problem(
                                      u.role, u.builder, u.agent, u.designer, u.supplier),
                                  messages=u.public.messages),
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                    photos=self._photos(r["id"]),
                )
            )  # fmt: skip
        return out

    # --- saved listings and searches ---------------------------------------------------------

    def save(self, user: User, lid: str, on: bool) -> list[str]:
        with self.acc.lock:
            if on:
                self.acc.conn.execute(
                    "INSERT OR IGNORE INTO saved_listings VALUES (?,?,?)", (user.id, lid, _now())
                )
            else:
                self.acc.conn.execute(
                    "DELETE FROM saved_listings WHERE user_id = ? AND listing_id = ?",
                    (user.id, lid),
                )
            self.acc.conn.commit()
        return self.saved_ids(user)

    def saved_ids(self, user: User) -> list[str]:
        with self.acc.lock:
            rows = self.acc.conn.execute(
                "SELECT listing_id FROM saved_listings WHERE user_id = ? ORDER BY created_at DESC",
                (user.id,),
            ).fetchall()
        return [r["listing_id"] for r in rows]

    def searches(self, user: User, every: list["Listing"]) -> list[SavedSearch]:
        with self.acc.lock:
            rows = self.acc.conn.execute(
                "SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at", (user.id,)
            ).fetchall()
        out = []
        for r in rows:
            s = SearchIn.model_validate_json(r["body"])
            new = sum(
                1 for x in every
                if not x.example and x.created_at >= r["seen_at"] and x.lister.id != user.id
                and matches(x, s)
            )  # fmt: skip
            out.append(SavedSearch(**s.model_dump(), id=r["id"], created_at=r["created_at"],
                                   new=new))  # fmt: skip
        return out

    def add_search(self, user: User, s: SearchIn) -> None:
        with self.acc.lock:
            n = self.acc.conn.execute(
                "SELECT COUNT(*) AS n FROM saved_searches WHERE user_id = ?", (user.id,)
            ).fetchone()["n"]
            if n >= 20:
                raise HTTPException(409, "Up to 20 saved searches")
            now = _now()
            row = (secrets.token_hex(6), user.id, s.model_dump_json(), now, now)
            self.acc.conn.execute("INSERT INTO saved_searches VALUES (?,?,?,?,?)", row)
            self.acc.conn.commit()

    def search_seen(self, user: User, sid: str, gone: bool = False) -> None:
        with self.acc.lock:
            if gone:
                self.acc.conn.execute(
                    "DELETE FROM saved_searches WHERE id = ? AND user_id = ?", (sid, user.id)
                )
            else:
                # Past this second: listings stamped in it have been seen (times are to the
                # second, and a listing at the moment of saving counts as new).
                later = (datetime.now(UTC) + timedelta(seconds=1)).isoformat(timespec="seconds")
                self.acc.conn.execute(
                    "UPDATE saved_searches SET seen_at = ? WHERE id = ? AND user_id = ?",
                    (later, sid, user.id),
                )
            self.acc.conn.commit()

    def watchers(self, x: "Listing") -> list[tuple[str, str]]:
        """(user, search id) for every saved search a new listing matches (not the lister's)."""
        with self.acc.lock:
            rows = self.acc.conn.execute("SELECT * FROM saved_searches").fetchall()
        return [
            (r["user_id"], r["id"]) for r in rows
            if r["user_id"] != x.lister.id and matches(x, SearchIn.model_validate_json(r["body"]))
        ]  # fmt: skip

    def _photos(self, lid: str) -> list[str]:
        with self.acc.lock:
            rows = self.acc.conn.execute(
                "SELECT id FROM listing_photos WHERE listing_id = ? ORDER BY idx, created_at",
                (lid,),
            ).fetchall()
        return [r["id"] for r in rows]

    def add_photo(self, user: User, lid: str, data: bytes) -> Listing:
        self._own(user, lid)
        if len(self._photos(lid)) >= MAX_PHOTOS:
            raise HTTPException(409, f"A listing holds up to {MAX_PHOTOS} photos")
        try:
            big, thumb = clean_photo(data)
        except Exception as err:  # noqa: BLE001 - not a picture Pillow can read
            raise HTTPException(422, "That isn't a photo Havenland can read") from err
        pid = secrets.token_hex(8)
        self.photos_dir.mkdir(parents=True, exist_ok=True)
        (self.photos_dir / f"{pid}.jpg").write_bytes(big)
        (self.photos_dir / f"{pid}_t.jpg").write_bytes(thumb)
        with self.acc.lock:
            n = len(self._photos(lid))
            self.acc.conn.execute(
                "INSERT INTO listing_photos VALUES (?,?,?,?)", (pid, lid, n, _now())
            )
            self.acc.conn.commit()
        return self.listing(lid)  # type: ignore[return-value]

    def remove_photo(self, user: User, lid: str, pid: str) -> Listing:
        self._own(user, lid)
        if pid not in self._photos(lid):
            raise HTTPException(404, "No such photo on this listing")
        self._unlink(pid)
        with self.acc.lock:
            self.acc.conn.execute("DELETE FROM listing_photos WHERE id = ?", (pid,))
            self.acc.conn.commit()
        return self.listing(lid)  # type: ignore[return-value]

    def cover(self, user: User, lid: str, pid: str) -> Listing:
        """Make a photo the listing's first (its cover)."""
        self._own(user, lid)
        ids = self._photos(lid)
        if pid not in ids:
            raise HTTPException(404, "No such photo on this listing")
        order = [pid] + [i for i in ids if i != pid]
        with self.acc.lock:
            for n, i in enumerate(order):
                self.acc.conn.execute("UPDATE listing_photos SET idx = ? WHERE id = ?", (n, i))
            self.acc.conn.commit()
        return self.listing(lid)  # type: ignore[return-value]

    def _unlink(self, pid: str) -> None:
        if self.photos_dir is not None:
            for name in (f"{pid}.jpg", f"{pid}_t.jpg"):
                (self.photos_dir / name).unlink(missing_ok=True)

    def counts(self) -> dict[str, int]:
        with self.acc.lock:
            rows = self.acc.conn.execute("SELECT user_id, body FROM listings").fetchall()
        n: dict[str, int] = {}
        for r in rows:
            if ListingIn.model_validate_json(r["body"]).status != "withdrawn":
                n[r["user_id"]] = n.get(r["user_id"], 0) + 1
        return n

    def people(self) -> list[Person]:
        with self.acc.lock:
            ids = [r["id"] for r in self.acc.conn.execute("SELECT id FROM users").fetchall()]
        n = self.counts()
        users = [
            u
            for u in (self.acc.get(i) for i in ids)
            if u
            and u.public.listed
            and listing_problem(u.role, u.builder, u.agent, u.designer, u.supplier) is None
        ]
        return [person(u, n.get(u.id, 0)) for u in users]

    def listing(self, lid: str) -> Listing | None:
        rows = self._rows("WHERE id = ?", (lid,))
        return rows[0] if rows else None

    def create(self, user: User, body: ListingIn) -> Listing:
        lid = secrets.token_hex(6)
        now = _now()
        with self.acc.lock:
            self.acc.conn.execute(
                "INSERT INTO listings VALUES (?,?,?,?,?)",
                (lid, user.id, body.model_dump_json(), now, now),
            )
            self.acc.conn.commit()
        return self.listing(lid)  # type: ignore[return-value]

    def update(self, user: User, lid: str, body: ListingIn) -> Listing:
        self._own(user, lid)
        with self.acc.lock:
            self.acc.conn.execute(
                "UPDATE listings SET body = ?, updated_at = ? WHERE id = ?",
                (body.model_dump_json(), _now(), lid),
            )
            self.acc.conn.commit()
        return self.listing(lid)  # type: ignore[return-value]

    def forget_user(self, uid: str) -> None:
        """Remove the photo files of a deleted account's listings (their rows go with it)."""
        with self.acc.lock:
            rows = self.acc.conn.execute(
                "SELECT listing_photos.id FROM listing_photos JOIN listings "
                "ON listing_photos.listing_id = listings.id WHERE listings.user_id = ?",
                (uid,),
            ).fetchall()
        for r in rows:
            self._unlink(r["id"])

    def delete(self, user: User, lid: str) -> None:
        self._own(user, lid)
        for pid in self._photos(lid):
            self._unlink(pid)
        with self.acc.lock:
            self.acc.conn.execute("DELETE FROM listings WHERE id = ?", (lid,))
            self.acc.conn.commit()

    def _own(self, user: User, lid: str) -> None:
        with self.acc.lock:
            row = self.acc.conn.execute(
                "SELECT user_id FROM listings WHERE id = ?", (lid,)
            ).fetchone()
        if row is None:
            raise HTTPException(404, "No such listing")
        if row["user_id"] != user.id:
            raise HTTPException(403, "Only the person who posted a listing can change it")


def router() -> APIRouter:
    from app.examples import EXAMPLE_LISTINGS, EXAMPLE_PEOPLE  # they're built from this module

    r = APIRouter()
    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    def market(request: Request) -> Market:
        return request.app.state.market

    def me(request: Request, token: str | None) -> User:
        user = request.app.state.accounts.by_token(token)
        if user is None:
            raise HTTPException(401, "Sign in to post or change a listing")
        return user

    @r.get("/directory")
    def directory(
        request: Request,
        type: Role | None = None,
        state: Annotated[str | None, Query(pattern=STATE)] = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
        examples: bool = True,
    ) -> list[Person]:
        """People who chose to be listed: builders, agents, designers, suppliers and regular
        buyers and sellers, filtered by type, state and words (name, area, about, trades,
        services or goods, brokerage or firm)."""
        people = market(request).people() + (list(EXAMPLE_PEOPLE) if examples else [])

        def text(p: Person) -> str:
            return " ".join(
                [p.name, p.area or "", p.about or "", " ".join(p.trades), p.brokerage or "",
                 p.firm or "", p.discipline or ""]
            )  # fmt: skip

        return [
            p for p in people
            if (type is None or p.type == type)
            and (state is None or p.state == state)
            and _matches(text(p), q)
        ]  # fmt: skip

    @r.get("/directory/{pid}")
    def one_person(request: Request, pid: str) -> Person:
        for p in EXAMPLE_PEOPLE:
            if p.id == pid:
                return p
        for p in market(request).people():
            if p.id == pid:
                return p
        raise HTTPException(404, "No one listed with that id")

    @r.get("/listings")
    def listings(
        request: Request,
        kind: Kind | None = None,
        state: Annotated[str | None, Query(pattern=STATE)] = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
        min_price: Annotated[int | None, Query(ge=0)] = None,
        max_price: Annotated[int | None, Query(ge=0)] = None,
        lister: Annotated[str | None, Query(max_length=64)] = None,
        include_closed: bool = False,
        examples: bool = True,
        scan: bool = False,
    ) -> list[Listing]:
        """Places for sale: land, homes, and land with Havenland plans. Active ones unless
        include_closed; filtered by kind, state, price and words, and (scan) to those with a
        3D scan to walk through."""
        rows = scanned(request, market(request)._rows())
        rows += list(EXAMPLE_LISTINGS) if examples else []

        f = SearchIn(kind=kind, state=state, q=q, min_price=min_price, max_price=max_price)
        return [
            x for x in rows
            if matches(x, f, include_closed) and (lister is None or x.lister.id == lister)
            and (not scan or x.scan)
        ]  # fmt: skip

    def scanned(request: Request, xs: list[Listing]) -> list[Listing]:
        """Marks the listings whose saved site has a 3D scan attached."""
        store = getattr(request.app.state, "store", None)
        if store is None:
            return xs
        out = []
        for x in xs:
            site = store.get_site(x.site_id) if x.site_id and not x.example else None
            out.append(x.model_copy(update={"scan": True}) if site and site.splat_url else x)
        return out

    @r.get("/listings/{lid}")
    def one_listing(request: Request, lid: str) -> Listing:
        for x in EXAMPLE_LISTINGS:
            if x.id == lid:
                return x
        x = market(request).listing(lid)
        if x is None:
            raise HTTPException(404, "No such listing")
        return scanned(request, [x])[0]

    @r.post("/listings", status_code=201)
    def post_listing(
        body: ListingIn, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Listing:
        """Post a place for sale (signed in). Saved searches it matches are told."""
        x = market(request).create(me(request, token), body)
        tasks.add_task(_tell_watchers, request, x)
        return x

    def _tell_watchers(request: Request, x: Listing) -> None:
        for uid, sid in market(request).watchers(x):
            request.app.state.notifier.alert(
                uid, f"search:{sid}", f"New listing: {x.title}",
                f"A new listing matches a search you saved: {x.title}"
                + (f", {x.place}" if x.place else "") + ".",
                f"/listings/{x.id}",
            )  # fmt: skip

    @r.get("/me/saved-listings")
    def saved_listings(request: Request, token: Session = None) -> list[Listing]:
        """The listings I saved (examples included), newest saved first."""
        user = me(request, token)
        ids = market(request).saved_ids(user)
        found = {x.id: x for x in scanned(request, market(request)._rows())}
        found.update({x.id: x for x in EXAMPLE_LISTINGS})
        return [found[i] for i in ids if i in found]

    @r.get("/me/saved-listing-ids")
    def saved_listing_ids(request: Request, token: Session = None) -> list[str]:
        user = request.app.state.accounts.by_token(token)
        return market(request).saved_ids(user) if user else []

    @r.put("/listings/{lid}/save")
    def save_listing(lid: str, request: Request, token: Session = None) -> list[str]:
        return market(request).save(me(request, token), lid, True)

    @r.delete("/listings/{lid}/save")
    def unsave_listing(lid: str, request: Request, token: Session = None) -> list[str]:
        return market(request).save(me(request, token), lid, False)

    @r.get("/me/searches")
    def searches(request: Request, token: Session = None) -> list[SavedSearch]:
        """My saved searches, each with how many new listings match since I last looked."""
        return market(request).searches(me(request, token), market(request)._rows())

    @r.post("/me/searches", status_code=201)
    def add_search(body: SearchIn, request: Request, token: Session = None) -> list[SavedSearch]:
        user = me(request, token)
        market(request).add_search(user, body)
        return market(request).searches(user, market(request)._rows())

    @r.post("/me/searches/{sid}/seen", status_code=204)
    def search_seen(sid: str, request: Request, token: Session = None) -> None:
        market(request).search_seen(me(request, token), sid)

    @r.delete("/me/searches/{sid}", status_code=204)
    def drop_search(sid: str, request: Request, token: Session = None) -> None:
        market(request).search_seen(me(request, token), sid, gone=True)

    @r.put("/listings/{lid}")
    def put_listing(lid: str, body: ListingIn, request: Request, token: Session = None) -> Listing:
        return market(request).update(me(request, token), lid, body)

    @r.delete("/listings/{lid}", status_code=204)
    def delete_listing(lid: str, request: Request, token: Session = None) -> None:
        market(request).delete(me(request, token), lid)

    @r.post("/listings/{lid}/photos", status_code=201)
    async def add_photo(lid: str, request: Request, token: Session = None) -> Listing:
        """Add a photo (JPEG, PNG or WebP, up to 20 MB) to my listing; it's
        re-encoded without its EXIF (no GPS position, camera or time)."""
        user = me(request, token)
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        if kind not in ("image/jpeg", "image/png", "image/webp"):
            raise HTTPException(415, "Send a JPEG, PNG or WebP photo")
        market(request)._own(user, lid)
        data = await read_upload(request, MAX_PHOTO_BYTES)
        return market(request).add_photo(user, lid, data)

    @r.delete("/listings/{lid}/photos/{pid}")
    def remove_photo(lid: str, pid: str, request: Request, token: Session = None) -> Listing:
        return market(request).remove_photo(me(request, token), lid, pid)

    @r.post("/listings/{lid}/photos/{pid}/cover")
    def cover_photo(lid: str, pid: str, request: Request, token: Session = None) -> Listing:
        return market(request).cover(me(request, token), lid, pid)

    @r.get("/listing-photos/{name}")
    def photo(name: str, request: Request) -> FileResponse:
        if not re.fullmatch(r"[0-9a-f]{16}(_t)?\.jpg", name):
            raise HTTPException(404, "No such photo")
        path = market(request).photos_dir / name
        if not path.exists():
            raise HTTPException(404, "No such photo")
        return FileResponse(path, media_type="image/jpeg",
                            headers={"Cache-Control": "public, max-age=86400"})  # fmt: skip

    return r
