"""The build board: once an owner accepts a bid (app/projects.py), the owner and that builder
share a board for the build: its stages, and dated updates with photos. When the house is
built, the owner can make the board public, and a listing of the same site (app/market.py)
then carries it as the place's build record.

- Who sees it: the owner and the builder whose bid was accepted (the crew). Anyone, once the
  owner makes it public; then only names, dates, the stages, and the updates the owner put on
  the record (none by default: updates are the crew's working notes, and may talk money).
- Who changes it: either of the crew adds stages, sets a stage under way or done (with the
  date), and posts updates; only the owner removes a stage, makes the board public or marks
  the build finished, and only the owner puts an update on the public record. Only an update's
  author removes it.
- Photos: up to 6 per update, re-encoded without EXIF like listing photos (no GPS, camera or
  time), stored in data/build_photos and served only to the crew, or to anyone for an update
  on a public board's record.
- Warning signs: an update asking for money in a new way (new bank details, a wire, a gift
  card: app/scam.py) is flagged for the reader. Changed payment instructions are the commonest
  building fraud.
- Change orders: either of the crew proposes a change to the work, with what it adds to (or
  takes off) the price and the days, as they enter them; the other accepts or declines it, and
  the author can withdraw it until then. A decided change order is kept as it was decided. The
  board sums the accepted bid and the accepted changes. Change orders are the crew's: never on
  the public record.
- No money: Havenland holds nothing and records no payments; the contract is the crew's own.

Kept in data/accounts.sqlite beside the projects; no outside service.
"""

import json
import re
import secrets
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.accounts import COOKIE, User
from app.market import MAX_PHOTO_BYTES, clean_photo, read_upload
from app.projects import Party, Projects
from app.scam import flags as scam_flags

StageStatus = Literal["not_started", "under_way", "done"]
MAX_UPDATE_PHOTOS = 6
MAX_STAGES = 40
MAX_CHANGES = 100
ChangeStatus = Literal["proposed", "accepted", "declined", "withdrawn"]
# The usual order of a rural house build; the crew renames, adds and removes to suit theirs.
DEFAULT_STAGES = [
    "Permits",
    "Site prep and driveway",
    "Well and septic",
    "Foundation",
    "Framing and roof",
    "Plumbing, electrical and heating rough-in",
    "Rough-in inspections",
    "Insulation and drywall",
    "Finishes and fixtures",
    "Final inspection and occupancy",
]


class Stage(BaseModel):
    id: str
    title: str
    status: StageStatus
    done_on: str | None = None  # the day the crew marked it done
    updated_at: str


class StageIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    status: StageStatus | None = None
    done_on: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class UpdateIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    stage_id: str | None = Field(default=None, max_length=32)


class Update(BaseModel):
    id: str
    author: Party
    body: str
    stage_id: str | None = None
    photos: list[str] = []  # photo ids: /projects/<pid>/board/photos/<id>.jpg (and _t.jpg)
    created_at: str
    scam_flags: list[dict] = []  # for the reader only
    mine: bool = False
    on_record: bool = False  # shown on the public record (the owner's choice)


class UpdateFlags(BaseModel):
    on_record: bool


class ChangeIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    detail: str = Field(default="", max_length=3000)
    # What the change adds to the price (negative: takes off), and to the days, as entered.
    cost_usd: int = Field(ge=-100_000_000, le=100_000_000)
    days: int = Field(default=0, ge=-3650, le=3650)


class ChangeDecision(BaseModel):
    status: Literal["accepted", "declined", "withdrawn"]


class ChangeOrder(ChangeIn):
    id: str
    author: Party
    status: ChangeStatus
    created_at: str
    decided_at: str | None = None
    decided_by: Party | None = None
    mine: bool = False
    scam_flags: list[dict] = []  # for the reader only


class Contract(BaseModel):
    """The accepted bid and the accepted change orders, summed: all as the crew entered them."""

    bid_usd: int
    bid_weeks: int | None = None
    changes_usd: int = 0  # accepted change orders
    changes_days: int = 0
    total_usd: int
    proposed: int = 0  # change orders waiting for an answer


