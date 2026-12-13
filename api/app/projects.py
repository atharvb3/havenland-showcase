"""Projects and bids: an owner posts a project (a saved site's plan: its land report and drawing
set), builders bid on it, the owner picks one. A project can also ask designers to bid on the
design and suppliers to quote the materials.

- Who posts: anyone signed in. A project links to its site's land report and permit-prep
  drawings, so a builder prices the job from the plan itself.
- Who bids: builders who can be listed in the directory (a licence and its state, or their state
  doesn't license the trade; app/accounts.py listing_problem). Their licence check is shown with
  the bid. One bid per builder per project, changed while it's pending, or withdrawn.
- Three kinds of bid, by the bidder's profile type: build (builders), design (designers: an
  architect or engineer needs a licence, as in the directory) and supply (a supplier's quote for
  materials). The owner says which kinds the project wants ("wants"; build alone by default).
  - Build: accepting one awards the project and declines the other pending build bids.
  - Design: accepting one declines the other pending design bids; taken until then, even after
    the build is awarded.
  - Supply: the owner can accept any number of quotes (lumber from one yard, solar from
    another); taken until the project is closed.
- Who sees bids: the owner sees all of them; a builder sees their own; anyone else, the count.
- Accepting a bid awards the project and declines the other pending bids; the owner and the
  builder can then message each other (app/messages.py reachable_by_bid).
- No fee and no money: Havenland takes nothing and holds nothing. The contract
  and payments are between the owner and the builder, and the pages say so.
"""

import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from app.accounts import COOKIE, STATE, Accounts, Role, User, listing_problem
from app.scam import flags as scam_flags

ProjectStatus = Literal["open", "awarded", "closed"]
BidStatus = Literal["pending", "accepted", "declined", "withdrawn"]
BidKind = Literal["build", "design", "supply"]
# Who bids which kind, by profile type.
ROLE_KIND: dict[str, BidKind] = {"builder": "build", "designer": "design", "supplier": "supply"}
KIND_WORD = {"build": "build bid", "design": "design bid", "supply": "materials quote"}


class ProjectIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=5000)
    site_id: str | None = Field(default=None, max_length=64, pattern=r"^[\w-]+$")
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    place: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, pattern=STATE)
    # The owner's own budget range, if they want to give one.
    budget_low: int | None = Field(default=None, ge=0, le=100_000_000)
    budget_high: int | None = Field(default=None, ge=0, le=100_000_000)
    bids_due: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    trades: list[str] = Field(default_factory=list, max_length=20)
    # What the owner wants bids for: the build, the design, materials quotes.
    wants: list[BidKind] = Field(default_factory=lambda: ["build"], min_length=1, max_length=3)

    @field_validator("wants")
    @classmethod
    def _wants(cls, v):
        return [k for k in ("build", "design", "supply") if k in v]

    @field_validator("budget_high")
    @classmethod
    def _range(cls, v, info):
        low = info.data.get("budget_low")
        if v is not None and low is not None and v < low:
            raise ValueError("The top of the budget is under its bottom")
        return v


class Party(BaseModel):
    id: str
    name: str
    type: Role
    listed: bool = False  # in the directory, so a link to their profile opens


def _today() -> str:
    """The latest calendar day anywhere in the US (UTC-10, Hawaii) has reached: a date the
    owner or bidder gave is over once it's over where they are."""
    return (datetime.now(UTC) - timedelta(hours=10)).date().isoformat()


class BidIn(BaseModel):
    amount_usd: int = Field(ge=1, le=100_000_000)
    weeks: int | None = Field(default=None, ge=1, le=520)
    includes: str = Field(default="", max_length=3000)  # what the price covers
    note: str = Field(default="", max_length=3000)
    # How long the price holds (suppliers' quotes, mostly).
    valid_until: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class Bid(BidIn):
    id: str
    project_id: str
    kind: BidKind = "build"
    builder: Party  # whoever bid: a builder, designer or supplier
    status: BidStatus
    created_at: str
    updated_at: str
    # The builder's licence as last checked against the state's record (app/licences.py).
    licence: str | None = None
    licence_state: str | None = None
    licence_status: str | None = None
    licence_source: str | None = None
    no_state_licence: bool = False
    discipline: str | None = None  # a designer's: architect, designer or engineer
    firm: str | None = None  # a designer's firm or a supplier's business
    scam_flags: list[dict] = []  # warning signs in the note, for the owner


