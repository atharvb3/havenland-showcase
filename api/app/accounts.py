"""Accounts: sign up, sign in and out, a profile (regular, builder or agent), and settings that
follow the person between browsers. Local and free: kept in data/accounts.sqlite next to the
app's own store, no outside service.

- Passwords: scrypt (Python's standard library; n=2^14, r=8, p=1) with a random salt per
  account, compared in constant time. Never stored or logged in the clear.
- Sessions: a random token in an HttpOnly, SameSite=Lax cookie; only its SHA-256 is kept, so a
  copy of the database can't be used to sign in. They last 30 days; signing out ends one,
  changing the password ends all.
- Sign-in attempts: after 8 failures for an email in 15 minutes, that email waits.
- A forgotten password: a reset link by email (app/notify.py; only when the server can send
  email). The link holds a random token, kept only as its SHA-256, good for an hour and once;
  using it ends every session. Asking says the same whether or not the email has an account,
  and an email gets at most 3 links an hour.
- Profiles come in five types: regular (buyers and sellers), builder (trades, area served,
  licence), agent (brokerage, licence and its state), designer (architects, building designers
  and engineers: firm, services, and a licence for the two titles states license) and supplier
  (materials, kits and equipment: the business, what it supplies, delivery). Nothing is public
  until the person turns on "Show me in the directory" (app/market.py); then only the public
  profile is shown, and the email only if they choose to show it.

Accounts are optional: everything in the app works signed out, with settings kept in the
browser. Signed in, settings are kept here.
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from app import licences
from app.licences import LicenceCheck

COOKIE = "hl_session"
SESSION_DAYS = 30
FAILS_ALLOWED = 8
FAILS_WINDOW_S = 15 * 60
RESET_S = 60 * 60
RESETS_PER_HOUR = 3
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,63}$")
Role = Literal["regular", "builder", "agent", "designer", "supplier"]
# Earlier roles, read as today's: an owner is a regular user; "both" kept a builder profile.
OLD_ROLES = {"owner": "regular", "both": "builder"}
STATE = "^[A-Z]{2}$"
URL = re.compile(r"^https?://[^\s]{3,300}$")


def _role(v):
    return OLD_ROLES.get(v, v) if isinstance(v, str) else v


class Settings(BaseModel):
    """What a person sets for themselves; all optional, with the app's defaults when unset."""

    units: Literal["us", "metric"] = "us"
    theme: Literal["auto", "light", "dark"] = "auto"
    # Where the map opens: lat, lon, zoom.
    home: tuple[float, float, float] | None = None
    default_state: str | None = Field(default=None, pattern="^[A-Z]{2}$")
    household: int | None = Field(default=None, ge=1, le=40)  # people, for water and power
    scout: dict | None = None  # the land scout's criteria, as the web app keeps them
    email_updates: bool = False
    # Example listings and people (app/examples.py), always badged, shown alongside real ones.
    show_examples: bool = True


class BuilderProfile(BaseModel):
    trades: list[str] = Field(default_factory=list, max_length=20)
    area: str | None = Field(default=None, max_length=200)
    licence: str | None = Field(default=None, max_length=100)
    licence_state: str | None = Field(default=None, pattern=STATE)
    # The builder says their state doesn't license their trade (shown as theirs, not checked).
    no_state_licence: bool = False
    about: str | None = Field(default=None, max_length=2000)
    # The last check of the licence against the state's record (app/licences.py); set by the
    # server, not the person.
    licence_check: LicenceCheck | None = None


class AgentProfile(BaseModel):
    brokerage: str | None = Field(default=None, max_length=120)
    licence: str | None = Field(default=None, max_length=60)
    licence_state: str | None = Field(default=None, pattern=STATE)
    area: str | None = Field(default=None, max_length=200)
    about: str | None = Field(default=None, max_length=2000)
    licence_check: LicenceCheck | None = None  # set by the server


# Titles every state licenses: only a licensed person may offer services as one. A "building
# designer" (residential design where the state allows it without a licence) needs none.
LICENSED_DISCIPLINES = {"architect": "Architect", "engineer": "Engineer"}


