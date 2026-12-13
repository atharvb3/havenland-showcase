"""Accounts: sign up, in and out, the session cookie, settings and profile, password change,
throttled sign-in, deletion; and that nothing in the database signs anyone in."""

import sqlite3

import pytest
from fastapi.testclient import TestClient

from app import accounts
from app.main import create_app

PW = "correct horse battery"


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def signup(api, email="maya@example.com", **kw):
    return api.post("/auth/signup", json={"email": email, "password": PW, "name": "Maya", **kw})


def test_signup_signs_in_with_an_httponly_cookie(api):
    r = signup(api, email="  Maya@Example.com ")
    assert r.status_code == 201
    assert r.json()["email"] == "maya@example.com" and r.json()["role"] == "regular"
    cookie = r.headers["set-cookie"]
    assert (
        cookie.startswith(f"{accounts.COOKIE}=")
        and "HttpOnly" in cookie
        and "SameSite=lax" in cookie
    )
    me = api.get("/auth/me").json()
    assert me["name"] == "Maya" and me["settings"]["units"] == "us"


def test_signout_and_signin(api):
    signup(api)
    assert api.post("/auth/logout").status_code == 204
    assert api.get("/auth/me").json() is None
    bad = api.post("/auth/login", json={"email": "maya@example.com", "password": "nope nope nope"})
    assert bad.status_code == 401
    good = api.post("/auth/login", json={"email": "MAYA@example.com", "password": PW})
    assert good.status_code == 200 and api.get("/auth/me").json()["email"] == "maya@example.com"


def test_rules_on_signup(api):
    assert signup(api).status_code == 201
    assert signup(api).status_code == 409  # the same email again
    assert signup(api, email="not-an-email").status_code == 422
    short = api.post("/auth/signup", json={"email": "a@b.co", "password": "short", "name": "A"})
    assert short.status_code == 422


def test_settings_and_profile_follow_the_account(api):
    signup(api, role="both")
    s = api.put(
        "/me/settings",
        json={
            "units": "metric",
            "theme": "dark",
            "home": [34.68, -112.53, 12],
            "default_state": "AZ",
        },
    )
    assert s.status_code == 200 and s.json()["settings"]["units"] == "metric"
    assert api.put("/me/settings", json={"default_state": "Arizona"}).status_code == 422
    p = api.put(
        "/me",
        json={"name": "Maya B", "builder": {"trades": ["septic", "framing"], "area": "Yavapai"}},
    )
    assert p.json()["name"] == "Maya B" and p.json()["builder"]["trades"] == ["septic", "framing"]
    api.post("/auth/logout")
    api.post("/auth/login", json={"email": "maya@example.com", "password": PW})
    me = api.get("/auth/me").json()
    assert me["settings"]["home"] == [34.68, -112.53, 12] and me["role"] == "builder"


def test_signed_out_can_t_change_anything(api):
    assert api.put("/me/settings", json={"units": "metric"}).status_code == 401
    assert api.put("/me", json={"name": "X"}).status_code == 401
    assert api.delete("/me").status_code == 401


def test_password_change_ends_other_sessions(api, settings):
    signup(api)
    with TestClient(create_app(settings)) as other:
        other.post("/auth/login", json={"email": "maya@example.com", "password": PW})
        assert other.get("/auth/me").json() is not None
        bad = api.post(
            "/me/password", json={"current": "wrong wrong wrong", "new": "a new long one"}
        )
        assert bad.status_code == 401
        ok = api.post("/me/password", json={"current": PW, "new": "a new long one"})
        assert ok.status_code == 204
        assert api.get("/auth/me").json() is not None  # this browser starts again
        assert other.get("/auth/me").json() is None  # the other one is signed out


def test_too_many_failures_wait(api):
    signup(api)
    api.post("/auth/logout")
    for _ in range(accounts.FAILS_ALLOWED):
        api.post("/auth/login", json={"email": "maya@example.com", "password": "wrong guess!"})
    r = api.post("/auth/login", json={"email": "maya@example.com", "password": PW})
    assert r.status_code == 429


def test_the_wait_outlasts_a_restart(api, settings):
    """The limits are kept in the database, so restarting the server doesn't reset them."""
    signup(api)
    api.post("/auth/logout")
    for _ in range(accounts.FAILS_ALLOWED):
        api.post("/auth/login", json={"email": "maya@example.com", "password": "wrong guess!"})
    with TestClient(create_app(settings)) as again:
        r = again.post("/auth/login", json={"email": "maya@example.com", "password": PW})
        assert r.status_code == 429


def test_the_database_holds_no_password_or_usable_token(api, settings):
    signup(api)
    token = api.cookies.get(accounts.COOKIE)
    db = sqlite3.connect(settings.data_dir / "accounts.sqlite")
    dump = "\n".join(db.iterdump())
    assert PW not in dump and token not in dump


def test_delete_account(api):
    signup(api)
    assert api.delete("/me").status_code == 204
    assert api.get("/auth/me").json() is None
    assert (
        api.post("/auth/login", json={"email": "maya@example.com", "password": PW}).status_code
        == 401
    )


def test_the_cookie_is_https_only_when_set(settings, monkeypatch):
    monkeypatch.setenv("HAVENLAND_SECURE_COOKIES", "1")
    with TestClient(create_app(settings)) as c:
        r = c.post("/auth/signup", json={"email": "s@example.com", "password": PW, "name": "S"})
    assert "secure" in r.headers["set-cookie"].lower()
