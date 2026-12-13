"""Reports: anyone signed in can report a message, a conversation, a listing or a profile, with a
reason. The report keeps a copy of what was reported at that moment, so deleting it afterwards
doesn't remove the evidence. Admins (HAVENLAND_ADMINS) see open reports and resolve them.

A reporter can also block the person in the same step. Reports are limited to 20 a day each.
Kept in data/accounts.sqlite; a report outlives a deleted account (its copy is the record), with
the reporter's link cleared.
"""

import json
import secrets
import time
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Cookie, HTTPException, Request
from pydantic import BaseModel, Field

from app.accounts import COOKIE, User

Kind = Literal["message", "conversation", "listing", "person"]
Reason = Literal["scam", "harassment", "spam", "discrimination", "inappropriate", "other"]
PER_DAY = 20
REASONS = {
    "scam": "Scam or fraud (fake listing, wire or deposit request, impersonation)",
    "harassment": "Harassment or threats",
    "spam": "Spam or unwanted advertising",
    "discrimination": "Discrimination (who may buy, rent or be served)",
    "inappropriate": "Inappropriate content",
    "other": "Something else",
}


class ReportIn(BaseModel):
    kind: Kind
    target_id: str = Field(max_length=64, pattern=r"^[\w-]+$")  # message, conversation…
    conversation_id: str | None = Field(default=None, max_length=64, pattern=r"^[\w-]+$")
    reason: Reason
    note: str | None = Field(default=None, max_length=2000)
    block: bool = False  # block the person too (messages only)


class Report(BaseModel):
    id: str
    kind: Kind
    target_id: str
    about: str | None  # the reported person's id
    about_name: str | None
    reporter: str | None
    reason: Reason
    note: str | None
    copy_: dict = Field(alias="copy")  # what was reported, as it was
    status: Literal["open", "resolved"]
    created_at: str
    resolved_at: str | None = None
    resolution: str | None = None

    model_config = {"populate_by_name": True}