class Project(ProjectIn):
    id: str
    owner: Party
    status: ProjectStatus
    created_at: str
    updated_at: str
    bid_count: int = 0
    counts: dict[str, int] = {}  # live bids by kind
    taking: list[BidKind] = []  # the kinds it takes bids for now
    # For the owner: every bid; for a builder: theirs; for anyone else: none (the count only).
    bids: list[Bid] = []
    mine: bool = False
    past_due: bool = False  # the owner's "bids due" date has passed: no new bids
    owner_reachable: bool | None = None  # whether the viewer can message the owner now


def _listed(u: User) -> bool:
    return u.public.listed and not listing_problem(
        u.role, u.builder, u.agent, u.designer, u.supplier
    )


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Projects:
    def __init__(self, accounts: Accounts):
        self.acc = accounts
        with accounts.lock:
            accounts.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                  id TEXT PRIMARY KEY,
                  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
                  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS bids (
                  id TEXT PRIMARY KEY,
                  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                  builder TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
                  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                  UNIQUE (project_id, builder)
                );
                """
            )
            cols = {r["name"] for r in accounts.conn.execute("PRAGMA table_info(bids)")}
            if "kind" not in cols:
                accounts.conn.execute(
                    "ALTER TABLE bids ADD COLUMN kind TEXT NOT NULL DEFAULT 'build'"
                )
            accounts.conn.commit()

    def _q(self, sql: str, args: tuple = ()) -> list:
        with self.acc.lock:
            return self.acc.conn.execute(sql, args).fetchall()

    def _x(self, sql: str, args: tuple = ()) -> None:
        with self.acc.lock:
            self.acc.conn.execute(sql, args)
            self.acc.conn.commit()

    def _party(self, uid: str) -> Party | None:
        u = self.acc.get(uid)
        return Party(id=u.id, name=u.name, type=u.role, listed=_listed(u)) if u else None

    def _bid(self, r) -> Bid | None:
        who = self.acc.get(r["builder"])
        if who is None:
            return None
        body = BidIn.model_validate_json(r["body"])
        kind = r["kind"] or "build"
        d = who.designer if kind == "design" else None
        s = who.supplier if kind == "supply" else None
        b = d or (who.builder if kind == "build" else None)
        chk = b.licence_check if b else None
        return Bid(
            **body.model_dump(),
            id=r["id"],
            project_id=r["project_id"],
            kind=kind,
            builder=Party(id=who.id, name=who.name, type=who.role, listed=_listed(who)),
            status=r["status"],
            created_at=r["created_at"],
            updated_at=r["updated_at"],
            licence=b.licence if b else None,
            licence_state=b.licence_state if b else None,
            licence_status=chk.status if chk else None,
            licence_source=chk.source if chk else None,
            no_state_licence=bool(kind == "build" and b and b.no_state_licence and not b.licence),
            discipline=d.discipline if d else None,
            firm=(d.firm if d else s.business if s else None) or None,
            scam_flags=scam_flags(f"{body.note}\n{body.includes}"),
        )

    def _project(self, r, viewer: User | None) -> Project | None:
        owner = self._party(r["owner"])
        if owner is None:
            return None
        rows = self._q("SELECT * FROM bids WHERE project_id = ? ORDER BY created_at", (r["id"],))
        live = [x for x in rows if x["status"] != "withdrawn"]
        mine = viewer is not None and viewer.id == r["owner"]
        if mine:
            seen = rows
        elif viewer is not None:
            seen = [x for x in rows if x["builder"] == viewer.id]
        else:
            seen = []
        body = ProjectIn.model_validate_json(r["body"])
        counts = {k: sum(1 for x in live if (x["kind"] or "build") == k) for k in body.wants}
        return Project(
            **body.model_dump(),
            id=r["id"],
            owner=owner,
            status=r["status"],
            created_at=r["created_at"],
            updated_at=r["updated_at"],
            bid_count=len(live),
            counts=counts,
            taking=self._taking(r, body, rows),
            past_due=bool(body.bids_due and body.bids_due < _today()),
            bids=[b for b in (self._bid(x) for x in seen) if b],
            mine=mine,
        )

    @staticmethod
    def _taking(r, body: ProjectIn, bids: list) -> list[BidKind]:
        """The kinds of bid the project takes now (module docstring)."""
        if r["status"] == "closed":
            return []
        won = {(x["kind"] or "build") for x in bids if x["status"] == "accepted"}
        out: list[BidKind] = []
        for k in body.wants:
            if k == "build" and r["status"] != "open":
                continue
            if k == "design" and "design" in won:
                continue
            out.append(k)
        return out

    def get(self, pid: str, viewer: User | None) -> Project:
        rows = self._q("SELECT * FROM projects WHERE id = ?", (pid,))
        p = self._project(rows[0], viewer) if rows else None
        if p is None:
            raise HTTPException(404, "No such project")
        return p

    def list(
        self, viewer: User | None, status: str | None, mine: bool, bidding: bool,
        taking: str | None = None,
    ):  # fmt: skip
        rows = self._q("SELECT * FROM projects ORDER BY created_at DESC")
        out = []
        for r in rows:
            if status and r["status"] != status:
                continue
            if mine and (viewer is None or r["owner"] != viewer.id):
                continue
            if bidding and not (
                viewer
                and self._q(
                    "SELECT 1 FROM bids WHERE project_id = ? AND builder = ?",
                    (r["id"], viewer.id),
                )
            ):
                continue
            p = self._project(r, viewer)
            if p and (taking is None or taking in p.taking):
                out.append(p)
        return out

    def create(self, owner: User, body: ProjectIn) -> Project:
        pid = secrets.token_hex(6)
        now = _now()
        self._x("INSERT INTO projects VALUES (?,?,?,?,?,?)",
                (pid, owner.id, body.model_dump_json(), "open", now, now))  # fmt: skip
        return self.get(pid, owner)

    def _owned(self, owner: User, pid: str):
        rows = self._q("SELECT * FROM projects WHERE id = ?", (pid,))
        if not rows:
            raise HTTPException(404, "No such project")
        if rows[0]["owner"] != owner.id:
            raise HTTPException(403, "Only the project's owner can do that")
        return rows[0]

    def update(self, owner: User, pid: str, body: ProjectIn) -> Project:
        self._owned(owner, pid)
        now = _now()
        self._x("UPDATE projects SET body = ?, updated_at = ? WHERE id = ?",
                (body.model_dump_json(), now, pid))  # fmt: skip
        # A kind no longer wanted (the owner stopped taking quotes, say): its pending bids are
        # declined.
        gone = [k for k in ("build", "design", "supply") if k not in body.wants]
        if gone:
            self._x(f"UPDATE bids SET status = 'declined', updated_at = ? WHERE project_id = ? "
                    f"AND status = 'pending' AND kind IN ({','.join('?' * len(gone))})",
                    (now, pid, *gone))  # fmt: skip
        return self.get(pid, owner)

    def close(self, owner: User, pid: str) -> Project:
        r = self._owned(owner, pid)
        if r["status"] == "open":
            self._x("UPDATE projects SET status = 'closed', updated_at = ? WHERE id = ?",
                    (_now(), pid))  # fmt: skip
            self._x("UPDATE bids SET status = 'declined', updated_at = ? "
                    "WHERE project_id = ? AND status = 'pending'", (_now(), pid))  # fmt: skip
        return self.get(pid, owner)

    def delete(self, owner: User, pid: str) -> None:
        self._owned(owner, pid)
        self._x("DELETE FROM projects WHERE id = ?", (pid,))

    def bid(self, builder: User, pid: str, body: BidIn) -> Project:
        with self.acc.lock:  # checked and written as one step (an RLock: _q and _x nest)
            return self._bid_locked(builder, pid, body)

    def _bid_locked(self, builder: User, pid: str, body: BidIn) -> Project:
        rows = self._q("SELECT * FROM projects WHERE id = ?", (pid,))
        if not rows:
            raise HTTPException(404, "No such project")
        r = rows[0]
        if r["owner"] == builder.id:
            raise HTTPException(400, "That's your own project")
        kind = ROLE_KIND.get(builder.role)
        if kind is None:
            raise HTTPException(
                403, "Builders, designers and suppliers bid: set your profile type in Settings"
            )
        if kind not in ProjectIn.model_validate_json(r["body"]).wants:
            raise HTTPException(409, f"This project isn't asking for a {KIND_WORD[kind]}")
        old = self._q("SELECT * FROM bids WHERE project_id = ? AND builder = ?", (pid, builder.id))
        if old and old[0]["status"] in ("accepted", "declined"):
            raise HTTPException(409, "Your bid has been answered; it can't be changed")
        p = self._project(r, None)
        if p is None or kind not in p.taking:
            raise HTTPException(409, f"This project isn't taking a {KIND_WORD[kind]} now")
        if p.past_due:
            raise HTTPException(409, f"Bids on this project were due {p.bids_due}")
        u = builder
        if why := listing_problem(u.role, u.builder, u.agent, u.designer, u.supplier):
            raise HTTPException(403, why.replace("to be listed", "to bid"))
        now = _now()
        if old:  # pending or withdrawn: the kind follows the profile type it's sent as now
            self._x("UPDATE bids SET body = ?, status = 'pending', updated_at = ?, kind = ? "
                    "WHERE id = ?", (body.model_dump_json(), now, kind, old[0]["id"]))  # fmt: skip
        else:
            self._x("INSERT INTO bids (id, project_id, builder, body, status, created_at, "
                    "updated_at, kind) VALUES (?,?,?,?,?,?,?,?)",
                    (secrets.token_hex(6), pid, builder.id, body.model_dump_json(), "pending",
                     now, now, kind))  # fmt: skip
        return self.get(pid, builder)

    def withdraw(self, builder: User, pid: str) -> Project:
        with self.acc.lock:
            rows = self._q(
                "SELECT * FROM bids WHERE project_id = ? AND builder = ?", (pid, builder.id)
            )
            if not rows or rows[0]["status"] != "pending":
                raise HTTPException(404, "No pending bid of yours on this project")
            self._x("UPDATE bids SET status = 'withdrawn', updated_at = ? WHERE id = ?",
                    (_now(), rows[0]["id"]))  # fmt: skip
        return self.get(pid, builder)

    def answer(self, owner: User, pid: str, bid_id: str, accept: bool) -> Project:
        """Accept or decline a pending bid: checked and written as one step, so two answers at
        once (or an answer and a withdrawal) can't both land."""
        with self.acc.lock:
            return self._answer_locked(owner, pid, bid_id, accept)

    def _answer_locked(self, owner: User, pid: str, bid_id: str, accept: bool) -> Project:
        self._owned(owner, pid)
        rows = self._q("SELECT * FROM bids WHERE id = ? AND project_id = ?", (bid_id, pid))
        if not rows or rows[0]["status"] != "pending":
            raise HTTPException(404, "No pending bid with that id on this project")
        now = _now()
        if not accept:
            self._x("UPDATE bids SET status = 'declined', updated_at = ? WHERE id = ?",
                    (now, bid_id))  # fmt: skip
            return self.get(pid, owner)
        kind = rows[0]["kind"] or "build"
        if kind not in self.get(pid, owner).taking:
            raise HTTPException(
                409,
                "This project has already been awarded or closed"
                if kind == "build"
                else f"This project isn't taking a {KIND_WORD[kind]} now",
            )
        good = BidIn.model_validate_json(rows[0]["body"]).valid_until
        if good and good < _today():
            raise HTTPException(
                409, f"This price was good until {good}: ask them for a new one first"
            )
        self._x("UPDATE bids SET status = 'accepted', updated_at = ? WHERE id = ?", (now, bid_id))
        if kind != "supply":  # one builder, one designer; any number of suppliers
            self._x("UPDATE bids SET status = 'declined', updated_at = ? WHERE project_id = ? "
                    "AND status = 'pending' AND kind = ?", (now, pid, kind))  # fmt: skip
        if kind == "build":
            self._x("UPDATE projects SET status = 'awarded', updated_at = ? WHERE id = ?",
                    (now, pid))  # fmt: skip
        else:
            self._x("UPDATE projects SET updated_at = ? WHERE id = ?", (now, pid))
        return self.get(pid, owner)

    def related(self, a: str, b: str) -> bool:
        """Whether one has bid on the other's project (so they can message each other)."""
        return bool(
            self._q(
                "SELECT 1 FROM bids JOIN projects ON bids.project_id = projects.id "
                "WHERE bids.status != 'withdrawn' AND ((bids.builder = ? AND projects.owner = ?) "
                "OR (bids.builder = ? AND projects.owner = ?)) LIMIT 1",
                (a, b, b, a),
            )
        )