class DesignerProfile(BaseModel):
    discipline: Literal["architect", "designer", "engineer"] = "designer"
    firm: str | None = Field(default=None, max_length=120)
    services: list[Annotated[str, Field(max_length=60)]] = Field(
        default_factory=list, max_length=20
    )
    area: str | None = Field(default=None, max_length=200)
    licence: str | None = Field(default=None, max_length=60)
    licence_state: str | None = Field(default=None, pattern=STATE)
    about: str | None = Field(default=None, max_length=2000)
    licence_check: LicenceCheck | None = None  # set by the server


class SupplierProfile(BaseModel):
    business: str | None = Field(default=None, max_length=120)
    supplies: list[Annotated[str, Field(max_length=60)]] = Field(
        default_factory=list, max_length=20
    )
    area: str | None = Field(default=None, max_length=200)  # where they sell or deliver
    delivers: bool = False
    about: str | None = Field(default=None, max_length=2000)


def listing_problem(
    role: str,
    b: "BuilderProfile | None",
    a: "AgentProfile | None",
    d: "DesignerProfile | None" = None,
    s: "SupplierProfile | None" = None,
) -> str | None:
    """Why a builder, agent, designer or supplier can't be shown in the directory yet, or None.
    Licence numbers are shown with their profiles (many states require them on agents' and
    contractors' ads): an agent needs one and its state; a builder needs one, or to say their
    state has none; an architect or engineer needs one (the titles are licensed in every state).
    A supplier needs the business's name."""
    if role == "designer":
        if not d:
            return "Fill in your designer profile to be listed"
        if d.discipline in LICENSED_DISCIPLINES and not (d.licence and d.licence_state):
            return (
                f"{LICENSED_DISCIPLINES[d.discipline]}s are licensed by the state: add your "
                "licence number and its state to be listed, or list as a building designer"
            )
    if role == "supplier" and not (s and s.business):
        return "Add your business's name to be listed"
    if role == "agent" and not (a and a.licence and a.licence_state):
        return "Add your real estate licence number and the state that issued it to be listed"
    if role == "builder" and not (b and ((b.licence and b.licence_state) or b.no_state_licence)):
        return (
            "Add your contractor licence number and its state, or say your state doesn't "
            "license your trade, to be listed"
        )
    return None


class PublicProfile(BaseModel):
    """What the directory shows, when the person turns it on."""

    listed: bool = False
    # Whether signed-in people can message them (from the directory or a listing).
    messages: bool = True
    state: str | None = Field(default=None, pattern=STATE)
    area: str | None = Field(default=None, max_length=200)
    about: str | None = Field(default=None, max_length=2000)
    # Regular users: what they're here for.
    interests: list[Literal["buying", "selling", "building"]] = Field(
        default_factory=list, max_length=3
    )
    show_email: bool = False
    phone: str | None = Field(default=None, max_length=40)
    website: str | None = Field(default=None, max_length=300)

    @field_validator("website")
    @classmethod
    def _website(cls, v: str | None) -> str | None:
        v = (v or "").strip() or None
        if v and not URL.match(v):
            raise ValueError("A website starts with http:// or https://")
        return v


class User(BaseModel):
    id: str
    email: str
    name: str
    role: Role
    created_at: str
    settings: Settings
    builder: BuilderProfile | None = None
    agent: AgentProfile | None = None
    designer: DesignerProfile | None = None
    supplier: SupplierProfile | None = None
    public: PublicProfile = Field(default_factory=PublicProfile)
    # Reviews reports (HAVENLAND_ADMINS); not stored, read from the server's settings.
    admin: bool = False

    _old_role = field_validator("role", mode="before")(classmethod(lambda cls, v: _role(v)))


def _strip(v):
    return v.strip() if isinstance(v, str) else v


class SignUp(BaseModel):
    email: str
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=1, max_length=80)
    role: Role = "regular"

    _name = field_validator("name", mode="before")(classmethod(lambda cls, v: _strip(v)))

    _old_role = field_validator("role", mode="before")(classmethod(lambda cls, v: _role(v)))

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if not EMAIL.match(v):
            raise ValueError("That doesn't look like an email address")
        return v


