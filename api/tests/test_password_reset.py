"""A forgotten password: a reset link by email (a fake mail server), good once for an hour,
the same answer for any email, and nothing at all when the server can't send email."""

import re
import time

from fastapi.testclient import TestClient

from app import notify
from app.main import create_app

PW = "correct horse battery"
MAILER = notify.Mailer(
    host="smtp.test",
    port=587,
    user="u",
    password="p",
    sender="Havenland <alerts@test>",
    base_url="https://haven.test",
)


def setup(settings, mail=True):
    app = create_app(settings)
    c = TestClient(app)
    c.__enter__()
    sent: list = []
    if mail:
        app.state.notifier = notify.Notifier(
            app.state.accounts, MAILER, sender=lambda m, msg: sent.append(msg) or True
        )
    c.post("/auth/signup", json={"email": "rosa@example.com", "password": PW, "name": "Rosa"})
    c.post("/auth/logout")
    return app, c, sent


def token_of(msg) -> str:
    m = re.search(r"https://haven\.test/reset\?token=([\w-]+)", msg.get_content())
    assert m, msg.get_content()
    return m.group(1)


def test_reset_by_email_link(settings):
    app, c, sent = setup(settings)
    # Someone else is signed in as Rosa elsewhere: the reset ends that session too.
    other = TestClient(app)
    other.post("/auth/login", json={"email": "rosa@example.com", "password": PW})
    assert other.get("/auth/me").json()["name"] == "Rosa"

    r = c.post("/auth/reset", json={"email": " Rosa@Example.com "})
    assert r.status_code == 202
    assert len(sent) == 1 and sent[0]["To"] == "rosa@example.com"
    assert "didn't ask" in sent[0].get_content()
    token = token_of(sent[0])
    # Only the token's hash is kept.
    rows = app.state.accounts.conn.execute("SELECT token_hash FROM resets").fetchall()
    assert rows and token not in [r["token_hash"] for r in rows]

    r = c.post("/auth/reset/finish", json={"token": token, "new": "a brand new passphrase"})
    assert r.status_code == 200 and r.json()["name"] == "Rosa"
    assert c.get("/auth/me").json()["email"] == "rosa@example.com"  # signed in now
    assert other.get("/auth/me").json() is None  # the old session ended
    assert (
        c.post("/auth/login", json={"email": "rosa@example.com", "password": PW}).status_code == 401
    )
    ok = c.post(
        "/auth/login", json={"email": "rosa@example.com", "password": "a brand new passphrase"}
    )
    assert ok.status_code == 200
    # Used once: the same link doesn't work again.
    again = c.post("/auth/reset/finish", json={"token": token, "new": "yet another passphrase"})
    assert again.status_code == 400 and "ask for a new one" in again.json()["detail"]


def test_same_answer_for_an_unknown_email(settings):
    _, c, sent = setup(settings)
    known = c.post("/auth/reset", json={"email": "rosa@example.com"})
    unknown = c.post("/auth/reset", json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert [m["To"] for m in sent] == ["rosa@example.com"]


def test_links_expire_and_are_limited(settings):
    app, c, sent = setup(settings)
    for _ in range(5):
        assert c.post("/auth/reset", json={"email": "rosa@example.com"}).status_code == 202
    assert len(sent) == 3  # at most 3 an hour for one email
    # An hour later the link is dead.
    token = token_of(sent[-1])
    with app.state.accounts.lock:
        app.state.accounts.conn.execute("UPDATE resets SET expires = ?", (time.time() - 1,))
        app.state.accounts.conn.commit()
    r = c.post("/auth/reset/finish", json={"token": token, "new": "a brand new passphrase"})
    assert r.status_code == 400
    # A made-up token and a short password are refused.
    assert (
        c.post(
            "/auth/reset/finish", json={"token": "x" * 40, "new": "a brand new passphrase"}
        ).status_code
        == 400
    )
    assert c.post("/auth/reset/finish", json={"token": token, "new": "short"}).status_code == 422


def test_a_new_password_also_clears_failed_sign_ins(settings):
    _, c, sent = setup(settings)
    for _ in range(8):
        c.post("/auth/login", json={"email": "rosa@example.com", "password": "wrong guess"})
    assert (
        c.post("/auth/login", json={"email": "rosa@example.com", "password": PW}).status_code == 429
    )
    c.post("/auth/reset", json={"email": "rosa@example.com"})
    c.post("/auth/reset/finish", json={"token": token_of(sent[0]), "new": "a brand new passphrase"})
    c.post("/auth/logout")
    ok = c.post(
        "/auth/login", json={"email": "rosa@example.com", "password": "a brand new passphrase"}
    )
    assert ok.status_code == 200


def test_no_mail_server_says_so(settings):
    _, c, sent = setup(settings, mail=False)
    r = c.post("/auth/reset", json={"email": "rosa@example.com"})
    assert r.status_code == 503 and "administrator" in r.json()["detail"]
    assert sent == []