def router() -> APIRouter:
    r = APIRouter()
    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    def svc(request: Request) -> Projects:
        return request.app.state.projects

    def viewer(request: Request, token: str | None) -> User | None:
        return request.app.state.accounts.by_token(token)

    def me(request: Request, token: str | None) -> User:
        user = viewer(request, token)
        if user is None:
            raise HTTPException(401, "Sign in to post a project or bid")
        return user

    @r.get("/projects")
    def projects(
        request: Request,
        status: ProjectStatus | None = "open",
        state: Annotated[str | None, Query(pattern=STATE)] = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
        mine: bool = False,
        bidding: bool = False,
        taking: BidKind | None = None,
        token: Session = None,
    ) -> list[Project]:
        """Posted projects (open ones unless asked), my own, or the ones I've bid on. With
        taking: the projects taking that kind of bid now, whatever their status."""
        rows = svc(request).list(viewer(request, token),
                                 None if mine or bidding or taking else status,
                                 mine, bidding, taking)  # fmt: skip
        words = (q or "").lower().split()
        return [
            p for p in rows
            if (state is None or p.state == state)
            and all(w in f"{p.title} {p.description} {p.place or ''}".lower() for w in words)
        ]  # fmt: skip

    @r.get("/projects/{pid}")
    def project(pid: str, request: Request, token: Session = None) -> Project:
        who = viewer(request, token)
        p = svc(request).get(pid, who)
        msgs = getattr(request.app.state, "messages", None)
        if who is not None and msgs is not None and not p.mine:
            p.owner_reachable = msgs.can_write(who.id, p.owner.id)
        return p

    @r.post("/projects", status_code=201)
    def post_project(body: ProjectIn, request: Request, token: Session = None) -> Project:
        """Post a project for builders to bid on (signed in)."""
        return svc(request).create(me(request, token), body)

    @r.put("/projects/{pid}")
    def put_project(pid: str, body: ProjectIn, request: Request, token: Session = None) -> Project:
        return svc(request).update(me(request, token), pid, body)

    @r.post("/projects/{pid}/close")
    def close(pid: str, request: Request, token: Session = None) -> Project:
        return svc(request).close(me(request, token), pid)

    @r.delete("/projects/{pid}", status_code=204)
    def delete(pid: str, request: Request, token: Session = None) -> None:
        user = me(request, token)
        svc(request)._owned(user, pid)
        if builds := getattr(request.app.state, "builds", None):
            builds.forget(pid)  # the build board's photo files
        svc(request).delete(user, pid)

    @r.post("/projects/{pid}/bid")
    def bid(
        pid: str, body: BidIn, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Project:
        """Bid on a project, or change my pending bid (builders, designers and suppliers who can
        be listed; the kind of bid follows the profile type)."""
        user = me(request, token)
        p = svc(request).bid(user, pid, body)
        word = KIND_WORD[ROLE_KIND[user.role]]
        tasks.add_task(
            request.app.state.notifier.alert, p.owner.id, f"project:{pid}",
            f"A {word} on {p.title}", f"{user.name} sent a {word} on your project {p.title}.",
            f"/projects/{pid}",
        )  # fmt: skip
        return p

    @r.post("/projects/{pid}/bid/withdraw")
    def withdraw(pid: str, request: Request, token: Session = None) -> Project:
        return svc(request).withdraw(me(request, token), pid)

    @r.post("/projects/{pid}/bids/{bid_id}/accept")
    def accept(
        pid: str, bid_id: str, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Project:
        """Accept a bid. A build bid awards the project and declines the other pending build
        bids; a design bid declines the other design bids; supply quotes stand alone."""
        user = me(request, token)
        before = {b.id: b.status for b in svc(request).get(pid, user).bids}
        p = svc(request).answer(user, pid, bid_id, True)
        tasks.add_task(_answered, request, p, before)
        return p

    @r.post("/projects/{pid}/bids/{bid_id}/decline")
    def decline(
        pid: str, bid_id: str, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Project:
        user = me(request, token)
        before = {b.id: b.status for b in svc(request).get(pid, user).bids}
        p = svc(request).answer(user, pid, bid_id, False)
        tasks.add_task(_answered, request, p, before)
        return p

    def _answered(request: Request, p: Project, before: dict[str, str]) -> None:
        """Tell each bidder whose bid this answer changed (not the ones answered before)."""
        for b in p.bids:
            if b.status in ("accepted", "declined") and before.get(b.id) == "pending":
                word = KIND_WORD[b.kind]
                request.app.state.notifier.alert(
                    b.builder.id, f"bid:{b.id}",
                    f"Your {word} on {p.title} was {b.status}",
                    f"{p.owner.name} {b.status} your {word} on {p.title}.", f"/projects/{p.id}",
                )  # fmt: skip

    return r
