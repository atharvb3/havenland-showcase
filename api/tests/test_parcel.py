import math
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app import parcel
from app.main import create_app
from tests.conftest import LAT, LON

M_PER_DEG = parcel.R_EARTH_M * math.pi / 180


@pytest.fixture
def api(settings):
    # Site CRUD makes no upstream calls, so no mocks are needed.
    with TestClient(create_app(settings)) as c:
        yield c


def square(lat: float, lon: float, side_m: float) -> list[tuple[float, float]]:
    """A side_m × side_m square centred on (lat, lon), counter-clockwise."""
    dlat = side_m / 2 / M_PER_DEG
    dlon = dlat / math.cos(math.radians(lat))
    return [
        (lon - dlon, lat - dlat),
        (lon + dlon, lat - dlat),
        (lon + dlon, lat + dlat),
        (lon - dlon, lat + dlat),
    ]


def test_area_and_perimeter_of_a_kilometre_square():
    ring = square(34.6, -112.4, 1000)
    assert parcel.area_m2(ring) == pytest.approx(1_000_000, rel=2e-3)
    assert parcel.area_m2(ring[::-1]) == pytest.approx(parcel.area_m2(ring))  # either winding
    assert parcel.perimeter_m(ring) == pytest.approx(4000, rel=2e-3)


def test_a_quarter_section_is_160_acres():
    # A US public-land quarter section: half a mile on a side.
    ring = square(41.0, -96.0, 804.672)
    assert parcel.area_m2(ring) / parcel.SQM_PER_ACRE == pytest.approx(160, rel=3e-3)


def test_clean_ring_drops_closing_and_repeated_points():
    a, b, c = (0.0, 0.0), (0.001, 0.0), (0.001, 0.001)
    assert parcel.clean_ring([a, b, b, c, a]) == [a, b, c]


@pytest.mark.parametrize(
    "points, why",
    [
        ([(0.0, 0.0), (0.001, 0.0), (0.0, 0.0)], "at least 3"),
        ([(0.0, 0.0), (200.0, 0.0), (0.0, 1.0)], "not a longitude"),
        # A bow tie: edges 0-1 and 2-3 cross.
        ([(0.0, 0.0), (0.001, 0.001), (0.001, 0.0), (0.0, 0.001)], "crosses"),
        # Three points in a line fold back on themselves.
        ([(0.0, 0.0), (0.001, 0.0), (0.002, 0.0)], "crosses"),
        # A sliver too thin to hold a square metre.
        ([(0.0, 0.0), (0.001, 0.0), (0.0005, 1e-9)], "no area"),
        # A figure-eight pinched at one shared corner.
        (
            [
                (-112, 34),
                (-111.999, 34.001),
                (-111.998, 34.002),
                (-111.998, 34),
                (-111.999, 34.001),
                (-112, 34.002),
            ],
            "touches",
        ),
        # Running back along its first edge.
        ([(0.0, 0.0), (0.002, 0.0), (0.002, 0.002), (0.001, 0.002), (0.001, 0.0)], "crosses"),
    ],
)
def test_clean_ring_rejects_bad_shapes(points, why):
    with pytest.raises(ValueError, match=why):
        parcel.clean_ring(points)


def test_contains():
    ring = square(34.6, -112.4, 1000)
    assert parcel.contains(ring, -112.4, 34.6)
    assert not parcel.contains(ring, -112.38, 34.6)


def test_concave_shapes_are_not_self_intersecting():
    # An L-shaped lot.
    ell = [(0, 0), (2, 0), (2, 1), (1, 1), (1, 2), (0, 2)]
    assert not parcel.self_intersects([(x * 1e-3, y * 1e-3) for x, y in ell])


def test_site_boundary_round_trip(api):
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    assert site["boundary"] is None and site["parcel"] is None

    ring = square(LAT, LON, 400)
    patched = api.patch(f"/sites/{site['id']}", json={"boundary": ring + [ring[0]]})
    assert patched.status_code == 200
    body = patched.json()
    assert len(body["boundary"]) == 4  # closing point dropped
    assert body["parcel"]["acres"] == pytest.approx(160_000 / parcel.SQM_PER_ACRE, rel=3e-3)
    assert body["parcel"]["contains_site"] is True
    assert body["name"] == "Lot"  # untouched

    # Stored: it comes back on a plain read and in the list.
    assert api.get(f"/sites/{site['id']}").json()["parcel"]["points"] == 4
    assert api.get("/sites").json()[0]["boundary"] == [list(p) for p in body["boundary"]]

    # Renaming leaves the boundary alone; null clears it.
    assert api.patch(f"/sites/{site['id']}", json={"name": "Lot 7"}).json()["boundary"]
    cleared = api.patch(f"/sites/{site['id']}", json={"boundary": None}).json()
    assert cleared["boundary"] is None and cleared["parcel"] is None


def test_a_null_name_is_refused_not_a_crash(api):
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    res = api.patch(f"/sites/{site['id']}", json={"name": None})
    assert res.status_code == 422 and "needs a name" in res.text
    assert api.get(f"/sites/{site['id']}").json()["name"] == "Lot"


def test_a_crossed_boundary_is_refused(api):
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    bow = [(LON, LAT), (LON + 0.001, LAT + 0.001), (LON + 0.001, LAT), (LON, LAT + 0.001)]
    res = api.patch(f"/sites/{site['id']}", json={"boundary": bow})
    assert res.status_code == 422
    assert "crosses or touches itself" in res.text


def test_a_v0_database_gains_the_boundary_column(settings):
    # A sites table from before boundaries existed.
    path = settings.data_dir / "havenland.sqlite"
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL,"
        " lon REAL NOT NULL, splat_url TEXT, created_at TEXT NOT NULL)"
    )
    conn.execute(
        "INSERT INTO sites VALUES ('old1', 'Old', ?, ?, NULL, '2026-01-01T00:00:00Z')", (LAT, LON)
    )
    conn.commit()
    conn.close()
    with TestClient(create_app(settings)) as api:
        assert api.get("/sites/old1").json()["boundary"] is None
        ring = square(LAT, LON, 100)
        assert api.patch("/sites/old1", json={"boundary": ring}).json()["parcel"]["points"] == 4


def test_the_brief_states_the_parcel_and_where_it_came_from():
    from app.brief import build_facts
    from app.models import Site
    from tests.test_fit import site as site_data

    ring = square(LAT, LON, 400)
    lot = Site(id="x", name="Lot", lat=LAT, lon=LON, created_at="now", boundary=ring)
    facts = build_facts(lot, site_data(), None, None)
    parcel_facts = [f for f in facts if f.startswith("Parcel: about 39.5 acres, 1600 m around")]
    assert len(parcel_facts) == 1 and "not a survey" in parcel_facts[0]
    away = lot.model_copy(update={"lat": LAT + 0.01})
    assert any("outside this boundary" in f for f in build_facts(away, site_data(), None, None))


def test_the_brief_never_prints_none_for_missing_frost_dates():
    from app.brief import build_facts
    from app.models import Site
    from tests.test_fit import S
    from tests.test_fit import site as site_data

    lot = Site(id="x", name="Lot", lat=LAT, lon=LON, created_at="now")
    growing = {
        **S,
        "value": {
            "station": "Key West Intl Ap, FL",
            "station_id": "USW00012836",
            "station_km": 3,
            "frost_free_days": 365,
        },
    }
    facts = " ".join(build_facts(lot, site_data(growing=growing), None, None))
    assert "None" not in facts
    assert "365 frost-free days (no frost in a typical year)" in facts