class BoardSettings(BaseModel):
    public: bool | None = None
    finished: bool | None = None


class Board(BaseModel):
    project_id: str
    title: str
    owner: Party
    builder: Party | None  # None once the builder's account is deleted
    site_id: str | None = None
    place: str | None = None
    stages: list[Stage]
    updates: list[Update]  # newest first
    public: bool = False
    finished_on: str | None = None
    role: Literal["owner", "builder", "viewer"] = "viewer"
    # The crew's only (empty and None for a visitor): change orders, newest first, and the sums.
    changes: list[ChangeOrder] = []
    contract: Contract | None = None


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Builds:
    def __init__(self, projects: Projects, photos_dir: Path | None = None):
        self.p = projects
        self.acc = projects.acc
        self.photos_dir = photos_dir
        with self.acc.lock:
            self.acc.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS boards (
                  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
                  public INTEGER NOT NULL DEFAULT 0, finished_on TEXT
                );
                CREATE TABLE IF NOT EXISTS stages (
                  id TEXT PRIMARY KEY,
                  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                  idx INTEGER NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
                  done_on TEXT, updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS build_updates (
                  id TEXT PRIMARY KEY,
                  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                  author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, stage_id TEXT, photos TEXT NOT NULL DEFAULT '[]',
                  created_at TEXT NOT NULL, on_record INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS change_orders (
                  id TEXT PRIMARY KEY,
                  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                  author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
                  decided_at TEXT, decided_by TEXT
                );
                """
            )
            cols = {r["name"] for r in self.acc.conn.execute("PRAGMA table_info(build_updates)")}
            if "on_record" not in cols:  # boards made before the record choice
                self.acc.conn.execute(
                    "ALTER TABLE build_updates ADD COLUMN on_record INTEGER NOT NULL DEFAULT 0"
                )
            self.acc.conn.commit()

    # -- who's who ---------------------------------------------------------------------------

    def _crew(self, pid: str) -> tuple[dict, str | None]:
        """The project's row and its accepted builder's id; 404 before a bid is accepted. The
        builder is None when their account was deleted: the owner keeps the board."""
        rows = self.p._q("SELECT * FROM projects WHERE id = ?", (pid,))
        if not rows:
            raise HTTPException(404, "No such project")
        won = self.p._q(
            "SELECT builder FROM bids WHERE project_id = ? AND status = 'accepted' "
            "AND kind = 'build'",
            (pid,),
        )
        if rows[0]["status"] != "awarded":
            raise HTTPException(404, "The build board opens when the owner accepts a bid")
        return rows[0], won[0]["builder"] if won else None

    def _role(self, pid: str, viewer: User | None) -> tuple[dict, str | None, str]:
        row, builder = self._crew(pid)
        if viewer is not None and viewer.id == row["owner"]:
            return row, builder, "owner"
        if viewer is not None and viewer.id == builder:
            return row, builder, "builder"
        return row, builder, "viewer"

    def _settings(self, pid: str) -> tuple[bool, str | None]:
        rows = self.p._q("SELECT public, finished_on FROM boards WHERE project_id = ?", (pid,))
        return (bool(rows[0]["public"]), rows[0]["finished_on"]) if rows else (False, None)

    def can_see(self, pid: str, viewer: User | None) -> bool:
        _, _, role = self._role(pid, viewer)
        return role != "viewer" or self._settings(pid)[0]

    def _need(self, pid: str, viewer: User | None, owner_only: bool = False) -> str:
        if viewer is None:
            raise HTTPException(401, "Sign in to change the build board")
        _, _, role = self._role(pid, viewer)
        if role == "viewer" or (owner_only and role != "owner"):
            raise HTTPException(
                403, "Only the owner can do that" if owner_only else "Only the crew can do that"
            )
        return role

    # -- the board ---------------------------------------------------------------------------

    def _seed(self, pid: str) -> None:
        """The usual stages, the first time the board is opened."""
        with self.acc.lock:
            if self.acc.conn.execute(
                "SELECT 1 FROM boards WHERE project_id = ?", (pid,)
            ).fetchone():
                return
            self.acc.conn.execute("INSERT INTO boards (project_id) VALUES (?)", (pid,))
            now = _now()
            for i, title in enumerate(DEFAULT_STAGES):
                self.acc.conn.execute(
                    "INSERT INTO stages VALUES (?,?,?,?,?,?,?)",
                    (secrets.token_hex(6), pid, i, title, "not_started", None, now),
                )
            self.acc.conn.commit()

    def board(self, pid: str, viewer: User | None) -> Board:
        row, builder, role = self._role(pid, viewer)
        if role != "viewer":
            self._seed(pid)
        public, finished = self._settings(pid)
        if role == "viewer" and not public:
            raise HTTPException(404, "This build board is private to the owner and builder")
        owner = self.p._party(row["owner"])
        crew = self.p._party(builder) if builder else None  # None: their account was deleted
        if owner is None:
            raise HTTPException(404, "No such project")
        body = json.loads(row["body"])
        stages = [
            Stage(
                id=s["id"],
                title=s["title"],
                status=s["status"],
                done_on=s["done_on"],
                updated_at=s["updated_at"],
            )  # fmt: skip
            for s in self.p._q("SELECT * FROM stages WHERE project_id = ? ORDER BY idx", (pid,))
        ]
        updates = []
        for u in self.p._q(
            "SELECT * FROM build_updates WHERE project_id = ? ORDER BY created_at DESC, rowid DESC",
            (pid,),
        ):
            author = self.p._party(u["author"])
            if author is None or (role == "viewer" and not u["on_record"]):
                continue
            mine = viewer is not None and viewer.id == u["author"]
            updates.append(
                Update(
                    id=u["id"], author=author, body=u["body"], stage_id=u["stage_id"],
                    photos=json.loads(u["photos"]), created_at=u["created_at"], mine=mine,
                    scam_flags=[] if mine or role == "viewer" else scam_flags(u["body"]),
                    on_record=bool(u["on_record"]),
                )
            )  # fmt: skip
        changes, contract = ([], None) if role == "viewer" else self._changes(pid, viewer)
        return Board(
            project_id=pid, title=body["title"], owner=owner, builder=crew,
            site_id=body.get("site_id"), place=body.get("place"), stages=stages,
            updates=updates, public=public, finished_on=finished, role=role,
            changes=changes, contract=contract,
        )  # fmt: skip

    # -- change orders -----------------------------------------------------------------------

    def _changes(self, pid: str, viewer: User | None) -> tuple[list[ChangeOrder], Contract | None]:
        out = []
        for c in self.p._q(
            "SELECT * FROM change_orders WHERE project_id = ? ORDER BY created_at DESC, rowid DESC",
            (pid,),
        ):
            author = self.p._party(c["author"])
            if author is None:
                continue
            body = ChangeIn.model_validate_json(c["body"])
            mine = viewer is not None and viewer.id == c["author"]
            out.append(ChangeOrder(
                **body.model_dump(), id=c["id"], author=author, status=c["status"],
                created_at=c["created_at"], decided_at=c["decided_at"],
                decided_by=self.p._party(c["decided_by"]) if c["decided_by"] else None,
                mine=mine, scam_flags=[] if mine else scam_flags(f"{body.title} {body.detail}"),
            ))  # fmt: skip
        bid = self.p._q(
            "SELECT body FROM bids WHERE project_id = ? AND status = 'accepted' AND kind = 'build'",
            (pid,),
        )
        if not bid:
            return out, None
        b = json.loads(bid[0]["body"])
        done = [c for c in out if c.status == "accepted"]
        added = sum(c.cost_usd for c in done)
        contract = Contract(
            bid_usd=b["amount_usd"], bid_weeks=b.get("weeks"), changes_usd=added,
            changes_days=sum(c.days for c in done), total_usd=b["amount_usd"] + added,
            proposed=sum(1 for c in out if c.status == "proposed"),
        )  # fmt: skip
        return out, contract

    def propose(self, viewer: User | None, pid: str, body: ChangeIn) -> Board:
        self._need(pid, viewer)
        assert viewer is not None
        n = self.p._q("SELECT COUNT(*) AS n FROM change_orders WHERE project_id = ?", (pid,))
        if n[0]["n"] >= MAX_CHANGES:
            raise HTTPException(409, f"A board holds up to {MAX_CHANGES} change orders")
        clean = body.model_copy(update={"title": body.title.strip(), "detail": body.detail.strip()})
        self.p._x("INSERT INTO change_orders VALUES (?,?,?,?,?,?,?,?)",
                  (secrets.token_hex(6), pid, viewer.id, clean.model_dump_json(), "proposed",
                   _now(), None, None))  # fmt: skip
        return self.board(pid, viewer)

    def decide(self, viewer: User | None, pid: str, cid: str, status: str) -> Board:
        """The other party accepts or declines a proposed change; its author withdraws it."""
        self._need(pid, viewer)
        assert viewer is not None
        rows = self.p._q("SELECT * FROM change_orders WHERE id = ? AND project_id = ?", (cid, pid))
        if not rows:
            raise HTTPException(404, "No such change order on this board")
        c = rows[0]
        if c["status"] != "proposed":
            raise HTTPException(409, f"This change order was already {c['status']}")
        mine = c["author"] == viewer.id
        if status == "withdrawn" and not mine:
            raise HTTPException(403, "Only the person who proposed it can withdraw it")
        if status != "withdrawn" and mine:
            raise HTTPException(403, "The other party answers a change order")
        with self.acc.lock:
            done = self.acc.conn.execute(
                "UPDATE change_orders SET status = ?, decided_at = ?, decided_by = ? "
                "WHERE id = ? AND status = 'proposed'", (status, _now(), viewer.id, cid),
            ).rowcount  # fmt: skip
            self.acc.conn.commit()
        if not done:
            raise HTTPException(409, "This change order was answered a moment ago")
        return self.board(pid, viewer)

    def add_stage(self, viewer: User | None, pid: str, title: str) -> Board:
        self._need(pid, viewer)
        self._seed(pid)
        n = self.p._q("SELECT COUNT(*) AS n, MAX(idx) AS top FROM stages WHERE project_id = ?",
                      (pid,))[0]  # fmt: skip
        if n["n"] >= MAX_STAGES:
            raise HTTPException(409, f"A board holds up to {MAX_STAGES} stages")
        self.p._x("INSERT INTO stages VALUES (?,?,?,?,?,?,?)",
                  (secrets.token_hex(6), pid, (n["top"] or 0) + 1, title.strip(), "not_started",
                   None, _now()))  # fmt: skip
        return self.board(pid, viewer)

    def set_stage(self, viewer: User | None, pid: str, sid: str, body: StageIn) -> Board:
        self._need(pid, viewer)
        rows = self.p._q("SELECT * FROM stages WHERE id = ? AND project_id = ?", (sid, pid))
        if not rows:
            raise HTTPException(404, "No such stage on this board")
        s = rows[0]
        title = body.title.strip() if body.title else s["title"]
        status = body.status or s["status"]
        done_on = s["done_on"]
        if status == "done":
            done_on = body.done_on or done_on or date.today().isoformat()
            # Up to a day ahead of the server's date: the person's today, in their time zone.
            if done_on > (date.today() + timedelta(days=1)).isoformat():
                raise HTTPException(422, "A stage can't be done on a day still to come")
        else:
            done_on = None
        self.p._x("UPDATE stages SET title = ?, status = ?, done_on = ?, updated_at = ? "
                  "WHERE id = ?", (title, status, done_on, _now(), sid))  # fmt: skip
        return self.board(pid, viewer)

    def drop_stage(self, viewer: User | None, pid: str, sid: str) -> Board:
        self._need(pid, viewer, owner_only=True)
        self.p._x("DELETE FROM stages WHERE id = ? AND project_id = ?", (sid, pid))
        self.p._x("UPDATE build_updates SET stage_id = NULL WHERE stage_id = ?", (sid,))
        return self.board(pid, viewer)

    def post(self, viewer: User | None, pid: str, body: UpdateIn) -> tuple[Board, str]:
        self._need(pid, viewer)
        assert viewer is not None
        if body.stage_id and not self.p._q(
            "SELECT 1 FROM stages WHERE id = ? AND project_id = ?", (body.stage_id, pid)
        ):
            raise HTTPException(404, "No such stage on this board")
        uid = secrets.token_hex(6)
        row = (uid, pid, viewer.id, body.body.strip(), body.stage_id, "[]", _now())
        self.p._x("INSERT INTO build_updates VALUES (?,?,?,?,?,?,?,0)", row)
        return self.board(pid, viewer), uid

    def _own_update(self, viewer: User | None, pid: str, uid: str) -> dict:
        self._need(pid, viewer)
        rows = self.p._q("SELECT * FROM build_updates WHERE id = ? AND project_id = ?", (uid, pid))
        if not rows:
            raise HTTPException(404, "No such update on this board")
        if viewer is None or rows[0]["author"] != viewer.id:
            raise HTTPException(403, "Only the update's author can change it")
        return rows[0]

    def record_update(self, viewer: User | None, pid: str, uid: str, on: bool) -> Board:
        """The owner puts an update on the public record, or takes it off."""
        self._need(pid, viewer, owner_only=True)
        if not self.p._q("SELECT 1 FROM build_updates WHERE id = ? AND project_id = ?", (uid, pid)):
            raise HTTPException(404, "No such update on this board")
        self.p._x("UPDATE build_updates SET on_record = ? WHERE id = ?", (int(on), uid))
        return self.board(pid, viewer)

    def drop_update(self, viewer: User | None, pid: str, uid: str) -> Board:
        row = self._own_update(viewer, pid, uid)
        for ph in json.loads(row["photos"]):
            self._unlink(ph)
        self.p._x("DELETE FROM build_updates WHERE id = ?", (uid,))
        return self.board(pid, viewer)

    def add_photo(self, viewer: User | None, pid: str, uid: str, data: bytes) -> Board:
        row = self._own_update(viewer, pid, uid)
        photos = json.loads(row["photos"])
        if len(photos) >= MAX_UPDATE_PHOTOS:
            raise HTTPException(409, f"An update holds up to {MAX_UPDATE_PHOTOS} photos")
        if self.photos_dir is None:
            raise HTTPException(503, "Photos aren't kept on this server")
        try:
            big, thumb = clean_photo(data)
        except Exception as err:  # Pillow raises several kinds for a file it can't read
            raise HTTPException(422, "That isn't a photo Havenland can read") from err
        ph = secrets.token_hex(8)
        self.photos_dir.mkdir(parents=True, exist_ok=True)
        (self.photos_dir / f"{ph}.jpg").write_bytes(big)
        (self.photos_dir / f"{ph}_t.jpg").write_bytes(thumb)
        self.p._x("UPDATE build_updates SET photos = ? WHERE id = ?",
                  (json.dumps([*photos, ph]), uid))  # fmt: skip
        return self.board(pid, viewer)

    def _unlink(self, ph: str) -> None:
        if self.photos_dir is not None:
            for name in (f"{ph}.jpg", f"{ph}_t.jpg"):
                (self.photos_dir / name).unlink(missing_ok=True)

    def photo(self, viewer: User | None, pid: str, name: str) -> Path:
        m = re.fullmatch(r"([0-9a-f]{16})(_t)?\.jpg", name)
        if not m or self.photos_dir is None or not self.can_see(pid, viewer):
            raise HTTPException(404, "No such photo")
        # The photo must belong to an update on this board, and on its record for a visitor.
        crew = self._role(pid, viewer)[2] != "viewer"
        if not any(
            m.group(1) in json.loads(r["photos"]) and (crew or r["on_record"])
            for r in self.p._q(
                "SELECT photos, on_record FROM build_updates WHERE project_id = ?", (pid,)
            )
        ):
            raise HTTPException(404, "No such photo")
        path = self.photos_dir / name
        if not path.exists():
            raise HTTPException(404, "No such photo")
        return path

    def settle(self, viewer: User | None, pid: str, body: BoardSettings) -> Board:
        self._need(pid, viewer, owner_only=True)
        self._seed(pid)
        if body.public is not None:
            self.p._x("UPDATE boards SET public = ? WHERE project_id = ?",
                      (int(body.public), pid))  # fmt: skip
        if body.finished is not None:
            self.p._x("UPDATE boards SET finished_on = ? WHERE project_id = ?",
                      (date.today().isoformat() if body.finished else None, pid))  # fmt: skip
        return self.board(pid, viewer)

    def forget(self, pid: str) -> None:
        """Remove a board's photo files (its rows go with the project)."""
        for r in self.p._q("SELECT photos FROM build_updates WHERE project_id = ?", (pid,)):
            for ph in json.loads(r["photos"]):
                self._unlink(ph)

    def forget_author(self, user_id: str) -> None:
        """Remove the photo files of a deleted account's updates (its rows go with it), and of
        the boards of projects it owned."""
        for r in self.p._q(
            "SELECT photos FROM build_updates WHERE author = ? OR project_id IN "
            "(SELECT id FROM projects WHERE owner = ?)",
            (user_id, user_id),
        ):
            for ph in json.loads(r["photos"]):
                self._unlink(ph)

    def records(self, site_id: str, owner_id: str) -> list[Board]:
        """Public boards of the owner's awarded projects on this site: a listing's build record."""
        out = []
        for r in self.p._q(
            "SELECT projects.id FROM projects JOIN boards ON boards.project_id = projects.id "
            "WHERE projects.owner = ? AND projects.status = 'awarded' AND boards.public = 1",
            (owner_id,),
        ):
            try:
                b = self.board(r["id"], None)
            except HTTPException:
                continue
            if b.site_id == site_id:
                out.append(b)
        return out


def router() -> APIRouter:
    r = APIRouter()
    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    def svc(request: Request) -> Builds:
        return request.app.state.builds

    def viewer(request: Request, token: str | None) -> User | None:
        return request.app.state.accounts.by_token(token)

    @r.get("/projects/{pid}/board")
    def board(pid: str, request: Request, token: Session = None) -> Board:
        """The build board: the owner and the accepted builder, or anyone once it's public."""
        return svc(request).board(pid, viewer(request, token))

    @r.put("/projects/{pid}/board")
    def settle(pid: str, body: BoardSettings, request: Request, token: Session = None) -> Board:
        """The owner makes the board public (the listing's build record) or marks it finished."""
        return svc(request).settle(viewer(request, token), pid, body)

    @r.post("/projects/{pid}/board/stages", status_code=201)
    def add_stage(pid: str, body: StageIn, request: Request, token: Session = None) -> Board:
        if not body.title:
            raise HTTPException(422, "Give the stage a name")
        return svc(request).add_stage(viewer(request, token), pid, body.title)

    @r.put("/projects/{pid}/board/stages/{sid}")
    def set_stage(
        pid: str, sid: str, body: StageIn, request: Request, token: Session = None
    ) -> Board:
        return svc(request).set_stage(viewer(request, token), pid, sid, body)

    @r.delete("/projects/{pid}/board/stages/{sid}")
    def drop_stage(pid: str, sid: str, request: Request, token: Session = None) -> Board:
        return svc(request).drop_stage(viewer(request, token), pid, sid)

    @r.post("/projects/{pid}/board/updates", status_code=201)
    def post(
        pid: str, body: UpdateIn, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Board:
        """Post an update (either of the crew); the other is told by email if they want it."""
        user = viewer(request, token)
        b, _ = svc(request).post(user, pid, body)
        other = b.builder if b.role == "owner" else b.owner
        tasks.add_task(
            request.app.state.notifier.alert, other.id, f"board:{pid}",
            f"An update on {b.title}", f"{user.name if user else ''} posted an update on "
            f"the build board for {b.title}.", f"/projects/{pid}",
        )  # fmt: skip
        return b

    def tell_other(request: Request, tasks: BackgroundTasks, b: Board, pid: str, what: str):
        user = viewer(request, request.cookies.get(COOKIE))
        other = b.builder if b.role == "owner" else b.owner
        tasks.add_task(
            request.app.state.notifier.alert, other.id, f"board:{pid}",
            f"A change order on {b.title}", f"{user.name if user else ''} {what} on the build "
            f"board for {b.title}.", f"/projects/{pid}",
        )  # fmt: skip

    @r.post("/projects/{pid}/board/changes", status_code=201)
    def propose(
        pid: str, body: ChangeIn, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Board:
        """Propose a change order (either of the crew); the other answers it."""
        b = svc(request).propose(viewer(request, token), pid, body)
        tell_other(request, tasks, b, pid, f'proposed a change order, "{body.title.strip()}",')
        return b

    @r.put("/projects/{pid}/board/changes/{cid}")
    def decide(
        pid: str,
        cid: str,
        body: ChangeDecision,
        request: Request,
        tasks: BackgroundTasks,
        token: Session = None,
    ) -> Board:
        """Accept or decline the other's change order, or withdraw my own."""
        b = svc(request).decide(viewer(request, token), pid, cid, body.status)
        if body.status != "withdrawn":
            tell_other(request, tasks, b, pid, f"{body.status} a change order")
        return b

    @r.put("/projects/{pid}/board/updates/{uid}")
    def record_update(
        pid: str, uid: str, body: UpdateFlags, request: Request, token: Session = None
    ) -> Board:
        """The owner puts an update (and its photos) on the public record, or takes it off."""
        return svc(request).record_update(viewer(request, token), pid, uid, body.on_record)

    @r.delete("/projects/{pid}/board/updates/{uid}")
    def drop_update(pid: str, uid: str, request: Request, token: Session = None) -> Board:
        return svc(request).drop_update(viewer(request, token), pid, uid)

    @r.post("/projects/{pid}/board/updates/{uid}/photos", status_code=201)
    async def add_photo(pid: str, uid: str, request: Request, token: Session = None) -> Board:
        """Add a photo (JPEG, PNG or WebP, up to 20 MB) to my update; it's re-encoded
        without its EXIF (no GPS position, camera or time)."""
        who = viewer(request, token)
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        if kind not in ("image/jpeg", "image/png", "image/webp"):
            raise HTTPException(415, "Send a JPEG, PNG or WebP photo")
        svc(request)._need(pid, who)  # the crew only, before the body is read
        data = await read_upload(request, MAX_PHOTO_BYTES)
        return svc(request).add_photo(who, pid, uid, data)

    @r.get("/projects/{pid}/board/photos/{name}")
    def photo(pid: str, name: str, request: Request, token: Session = None) -> FileResponse:
        path = svc(request).photo(viewer(request, token), pid, name)
        # Private boards' photos aren't kept by shared caches.
        return FileResponse(path, media_type="image/jpeg",
                            headers={"Cache-Control": "private, max-age=3600"})  # fmt: skip

    @r.get("/listings/{lid}/record")
    def record(lid: str, request: Request) -> list[Board]:
        """A listing's build record: the lister's public build boards for the same site."""
        listing = request.app.state.market.listing(lid)
        if listing is None:
            raise HTTPException(404, "No such listing")
        if not listing.site_id:
            return []
        return svc(request).records(listing.site_id, listing.lister.id)

    return r