class SignIn(BaseModel):
    email: str
    password: str = Field(max_length=200)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    _name = field_validator("name", mode="before")(classmethod(lambda cls, v: _strip(v)))
    role: Role | None = None
    builder: BuilderProfile | None = None
    agent: AgentProfile | None = None
    designer: DesignerProfile | None = None
    supplier: SupplierProfile | None = None
    public: PublicProfile | None = None

    _old_role = field_validator("role", mode="before")(classmethod(lambda cls, v: _role(v)))


class ResetAsk(BaseModel):
    email: str = Field(max_length=320)


class ResetFinish(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new: str = Field(min_length=10, max_length=200)


class PasswordChange(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=10, max_length=200)


def _hash(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _days_ago(n: int) -> str:
    return (datetime.now(UTC) - timedelta(days=n)).isoformat(timespec="seconds")


class Accounts:
    def __init__(self, path: Path, admins: tuple[str, ...] = ()):
        self.admins = {a.lower() for a in admins}
        path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
              role TEXT NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL,
              settings TEXT NOT NULL, builder TEXT, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              expires REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS resets (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              expires REAL NOT NULL
            );
            -- Failed sign-ins and reset requests per email, for the limits (kept across
            -- restarts; old rows are dropped as they age out).
            CREATE TABLE IF NOT EXISTS throttle (
              kind TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS throttle_key ON throttle (kind, key);
            PRAGMA foreign_keys = ON;
            """
        )
        # Columns added after the first accounts were made, and the roles' new names.
        cols = {r["name"] for r in self.conn.execute("PRAGMA table_info(users)")}
        for col in ("agent", "public", "designer", "supplier"):
            if col not in cols:
                self.conn.execute(f"ALTER TABLE users ADD COLUMN {col} TEXT")
        for old, new in OLD_ROLES.items():
            self.conn.execute("UPDATE users SET role = ? WHERE role = ?", (new, old))
        self.conn.commit()

    def hits(self, kind: str, key: str, window_s: float) -> int:
        """How many times this happened for this key within the window."""
        now = time.time()
        with self.lock:
            self.conn.execute("DELETE FROM throttle WHERE kind = ? AND at < ?",
                              (kind, now - window_s))  # fmt: skip
            self.conn.commit()
            row = self.conn.execute(
                "SELECT count(*) FROM throttle WHERE kind = ? AND key = ?", (kind, key)
            ).fetchone()
        return row[0]

    def hit(self, kind: str, key: str) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO throttle VALUES (?,?,?)", (kind, key, time.time()))
            self.conn.commit()

    def clear_hits(self, kind: str, key: str, prefix: bool = False) -> None:
        """Forget them (for a key, or every key starting with it)."""
        with self.lock:
            if prefix:
                self.conn.execute(
                    "DELETE FROM throttle WHERE kind = ? AND substr(key, 1, ?) = ?",
                    (kind, len(key), key),
                )
            else:
                self.conn.execute("DELETE FROM throttle WHERE kind = ? AND key = ?", (kind, key))
            self.conn.commit()

    def close(self) -> None:
        self.conn.close()

    def _user(self, row: sqlite3.Row) -> User:
        return User(
            id=row["id"],
            email=row["email"],
            name=row["name"],
            role=row["role"],
            created_at=row["created_at"],
            settings=Settings.model_validate_json(row["settings"]),
            builder=BuilderProfile.model_validate_json(row["builder"]) if row["builder"] else None,
            agent=AgentProfile.model_validate_json(row["agent"]) if row["agent"] else None,
            designer=DesignerProfile.model_validate_json(row["designer"])
            if row["designer"]
            else None,
            supplier=SupplierProfile.model_validate_json(row["supplier"])
            if row["supplier"]
            else None,
            public=PublicProfile.model_validate_json(row["public"])
            if row["public"]
            else PublicProfile(),
            admin=row["email"] in self.admins,
        )

    def create(self, s: SignUp) -> User:
        salt = secrets.token_bytes(16)
        uid = secrets.token_hex(8)
        with self.lock:
            try:
                self.conn.execute(
                    "INSERT INTO users (id, email, name, role, salt, hash, settings, builder, "
                    "created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    (uid, s.email, s.name.strip(), s.role, salt, _hash(s.password, salt),
                     Settings().model_dump_json(), None, _now()),
                )  # fmt: skip
                self.conn.commit()
            except sqlite3.IntegrityError as err:
                raise HTTPException(409, "There's already an account with that email") from err
            return self.get(uid)  # type: ignore[return-value]

    def get(self, uid: str) -> User | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        return self._user(row) if row else None

    def check(self, email: str, password: str, ip: str = "") -> User:
        """The account, if the password is right. Failures are counted per email and network
        address: someone else's wrong guesses don't lock the owner out."""
        email = email.strip().lower()
        key = f"{email}|{ip}"
        if self.hits("signin", key, FAILS_WINDOW_S) >= FAILS_ALLOWED:
            raise HTTPException(429, "Too many tries for this email; wait 15 minutes")
        with self.lock:
            row = self.conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        # Hash even when there's no such account, so the answer takes as long either way.
        salt = row["salt"] if row else b"\0" * 16
        ok = hmac.compare_digest(_hash(password, salt), row["hash"] if row else b"\1" * 32)
        if not row or not ok:
            self.hit("signin", key)
            raise HTTPException(401, "Email or password not right")
        self.clear_hits("signin", key)
        return self._user(row)

    def start_session(self, uid: str) -> str:
        token = secrets.token_urlsafe(32)
        with self.lock:
            self.conn.execute(
                "INSERT INTO sessions VALUES (?,?,?)",
                (
                    hashlib.sha256(token.encode()).hexdigest(),
                    uid,
                    time.time() + SESSION_DAYS * 86400,
                ),
            )
            self.conn.execute("DELETE FROM sessions WHERE expires < ?", (time.time(),))
            self.conn.commit()
        return token

    def by_token(self, token: str | None) -> User | None:
        if not token:
            return None
        h = hashlib.sha256(token.encode()).hexdigest()
        with self.lock:
            row = self.conn.execute(
                "SELECT user_id FROM sessions WHERE token_hash = ? AND expires > ?",
                (h, time.time()),
            ).fetchone()
        return self.get(row["user_id"]) if row else None

    def end_session(self, token: str | None) -> None:
        if not token:
            return
        with self.lock:
            self.conn.execute(
                "DELETE FROM sessions WHERE token_hash = ?",
                (hashlib.sha256(token.encode()).hexdigest(),),
            )
            self.conn.commit()

    def update(self, uid: str, **cols) -> User:
        sets = ", ".join(f"{k} = ?" for k in cols)
        with self.lock:
            self.conn.execute(f"UPDATE users SET {sets} WHERE id = ?", (*cols.values(), uid))
            self.conn.commit()
        return self.get(uid)  # type: ignore[return-value]

    def set_password(self, uid: str, new: str) -> None:
        salt = secrets.token_bytes(16)
        with self.lock:
            self.conn.execute(
                "UPDATE users SET salt = ?, hash = ? WHERE id = ?", (salt, _hash(new, salt), uid)
            )
            self.conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
            self.conn.commit()

    def start_reset(self, email: str) -> tuple[User, str] | None:
        """A reset token for the account with this email, or None (no such account, or this
        email has had RESETS_PER_HOUR already). The caller answers the same either way."""
        email = email.strip().lower()
        now = time.time()
        if self.hits("reset", email, 3600) >= RESETS_PER_HOUR:
            return None
        self.hit("reset", email)
        with self.lock:
            row = self.conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if row is None:
                return None
            token = secrets.token_urlsafe(32)
            self.conn.execute("DELETE FROM resets WHERE expires < ?", (now,))
            self.conn.execute(
                "INSERT INTO resets VALUES (?,?,?)",
                (hashlib.sha256(token.encode()).hexdigest(), row["id"], now + RESET_S),
            )
            self.conn.commit()
        return self._user(row), token

    def finish_reset(self, token: str, new: str) -> User:
        """Set a new password from a reset token: good once, within the hour."""
        h = hashlib.sha256(token.encode()).hexdigest()
        with self.lock:
            row = self.conn.execute(
                "SELECT user_id FROM resets WHERE token_hash = ? AND expires > ?",
                (h, time.time()),
            ).fetchone()
            if row is None:
                raise HTTPException(
                    400, "This reset link has expired or was already used: ask for a new one"
                )
            self.conn.execute("DELETE FROM resets WHERE user_id = ?", (row["user_id"],))
            self.conn.commit()
        self.set_password(row["user_id"], new)
        user = self.get(row["user_id"])
        if user is None:
            raise HTTPException(400, "That account no longer exists")
        self.clear_hits("signin", f"{user.email}|", prefix=True)
        return user

    def delete(self, uid: str) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
            # Reports stay as the record (app/reports.py), unlinked from a deleted reporter.
            if self.conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'reports'"
            ).fetchone():
                self.conn.execute("UPDATE reports SET reporter = NULL WHERE reporter = ?", (uid,))
            self.conn.execute("DELETE FROM users WHERE id = ?", (uid,))
            self.conn.commit()


def router() -> APIRouter:
    r = APIRouter()

    def acc(request: Request) -> Accounts:
        return request.app.state.accounts

    def set_cookie(response: Response, token: str) -> None:
        response.set_cookie(
            COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax",
            # Sent only over HTTPS once the site is online (HAVENLAND_SECURE_COOKIES=1); plain
            # http on localhost needs it off.
            secure=os.getenv("HAVENLAND_SECURE_COOKIES", "").strip() in ("1", "true", "yes"),
            path="/",
        )  # fmt: skip

    def me(request: Request, token: str | None) -> User:
        user = acc(request).by_token(token)
        if user is None:
            raise HTTPException(401, "Not signed in")
        return user

    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    @r.post("/auth/signup", status_code=201)
    def signup(body: SignUp, request: Request, response: Response) -> User:
        """Make an account (email, password of 10 or more characters, name, role) and sign in."""
        user = acc(request).create(body)
        set_cookie(response, acc(request).start_session(user.id))
        return user

    @r.post("/auth/login")
    def login(body: SignIn, request: Request, response: Response) -> User:
        user = acc(request).check(body.email, body.password, client_ip(request))
        set_cookie(response, acc(request).start_session(user.id))
        return user

    @r.post("/auth/reset", status_code=202)
    def ask_reset(body: ResetAsk, request: Request, tasks: BackgroundTasks) -> dict:
        """Email a password reset link. The answer is the same whether or not the email has
        an account; the email itself is sent after the answer, so timing doesn't tell either."""
        notifier = getattr(request.app.state, "notifier", None)
        if notifier is None or not notifier.enabled:
            raise HTTPException(
                503,
                "This server can't send email, so a password can't be reset by email here: "
                "ask the site's administrator",
            )
        got = acc(request).start_reset(body.email)
        if got:
            user, token = got
            tasks.add_task(notifier.reset_link, user.email, token)
        return {"detail": "If an account uses that email, a reset link is on its way. "
                          "It works once, for an hour."}  # fmt: skip

    @r.post("/auth/reset/finish")
    def finish_reset(body: ResetFinish, request: Request, response: Response) -> User:
        """Set a new password from the emailed link; every session ends, and this one starts."""
        user = acc(request).finish_reset(body.token, body.new)
        set_cookie(response, acc(request).start_session(user.id))
        return user

    @r.post("/auth/logout", status_code=204)
    def logout(request: Request, response: Response, token: Session = None) -> None:
        acc(request).end_session(token)
        response.delete_cookie(COOKIE, path="/")

    @r.get("/auth/me")
    def whoami(request: Request, token: Session = None) -> User | None:
        """The signed-in person, or null when signed out."""
        return acc(request).by_token(token)

    @r.put("/me/settings")
    def put_settings(body: Settings, request: Request, token: Session = None) -> User:
        user = me(request, token)
        return acc(request).update(user.id, settings=body.model_dump_json())

    async def checked(request: Request, user: User, kind: str, new, old, names: list[str]):
        """The profile with its licence checked against the state's record when the number
        or state changed (or the last check is over 30 days old); kept otherwise."""
        new = new.model_copy(update={"licence_check": None})
        if new.licence and getattr(new, "licence_state", None):
            prev = old.licence_check if old else None
            same = old and old.licence == new.licence and old.licence_state == new.licence_state
            fresh = prev and prev.checked_at > _days_ago(30) and prev.kind == kind
            if same and fresh:
                new.licence_check = prev
            else:
                new.licence_check = await licences.check(
                    request.app.state.client, new.licence_state, kind, new.licence, names
                )
        return new

    @r.put("/me")
    async def put_profile(body: ProfileUpdate, request: Request, token: Session = None) -> User:
        user = me(request, token)
        cols: dict = {}
        if body.name is not None:
            cols["name"] = body.name.strip()
        if body.role is not None:
            cols["role"] = body.role
        names = [body.name or user.name]
        builder, agent, designer = user.builder, user.agent, user.designer
        if body.builder is not None:
            builder = await checked(request, user, "builder", body.builder, user.builder,
                                    names + [body.builder.about or ""])  # fmt: skip
            cols["builder"] = builder.model_dump_json()
        if body.agent is not None:
            agent = await checked(request, user, "agent", body.agent, user.agent,
                                  names + [body.agent.brokerage or ""])  # fmt: skip
            cols["agent"] = agent.model_dump_json()
        if body.designer is not None:
            # An architect's or engineer's licence is checked as that (licences.Kind).
            designer = await checked(request, user, body.designer.discipline, body.designer,
                                     user.designer, names + [body.designer.firm or ""])  # fmt: skip
            cols["designer"] = designer.model_dump_json()
        supplier = body.supplier or user.supplier
        if body.supplier is not None:
            cols["supplier"] = body.supplier.model_dump_json()
        if body.public is not None:
            role = body.role or user.role
            why = listing_problem(role, builder, agent, designer, supplier)
            if body.public.listed and why:
                raise HTTPException(422, why)
            cols["public"] = body.public.model_dump_json()
        return acc(request).update(user.id, **cols) if cols else user

    @r.post("/me/licence/check")
    async def recheck(request: Request, token: Session = None) -> User:
        """Check the licence against the state's record again now."""
        user = me(request, token)
        col = user.role if user.role in ("agent", "designer") else "builder"
        prof = getattr(user, col)
        if not prof or not prof.licence or not prof.licence_state:
            raise HTTPException(422, "There's no licence number and state to check")
        biz = getattr(prof, "brokerage", None) or getattr(prof, "firm", None) or ""
        kind = prof.discipline if col == "designer" else col
        prof = prof.model_copy(update={"licence_check": await licences.check(
            request.app.state.client, prof.licence_state, kind, prof.licence,
            [user.name, biz])})  # fmt: skip
        return acc(request).update(user.id, **{col: prof.model_dump_json()})

    @r.post("/me/password", status_code=204)
    def change_password(
        body: PasswordChange, request: Request, response: Response, token: Session = None
    ) -> None:
        """Change the password; every session ends, and this one starts again."""
        user = me(request, token)
        acc(request).check(user.email, body.current, client_ip(request))
        acc(request).set_password(user.id, body.new)
        set_cookie(response, acc(request).start_session(user.id))

    @r.delete("/me", status_code=204)
    def delete_me(request: Request, response: Response, token: Session = None) -> None:
        """Delete the account and its settings. Sites aren't tied to accounts yet."""
        user = me(request, token)
        if builds := getattr(request.app.state, "builds", None):
            builds.forget_author(user.id)  # build board photo files
        if market := getattr(request.app.state, "market", None):
            market.forget_user(user.id)  # listing photo files
        acc(request).delete(user.id)
        response.delete_cookie(COOKIE, path="/")

    return r


def client_ip(request: Request) -> str:
    """The caller's address, as the server sees it (behind a proxy, the proxy's: set
    uvicorn's --proxy-headers there)."""
    return request.client.host if request.client else ""


def export(user: User) -> str:
    return json.dumps(user.model_dump(), indent=2)