class Resolve(BaseModel):
    resolution: str = Field(default="", max_length=2000)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Reports:
    def __init__(self, app_state):
        self.s = app_state
        acc = app_state.accounts
        with acc.lock:
            acc.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS reports (
                  id TEXT PRIMARY KEY, kind TEXT NOT NULL, target_id TEXT NOT NULL,
                  about TEXT, about_name TEXT, reporter TEXT, reason TEXT NOT NULL, note TEXT,
                  copy TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
                  created REAL NOT NULL, created_at TEXT NOT NULL,
                  resolved_at TEXT, resolution TEXT
                );
                """
            )
            acc.conn.commit()

    def _q(self, sql: str, args: tuple = ()) -> list:
        acc = self.s.accounts
        with acc.lock:
            return acc.conn.execute(sql, args).fetchall()

    def _copy(self, me: User, r: ReportIn) -> tuple[str | None, dict]:
        """(the reported person, a copy of what's reported), or 404 when it isn't there or
        the reporter can't see it."""
        acc, market, msgs = self.s.accounts, self.s.market, self.s.messages
        if r.kind in ("message", "conversation"):
            cid = r.conversation_id if r.kind == "message" else r.target_id
            if not cid:
                raise HTTPException(422, "A message report needs its conversation")
            row = msgs._conv(cid, me)  # 404 unless I'm in it
            other = row["other"] if row["starter"] == me.id else row["starter"]
            if r.kind == "message":
                m = self._q("SELECT * FROM messages WHERE id = ? AND conv = ?", (r.target_id, cid))
                if not m or m[0]["sender"] == me.id:
                    raise HTTPException(404, "No such message from the other person")
                rows = m
            else:
                rows = self._q(
                    "SELECT * FROM messages WHERE conv = ? AND sender = ? ORDER BY sent DESC "
                    "LIMIT 30",
                    (cid, other),
                )[::-1]
            return other, {
                "conversation": cid,
                "messages": [
                    {"id": x["id"], "body": x["body"], "sent_at": x["sent_at"]} for x in rows
                ],
            }
        if r.kind == "listing":
            if r.target_id.startswith("ex-"):
                raise HTTPException(400, "That's an example listing")
            x = market.listing(r.target_id)
            if x is None:
                raise HTTPException(404, "No such listing")
            return x.lister.id, x.model_dump(mode="json")
        if r.target_id.startswith("ex-"):
            raise HTTPException(400, "That's an example profile")
        p = next((p for p in market.people() if p.id == r.target_id), None)
        u = acc.get(r.target_id)
        if u is None:
            raise HTTPException(404, "No one with that id")
        return u.id, (p.model_dump(mode="json") if p else {"id": u.id, "name": u.name})

    def file(self, me: User, r: ReportIn) -> Report:
        day = self._q(
            "SELECT COUNT(*) AS n FROM reports WHERE reporter = ? AND created > ?",
            (me.id, time.time() - 86400),
        )[0]["n"]
        if day >= PER_DAY:
            raise HTTPException(429, f"That's {PER_DAY} reports today: try again tomorrow")
        about, copy = self._copy(me, r)
        if about == me.id:
            raise HTTPException(400, "That's yours")
        who = self.s.accounts.get(about) if about else None
        rid = secrets.token_hex(8)
        acc = self.s.accounts
        with acc.lock:
            acc.conn.execute(
                "INSERT INTO reports (id, kind, target_id, about, about_name, reporter, reason, "
                "note, copy, created, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (rid, r.kind, r.target_id, about, who.name if who else None, me.id, r.reason,
                 (r.note or "").strip() or None, json.dumps(copy), time.time(), _now()),
            )  # fmt: skip
            if r.block and about:
                acc.conn.execute("INSERT OR IGNORE INTO blocks VALUES (?,?)", (me.id, about))
            acc.conn.commit()
        return self.get(rid)  # type: ignore[return-value]

    def get(self, rid: str) -> Report | None:
        rows = self._q("SELECT * FROM reports WHERE id = ?", (rid,))
        return self._report(rows[0]) if rows else None

    def _report(self, x) -> Report:
        return Report(
            id=x["id"], kind=x["kind"], target_id=x["target_id"], about=x["about"],
            about_name=x["about_name"], reporter=x["reporter"], reason=x["reason"],
            note=x["note"], copy=json.loads(x["copy"]), status=x["status"],
            created_at=x["created_at"], resolved_at=x["resolved_at"], resolution=x["resolution"],
        )  # fmt: skip

    def list(self, status: str | None) -> list[Report]:
        rows = self._q(
            "SELECT * FROM reports"
            + (" WHERE status = ?" if status else "")
            + " ORDER BY created DESC LIMIT 500",
            (status,) if status else (),
        )
        return [self._report(x) for x in rows]

    def resolve(self, rid: str, resolution: str) -> Report:
        if self.get(rid) is None:
            raise HTTPException(404, "No such report")
        acc = self.s.accounts
        with acc.lock:
            acc.conn.execute(
                "UPDATE reports SET status = 'resolved', resolved_at = ?, resolution = ? "
                "WHERE id = ?",
                (_now(), resolution.strip() or None, rid),
            )
            acc.conn.commit()
        return self.get(rid)  # type: ignore[return-value]


def router() -> APIRouter:
    r = APIRouter()
    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    def me(request: Request, token: str | None) -> User:
        user = request.app.state.accounts.by_token(token)
        if user is None:
            raise HTTPException(401, "Sign in to report")
        return user

    def admin(request: Request, token: str | None) -> User:
        user = me(request, token)
        if not user.admin:
            raise HTTPException(403, "Only Havenland's admins can see reports")
        return user

    @r.get("/reports/reasons")
    def reasons() -> dict[str, str]:
        return REASONS

    @r.post("/reports", status_code=201)
    def file(body: ReportIn, request: Request, token: Session = None) -> dict:
        """Report a message, conversation, listing or profile (with a copy kept as it is now)."""
        rep = request.app.state.reports.file(me(request, token), body)
        return {"id": rep.id, "status": rep.status}

    @r.get("/admin/reports")
    def list_reports(
        request: Request, status: Literal["open", "resolved"] | None = "open", token: Session = None
    ) -> list[Report]:
        admin(request, token)
        return request.app.state.reports.list(status)

    @r.post("/admin/reports/{rid}/resolve")
    def resolve(rid: str, body: Resolve, request: Request, token: Session = None) -> Report:
        admin(request, token)
        return request.app.state.reports.resolve(rid, body.resolution)

    return r
