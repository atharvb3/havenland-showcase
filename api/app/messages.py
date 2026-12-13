"""Messages between people on Havenland: a direct first message that arrives as a request.

- Who can be written to: someone in the directory, or someone who posted a listing, who hasn't
  turned messages off. Not example people, not yourself, not someone who blocked you (the
  sender is told only that the message can't be sent).
- A request: the first message opens a conversation the recipient sees under Requests. Until
  they reply, the sender can't send another (no follow-up floods). Replying accepts it; they can
  also decline (it's removed for both, quietly) or block (no more messages from that person).
- Limits: 10 new conversations a day and 60 messages an hour per person.
- Deleting: the sender can delete any message they sent (gone for both). Either person can
  delete the conversation from their own inbox; it comes back only if a new message arrives,
  showing only what came after. When both have deleted it, it's gone from the server.
- Emails stay private: nobody has to show theirs to be reachable. There are no email
  notifications (that needs a mail service): unread messages show as a count in the app.

Kept in data/accounts.sqlite, deleted with either account. Messages are stored as written (not
end-to-end encrypted), and the privacy policy must say so.
"""

import json
import secrets
import time
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, HTTPException, Request
from pydantic import BaseModel, Field

from app.accounts import COOKIE, Accounts, Role, User
from app.scam import ADVICE
from app.scam import flags as scam_flags

NEW_PER_DAY = 10
PER_HOUR = 60


