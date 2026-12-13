"""Email alerts (a fake mail server): only to people who want them, never the message's words,
one per thread per quarter hour, and off when no mail server is set."""

import pytest
from fastapi.testclient import TestClient

from app import notify
from app.main import create_app

PW = "correct horse battery"
MAILER = notify.Mailer(host="smtp.test", port=587, user="u", password="p",
                       sender="Havenland <alerts@test>", base_url="https://haven.test")  # fmt: skip


@pytest.fixture
def setup(settings):
    sent: list = []
    app = create_app(settings)
    return app, sent


def person(app, email, role="regular", alerts=True, listed=True):
    c = TestClient(app)
    c.__enter__()
    c.id = c.post("/auth/signup", json={"email": email, "password": PW, "name": email[:4],
                                        "role": role}).json()["id"]  # fmt: skip
    if role == "builder":
        c.put("/me", json={"builder": {"licence": "ROC1", "licence_state": "AZ"}})
    c.put("/me", json={"public": {"listed": listed}})
    if alerts:
        c.put("/me/settings", json={"email_updates": True})
    return c


def wire(app, sent):
    app.state.notifier = notify.Notifier(
        app.state.accounts, MAILER, sender=lambda m, msg: sent.append(msg) or True
    )


def test_a_message_alert_says_who_not_what(setup):
    app, sent = setup
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com")
    wire(app, sent)
    cid = a.post(f"/messages/to/{b.id}", json={"body": "My secret gate code is 4411"}).json()["id"]
    assert len(sent) == 1
    msg = sent[0]
    assert msg["To"] == "bbbb@example.com" and "aaaa" in msg["Subject"]
    text = msg.get_content()
    assert "4411" not in text and "secret" not in text  # never the message's words
    assert f"https://haven.test/messages/{cid}" in text and "a new request" in text
    # A second message in the same conversation within the quiet time: no second email.
    b.post(f"/messages/{cid}", json={"body": "ok"})
    a.post(f"/messages/{cid}", json={"body": "again"})
    assert [m["To"] for m in sent] == ["bbbb@example.com", "aaaa@example.com"]


def test_no_alert_without_the_setting_or_the_mail_server(setup):
    app, sent = setup
    a = person(app, "aaaa@example.com")
    quiet = person(app, "qqqq@example.com", alerts=False)
    wire(app, sent)
    a.post(f"/messages/to/{quiet.id}", json={"body": "hi"})
    assert sent == []
    app.state.notifier = notify.Notifier(app.state.accounts, None)
    loud = person(app, "llll@example.com")
    a.post(f"/messages/to/{loud.id}", json={"body": "hi"})
    assert sent == [] and TestClient(app).get("/config/client").json()["email_alerts"] is False


def test_bid_alerts_to_owner_and_builder(setup):
    app, sent = setup
    owner = person(app, "own@example.com")
    builder = person(app, "bld@example.com", role="builder")
    wire(app, sent)
    pid = owner.post("/projects", json={"title": "Cabin build", "lat": 34.5, "lon": -112.7}).json()[
        "id"
    ]
    builder.post(f"/projects/{pid}/bid", json={"amount_usd": 90000})
    assert sent[-1]["To"] == "own@example.com" and "Cabin build" in sent[-1]["Subject"]
    bid = owner.get(f"/projects/{pid}").json()["bids"][0]["id"]
    owner.post(f"/projects/{pid}/bids/{bid}/accept")
    assert sent[-1]["To"] == "bld@example.com" and "accepted" in sent[-1]["Subject"]


def test_from_env(monkeypatch):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    assert notify.from_env() is None
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_FROM", "Havenland <a@example.com>")
    m = notify.from_env()
    assert m and m.port == 587 and m.base_url == "http://localhost:8080"
