"""Google 3D Tiles spend guard: the key goes out per counted session, capped per month."""

import dataclasses
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app.google3d import SessionCapReached, SessionLedger
from app.main import create_app


def client(settings, **overrides):
    return TestClient(create_app(dataclasses.replace(settings, **overrides)))


def test_without_a_key_google_is_off_and_no_key_is_handed_out(settings):
    with client(settings) as c:
        assert c.get("/config/client").json()["google_3d"]["enabled"] is False
        assert c.post("/google/3dtiles/session").status_code == 404


def test_each_session_is_counted_and_the_key_only_comes_with_one(settings):
    with client(settings, google_maps_key="k-123", google_3d_monthly_sessions=2) as c:
        config = c.get("/config/client").json()
        assert "k-123" not in str(config)  # the key isn't in the app config
        assert config["google_3d"] == {"enabled": True, "used_this_month": 0, "monthly_cap": 2}
        first = c.post("/google/3dtiles/session").json()
        assert first == {"key": "k-123", "used_this_month": 1, "monthly_cap": 2}
        assert c.post("/google/3dtiles/session").json()["used_this_month"] == 2
        over = c.post("/google/3dtiles/session")
        assert over.status_code == 429 and "free USGS land" in over.json()["detail"]
        assert c.get("/config/client").json()["google_3d"]["used_this_month"] == 2


def test_the_count_starts_again_each_month(tmp_path):
    ledger = SessionLedger(tmp_path, cap=1)
    ledger.start(datetime(2026, 10, 31, 23, 0, tzinfo=UTC))
    with pytest.raises(SessionCapReached):
        ledger.start(datetime(2026, 10, 31, 23, 30, tzinfo=UTC))
    assert ledger.start(datetime(2026, 11, 1, 0, 5, tzinfo=UTC)) == 1
    assert ledger.used_this_month(datetime(2026, 11, 2, tzinfo=UTC)) == 1


def test_a_damaged_ledger_line_is_skipped(tmp_path):
    ledger = SessionLedger(tmp_path, cap=5)
    ledger.path.write_text('not json\n{"at": "2026-10-03T10:00:00+00:00"}\n', encoding="utf-8")
    assert ledger.used_this_month(datetime(2026, 10, 9, tzinfo=UTC)) == 1