class Send(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    listing_id: str | None = Field(default=None, max_length=64, pattern=r"^[\w-]+$")


class Message(BaseModel):
    id: str
    sender: str
    body: str
    sent_at: str
    # Warning signs of a scam in it (app/scam.py), for the reader: [{id, reason}].
    flags: list[dict] = []


class Other(BaseModel):
    id: str
    name: str
    type: Role


class Conversation(BaseModel):
    id: str
    other: Other
    # request_in: someone wrote to me and I haven't answered; request_out: I wrote, no reply
    # yet; open: both have written.
    state: Literal["request_in", "request_out", "open"]
    listing_id: str | None = None
    listing_title: str | None = None
    last: str | None = None  # the latest message, shortened
    last_at: str
    unread: int = 0


class Thread(Conversation):
    messages: list[Message]
    can_send: bool
    why_not: str | None = None
    # When a message to me shows warning signs: what to do (app/scam.py).
    scam_advice: str | None = None


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Messages:
    def __init__(self, accounts: Accounts):
        self.acc = accounts
        with accounts.lock:
            accounts.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                  id TEXT PRIMARY KEY,
                  starter TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  other TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  accepted INTEGER NOT NULL DEFAULT 0,
                  listing_id TEXT, listing_title TEXT,
                  created REAL NOT NULL, last_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS messages (
                  id TEXT PRIMARY KEY,
                  conv TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                  sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  body TEXT NOT NULL, sent REAL NOT NULL, sent_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS reads (
                  conv TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  upto REAL NOT NULL, PRIMARY KEY (conv, user_id)
                );
                CREATE TABLE IF NOT EXISTS blocks (
                  blocker TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  blocked TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  PRIMARY KEY (blocker, blocked)
                );
                CREATE TABLE IF NOT EXISTS hidden (
                  conv TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  upto REAL NOT NULL, PRIMARY KEY (conv, user_id)
                );
                CREATE INDEX IF NOT EXISTS messages_conv ON messages(conv, sent);
                """
            )
            cols = {r["name"] for r in accounts.conn.execute("PRAGMA table_info(messages)")}
            if "flags" not in cols:
                accounts.conn.execute("ALTER TABLE messages ADD COLUMN flags TEXT")
            accounts.conn.commit()

    # --- reading ---------------------------------------------------------------------------

    def _q(self, sql: str, args: tuple = ()) -> list:
        with self.acc.lock:
            return self.acc.conn.execute(sql, args).fetchall()

    def _conv(self, cid: str, me: User):
        rows = self._q("SELECT * FROM conversations WHERE id = ?", (cid,))
        if not rows or me.id not in (rows[0]["starter"], rows[0]["other"]):
            raise HTTPException(404, "No such conversation")
        return rows[0]

    def _blocked(self, a: str, b: str) -> bool:
        """Whether either has blocked the other."""
        return bool(
            self._q(
                "SELECT 1 FROM blocks WHERE (blocker = ? AND blocked = ?) "
                "OR (blocker = ? AND blocked = ?)",
                (a, b, b, a),
            )
        )

    def _since(self, cid: str, me: User) -> float:
        """Messages before this were deleted from my inbox (0: nothing deleted)."""
        h = self._q("SELECT upto FROM hidden WHERE conv = ? AND user_id = ?", (cid, me.id))
        return h[0]["upto"] if h else 0.0

    def _summary(self, row, me: User) -> Conversation | None:
        other_id = row["other"] if row["starter"] == me.id else row["starter"]
        other = self.acc.get(other_id)
        if other is None:
            return None
        since = self._since(row["id"], me)
        last = self._q(
            "SELECT body FROM messages WHERE conv = ? AND sent > ? ORDER BY sent DESC LIMIT 1",
            (row["id"], since),
        )
        if since and not last:
            return None  # deleted from my inbox, and nothing new since
        upto = self._q("SELECT upto FROM reads WHERE conv = ? AND user_id = ?", (row["id"], me.id))
        unread = self._q(
            "SELECT COUNT(*) AS n FROM messages WHERE conv = ? AND sender != ? AND sent > ?",
            (row["id"], me.id, max(upto[0]["upto"] if upto else 0, since)),
        )[0]["n"]
        state = (
            "open"
            if row["accepted"]
            else "request_out"
            if row["starter"] == me.id
            else ("request_in")
        )
        text = last[0]["body"] if last else None
        return Conversation(
            id=row["id"],
            other=Other(id=other.id, name=other.name, type=other.role),
            state=state,
            listing_id=row["listing_id"],
            listing_title=row["listing_title"],
            last=(text[:140] + "…") if text and len(text) > 140 else text,
            last_at=row["last_at"],
            unread=unread,
        )

    def inbox(self, me: User) -> list[Conversation]:
        rows = self._q(
            "SELECT * FROM conversations WHERE starter = ? OR other = ? ORDER BY last_at DESC",
            (me.id, me.id),
        )
        out = []
        for r in rows:
            other = r["other"] if r["starter"] == me.id else r["starter"]
            if self._q("SELECT 1 FROM blocks WHERE blocker = ? AND blocked = ?", (me.id, other)):
                continue  # blocked people's conversations leave the blocker's inbox
            c = self._summary(r, me)
            if c:
                out.append(c)
        return out

    def unread(self, me: User) -> int:
        return sum(c.unread for c in self.inbox(me))

    def thread(self, cid: str, me: User) -> Thread:
        row = self._conv(cid, me)
        c = self._summary(row, me)
        if c is None:
            raise HTTPException(404, "No such conversation")
        msgs = self._q(
            "SELECT * FROM messages WHERE conv = ? AND sent > ? ORDER BY sent",
            (cid, self._since(cid, me)),
        )
        with self.acc.lock:
            self.acc.conn.execute(
                "INSERT OR REPLACE INTO reads VALUES (?,?,?)",
                (cid, me.id, msgs[-1]["sent"] if msgs else time.time()),
            )
            self.acc.conn.commit()
        why = self._why_not(row, me)
        return Thread(
            **c.model_dump() | {"unread": 0},
            messages=[
                Message(
                    id=m["id"],
                    sender=m["sender"],
                    body=m["body"],
                    sent_at=m["sent_at"],
                    # Shown to the reader only: the sender isn't told what tripped a warning.
                    flags=json.loads(m["flags"]) if m["flags"] and m["sender"] != me.id else [],
                )
                for m in msgs
            ],
            can_send=why is None,
            why_not=why,
            scam_advice=ADVICE
            if any(m["flags"] and m["sender"] != me.id and m["flags"] != "[]" for m in msgs)
            else None,
        )

    def _why_not(self, row, me: User) -> str | None:
        other = row["other"] if row["starter"] == me.id else row["starter"]
        if self._q("SELECT 1 FROM blocks WHERE blocker = ? AND blocked = ?", (me.id, other)):
            return "You blocked this person: unblock them under Blocked to write again."
        if self._blocked(me.id, other):  # they blocked me: not said in so many words
            return "This conversation is closed."
        if not row["accepted"] and row["starter"] == me.id:
            return "Your message is waiting: you can write again once they reply."
        return None

    # --- writing ---------------------------------------------------------------------------

    def _reachable(self, me_id: str, other: User) -> bool:
        """In the directory, with a listing, or bidding on (or owning) a project the writer bid
        on (or owns): app/projects.py."""
        return bool(
            other.public.listed
            or self._q("SELECT 1 FROM listings WHERE user_id = ? LIMIT 1", (other.id,))
            or self._q(
                "SELECT 1 FROM bids JOIN projects ON bids.project_id = projects.id "
                "WHERE bids.status != 'withdrawn' AND ((bids.builder = ? AND projects.owner = ?) "
                "OR (bids.builder = ? AND projects.owner = ?)) LIMIT 1",
                (me_id, other.id, other.id, me_id),
            )
        )

    def can_write(self, me_id: str, to: str) -> bool:
        """Whether a Message button would work: an open conversation, or a new one allowed."""
        other = self.acc.get(to)
        if other is None or to == me_id or self._blocked(me_id, to):
            return False
        if self._q(
            "SELECT 1 FROM conversations WHERE (starter = ? AND other = ?) "
            "OR (starter = ? AND other = ?)",
            (me_id, to, to, me_id),
        ):
            return True
        return other.public.messages and self._reachable(me_id, other)

    def _limits(self, me: User, new: bool) -> None:
        """Messages sent this hour and requests started today, counted from a log of sends (a
        declined request or a deleted message still counts)."""
        if self.acc.hits("message", me.id, 3600) >= PER_HOUR:
            raise HTTPException(429, f"That's {PER_HOUR} messages this hour: try again later")
        if new:
            if self.acc.hits("request", me.id, 86400) >= NEW_PER_DAY:
                raise HTTPException(
                    429, f"That's {NEW_PER_DAY} new conversations today: try again tomorrow"
                )

    def _add(self, cid: str, me: User, body: str) -> None:
        self.acc.hit("message", me.id)
        now, at = time.time(), _now()
        with self.acc.lock:
            self.acc.conn.execute(
                "INSERT INTO messages (id, conv, sender, body, sent, sent_at, flags) "
                "VALUES (?,?,?,?,?,?,?)",
                (
                    secrets.token_hex(8),
                    cid,
                    me.id,
                    body.strip(),
                    now,
                    at,
                    json.dumps(scam_flags(body)),
                ),
            )
            self.acc.conn.execute("UPDATE conversations SET last_at = ? WHERE id = ?", (at, cid))
            self.acc.conn.execute("INSERT OR REPLACE INTO reads VALUES (?,?,?)", (cid, me.id, now))
            self.acc.conn.commit()

    def start(self, me: User, to: str, s: Send, listing_title: str | None) -> Thread:
        """Write to someone: a new request, or the next message in an existing conversation."""
        if to == me.id:
            raise HTTPException(400, "That's you")
        other = self.acc.get(to)
        if other is None:
            raise HTTPException(404, "No one with that id")
        existing = self._q(
            "SELECT * FROM conversations WHERE (starter = ? AND other = ?) "
            "OR (starter = ? AND other = ?)",
            (me.id, to, to, me.id),
        )
        if existing:
            return self.reply(existing[0]["id"], me, s)
        if self._blocked(me.id, to):
            raise HTTPException(403, "This person can't be messaged")
        if not other.public.messages:
            raise HTTPException(403, "This person has turned messages off")
        if not self._reachable(me.id, other):
            raise HTTPException(
                403, "Only people in the directory or with a listing can be messaged"
            )
        self._limits(me, new=True)
        self.acc.hit("request", me.id)
        cid = secrets.token_hex(8)
        with self.acc.lock:
            self.acc.conn.execute(
                "INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?)",
                (cid, me.id, to, 0, s.listing_id, listing_title, time.time(), _now()),
            )
            self.acc.conn.commit()
        self._add(cid, me, s.body)
        return self.thread(cid, me)

    def reply(self, cid: str, me: User, s: Send) -> Thread:
        row = self._conv(cid, me)
        why = self._why_not(row, me)
        if why:
            raise HTTPException(403, why)
        self._limits(me, new=False)
        if not row["accepted"] and row["other"] == me.id:
            with self.acc.lock:  # the recipient's reply accepts the request
                self.acc.conn.execute("UPDATE conversations SET accepted = 1 WHERE id = ?", (cid,))
                self.acc.conn.commit()
        self._add(cid, me, s.body)
        return self.thread(cid, me)

    def delete_message(self, cid: str, mid: str, me: User) -> None:
        """The sender deletes one of their messages, for both people. A request whose only
        message is deleted goes with it."""
        row = self._conv(cid, me)
        m = self._q("SELECT sender FROM messages WHERE id = ? AND conv = ?", (mid, cid))
        if not m:
            raise HTTPException(404, "No such message")
        if m[0]["sender"] != me.id:
            raise HTTPException(403, "Only the sender can delete a message")
        with self.acc.lock:
            self.acc.conn.execute("DELETE FROM messages WHERE id = ?", (mid,))
            left = self.acc.conn.execute(
                "SELECT COUNT(*) AS n FROM messages WHERE conv = ?", (cid,)
            ).fetchone()["n"]
            if not left and not row["accepted"]:
                self.acc.conn.execute("DELETE FROM conversations WHERE id = ?", (cid,))
            self.acc.conn.commit()

    def delete_conversation(self, cid: str, me: User) -> None:
        """Delete the conversation from my inbox; gone from the server once both have."""
        row = self._conv(cid, me)
        other = row["other"] if row["starter"] == me.id else row["starter"]
        with self.acc.lock:
            self.acc.conn.execute(
                "INSERT OR REPLACE INTO hidden VALUES (?,?,?)", (cid, me.id, time.time())
            )
            theirs = self.acc.conn.execute(
                "SELECT upto FROM hidden WHERE conv = ? AND user_id = ?", (cid, other)
            ).fetchone()
            newer = (
                theirs
                and self.acc.conn.execute(
                    "SELECT 1 FROM messages WHERE conv = ? AND sent > ? LIMIT 1",
                    (cid, theirs["upto"]),
                ).fetchone()
            )
            if theirs and not newer:
                self.acc.conn.execute("DELETE FROM conversations WHERE id = ?", (cid,))
            self.acc.conn.commit()

    def decline(self, cid: str, me: User) -> None:
        row = self._conv(cid, me)
        if row["accepted"] or row["other"] != me.id:
            raise HTTPException(400, "Only a request you received can be declined")
        with self.acc.lock:
            self.acc.conn.execute("DELETE FROM conversations WHERE id = ?", (cid,))
            self.acc.conn.commit()

    def block(self, cid: str, me: User) -> None:
        row = self._conv(cid, me)
        other = row["other"] if row["starter"] == me.id else row["starter"]
        with self.acc.lock:
            self.acc.conn.execute("INSERT OR IGNORE INTO blocks VALUES (?,?)", (me.id, other))
            self.acc.conn.commit()

    def blocked(self, me: User) -> list[Other]:
        rows = self._q("SELECT blocked FROM blocks WHERE blocker = ?", (me.id,))
        users = [self.acc.get(r["blocked"]) for r in rows]
        return [Other(id=u.id, name=u.name, type=u.role) for u in users if u]

    def unblock(self, me: User, uid: str) -> None:
        with self.acc.lock:
            self.acc.conn.execute(
                "DELETE FROM blocks WHERE blocker = ? AND blocked = ?", (me.id, uid)
            )
            self.acc.conn.commit()


def router() -> APIRouter:
    r = APIRouter()
    Session = Annotated[str | None, Cookie(alias=COOKIE)]

    def msgs(request: Request) -> Messages:
        return request.app.state.messages

    def me(request: Request, token: str | None) -> User:
        user = request.app.state.accounts.by_token(token)
        if user is None:
            raise HTTPException(401, "Sign in to send and read messages")
        return user

    @r.get("/messages")
    def inbox(request: Request, token: Session = None) -> list[Conversation]:
        """My conversations, newest first: requests to me, my requests, and open ones."""
        return msgs(request).inbox(me(request, token))

    @r.get("/messages/unread")
    def unread(request: Request, token: Session = None) -> dict:
        user = request.app.state.accounts.by_token(token)
        return {"unread": msgs(request).unread(user) if user else 0}

    @r.get("/messages/blocked")
    def blocked(request: Request, token: Session = None) -> list[Other]:
        return msgs(request).blocked(me(request, token))

    @r.delete("/messages/blocked/{uid}", status_code=204)
    def unblock(uid: str, request: Request, token: Session = None) -> None:
        msgs(request).unblock(me(request, token), uid)

    @r.post("/messages/to/{uid}", status_code=201)
    def write_to(
        uid: str, body: Send, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Thread:
        """Write to someone in the directory or with a listing (a request until they reply)."""
        user = me(request, token)
        if uid.startswith("ex-"):
            raise HTTPException(400, "That's an example profile: it can't receive messages")
        title = None
        if body.listing_id:
            x = request.app.state.market.listing(body.listing_id)
            title = x.title if x and x.lister.id == uid else None
        t = msgs(request).start(user, uid, body, title)
        tasks.add_task(_alert, request, t, user)
        return t

    @r.get("/messages/{cid}")
    def thread(cid: str, request: Request, token: Session = None) -> Thread:
        return msgs(request).thread(cid, me(request, token))

    @r.post("/messages/{cid}")
    def reply(
        cid: str, body: Send, request: Request, tasks: BackgroundTasks, token: Session = None
    ) -> Thread:
        user = me(request, token)
        t = msgs(request).reply(cid, user, body)
        tasks.add_task(_alert, request, t, user)
        return t

    def _alert(request: Request, t: Thread, sender: User) -> None:
        """Email the other person (if they want alerts): who wrote, never what."""
        request.app.state.notifier.alert(
            t.other.id,
            f"conv:{t.id}",
            f"New message from {sender.name} on Havenland",
            f"{sender.name} sent you a message"
            + (f" about {t.listing_title}" if t.listing_title else "")
            + (" (a new request: reply to start the conversation)."
               if t.state == "request_out" else "."),
            f"/messages/{t.id}",
        )  # fmt: skip

    @r.delete("/messages/{cid}", status_code=204)
    def delete_conversation(cid: str, request: Request, token: Session = None) -> None:
        """Delete the conversation from my inbox (gone from the server once both have)."""
        msgs(request).delete_conversation(cid, me(request, token))

    @r.delete("/messages/{cid}/m/{mid}", status_code=204)
    def delete_message(cid: str, mid: str, request: Request, token: Session = None) -> None:
        """Delete a message I sent, for both people."""
        msgs(request).delete_message(cid, mid, me(request, token))

    @r.post("/messages/{cid}/decline", status_code=204)
    def decline(cid: str, request: Request, token: Session = None) -> None:
        msgs(request).decline(cid, me(request, token))

    @r.post("/messages/{cid}/block", status_code=204)
    def block(cid: str, request: Request, token: Session = None) -> None:
        msgs(request).block(cid, me(request, token))

    return r
