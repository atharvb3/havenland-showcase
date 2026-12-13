"""Land scout: area layers from mocked sources (no network), and the grid helpers."""

import io
import json
import math

import httpx
import numpy as np
import pytest
import respx
from fastapi.testclient import TestClient
from PIL import Image

from app import scout
from app.adapters import ssurgo
from app.land import THREEDEP
from app.main import create_app

# A 4 km box near Prescott: 40 cells a side at 100 m.
BOX = (-112.55, 34.66, -112.5063, 34.696)


def png(mask: np.ndarray) -> bytes:
    """A transparent PNG drawn where mask is true."""
    a = np.zeros((*mask.shape, 4), dtype=np.uint8)
    a[mask] = (0, 120, 255, 255)
    buf = io.BytesIO()
    Image.fromarray(a, "RGBA").save(buf, "PNG")
    return buf.getvalue()


def tiff(z: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(z.astype(np.float32), mode="F").save(buf, "TIFF")
    return buf.getvalue()


def size_of(request: httpx.Request) -> tuple[int, int]:
    w, h = request.url.params["size"].split(",")
    return int(w), int(h)


def sda_rows(ratings: dict[str, tuple[str, str]]) -> dict:
    head = ["mukey", "farmlndcl", "compname", "comppct_r", "drainagecl", "hydgrp"]
    head += ["topsoil_cm", "surface_cm", "mrulename", "rating", "reasons"]
    rows = [head]
    for mukey, (septic, farm) in ratings.items():
        rows.append(
            [mukey, farm, "X", "80", None, None, None, None, scout.RULES["septic"], septic, ""]
        )
    return {"Table": rows}


def mock_sources(router, *, flood_west=True, dem_fail=False):
    """Every source answering for BOX: a plane rising 10% to the east (3DEP); floodplain over
    the west half (NFHL); no wetlands; burn probability 0.002 everywhere; soil unit 1 (septic
    OK, prime) in the north half and 2 (very limited, not prime) in the south; one road along
    the south edge (Overpass)."""

    def dem(request):
        if dem_fail:
            return httpx.Response(500, text="busy")
        w, h = size_of(request)
        width = (BOX[2] - BOX[0]) * scout.M_PER_DEG * math.cos(math.radians(34.678))
        x = (np.arange(w) + 0.5) * width / w
        return httpx.Response(
            200,
            content=tiff(np.tile(1500 + 0.10 * x, (h, 1))),
            headers={"content-type": "image/tiff"},
        )

    def flood(request):
        w, h = size_of(request)
        m = np.zeros((h, w), dtype=bool)
        if flood_west:
            m[:, : w // 2] = True
        assert request.url.params["imageSR"] == "3857"
        assert int(request.url.params["dpi"]) < 96  # drawn at a scale the layer shows
        return httpx.Response(200, content=png(m), headers={"content-type": "image/png"})

    def wet(request):
        w, h = size_of(request)
        return httpx.Response(
            200, content=png(np.zeros((h, w), dtype=bool)), headers={"content-type": "image/png"}
        )

    def burn(request):
        w, h = size_of(request)
        return httpx.Response(
            200, content=tiff(np.full((h, w), 20.0)), headers={"content-type": "image/tiff"}
        )

    router.get(THREEDEP).mock(side_effect=dem)
    router.get(scout.NFHL).mock(side_effect=flood)
    router.get(scout.NWI).mock(side_effect=wet)
    router.get(scout.BURN).mock(side_effect=burn)
    router.get(scout.STAC).respond(
        json={"features": [{"id": "conus_a", "assets": {"mukey": {"href": "https://x/mukey.tif"}}}]}
    )
    router.get(scout.SAS).respond(json={"token": "st=1&sig=abc", "msft:expiry": "x"})
    router.post(ssurgo.URL).respond(
        json=sda_rows(
            {
                "1": ("Somewhat limited", "All areas are prime farmland"),
                "2": ("Very limited", "Not prime farmland"),
            }
        )
    )
    w, s, e, n = BOX
    road = {"geometry": [{"lon": w, "lat": s + 0.0001}, {"lon": e, "lat": s + 0.0001}]}
    router.post("https://overpass-api.de/api/interpreter").respond(json={"elements": [road]})


def fake_mukeys(href, lons, lats):
    assert "sig=abc" in href  # the signed URL
    mid = (BOX[1] + BOX[3]) / 2
    return np.where(lats > mid, 1, 2).astype(np.int64)


@pytest.fixture
def mukeys(monkeypatch):
    monkeypatch.setattr(scout, "read_mukeys", fake_mukeys)


def grid(layer: scout.ScoutLayer, rows: int, cols: int) -> np.ndarray:
    return np.array([np.nan if v is None else v for v in layer.values]).reshape(rows, cols)


async def test_an_area_is_read_layer_by_layer(client, settings, mukeys):
    with respx.mock(assert_all_called=False) as router:
        mock_sources(router)
        r = await scout.scout(client, settings, BOX)
    assert (r.cols, r.rows) == (40, 40) and r.cell_m == pytest.approx(100, abs=1)
    assert all(layer.status == "ok" for layer in r.layers.values()), {
        k: v.note for k, v in r.layers.items()
    }
    g = {k: grid(v, r.rows, r.cols) for k, v in r.layers.items()}
    assert np.nanmedian(g["slope_pct"]) == pytest.approx(10, abs=0.5)
    assert np.all(g["gentle_share"] == 1)  # 10% is under 15%
    assert np.all(g["flood_share"][:, :20] == 1) and np.all(g["flood_share"][:, 20:] == 0)
    assert np.all(g["wetland_share"] == 0)
    assert np.all(g["burn_prob"] == pytest.approx(0.002))
    assert np.all(g["septic_share"][:20] == 1) and np.all(g["septic_share"][20:] == 0)
    assert np.all(g["prime_share"][:20] == 1) and np.all(g["prime_share"][20:] == 0)
    # The road runs along the bottom row: 0 there, a cell's width (100 m) per row up.
    assert np.all(g["road_m"][-1] == 0)
    assert g["road_m"][-3, 5] == pytest.approx(2 * r.cell_m, abs=1)
    assert r.layers["road_m"].source == "OpenStreetMap via Overpass API"
    # Prescott (34.540, -112.4685) is the nearest town, about 16 km south of the box.
    assert 13 < np.nanmin(g["town_km"]) < 20
    # Cached once complete.
    assert len(list((settings.data_dir / "scout").glob("*.json"))) == 1


async def test_a_source_that_fails_reads_unknown_and_isnt_cached(client, settings, mukeys):
    with respx.mock(assert_all_called=False) as router:
        mock_sources(router, dem_fail=True)
        r = await scout.scout(client, settings, BOX)
    assert r.layers["slope_pct"].status == "unknown"
    assert r.layers["slope_pct"].values == []
    assert "3DEP" in (r.layers["gentle_share"].note or "")
    assert r.layers["flood_share"].status == "ok"
    assert not (settings.data_dir / "scout").exists()


async def test_no_road_in_the_area_is_not_zero(client, settings, mukeys):
    with respx.mock(assert_all_called=False) as router:
        mock_sources(router)
        router.post("https://overpass-api.de/api/interpreter").respond(json={"elements": []})
        r = await scout.scout(client, settings, BOX)
    assert r.layers["road_m"].status == "ok"
    assert set(r.layers["road_m"].values) == {None}
    assert r.layers["road_m"].note == "no mapped road inside the area"


@pytest.mark.parametrize(
    "box, message",
    [
        ((-113.0, 34.0, -112.0, 35.0), "up to 40 km"),
        ((-112.5, 34.6, -112.499, 34.601), "at least 1 km"),
        ((2.0, 48.0, 2.1, 48.1), "United States"),
        ((-112.4, 34.6, -112.5, 34.7), "west to east"),
    ],
)
def test_area_limits(box, message):
    with pytest.raises(scout.ScoutError, match=message):
        scout.grid_for(box)


def test_per_cell_mean_and_median_leave_out_gaps():
    a = np.array([[1, 2, 10, np.nan], [3, 100, np.nan, np.nan]], dtype=float)
    assert per_cell_eq(scout.per_cell(a, 1, 2), [[26.5, 10]])
    assert per_cell_eq(scout.per_cell(a, 1, 2, "median"), [[2.5, 10]])
    b = np.full((2, 2), np.nan)
    assert np.isnan(scout.per_cell(b, 1, 1)).all()


def per_cell_eq(a, b) -> bool:
    return np.allclose(a, np.array(b, dtype=float))


def test_distance_and_lines():
    mask = scout.rasterize_lines([np.array([[0.0, 0.5], [1.0, 0.5]])], (0, 0, 1, 1), 5, 5)
    assert mask[2].all() and mask.sum() == 5
    d = scout.distance_cells(mask)
    assert d[0, 0] == 2 and d[4, 4] == 2 and d[2, 3] == 0
    assert np.isinf(scout.distance_cells(np.zeros((3, 3), dtype=bool))).all()


def test_endpoint(settings):
    with TestClient(create_app(settings)) as api:
        res = api.get("/scout", params={"west": 2, "south": 48, "east": 2.1, "north": 48.1})
    assert res.status_code == 422
    assert "United States" in json.loads(res.text)["detail"]


def test_tiles_cover_the_grid_once():
    box = (-112.65, 34.60, -112.43, 34.78)
    seen = np.zeros((500, 640), dtype=int)
    subs = list(scout.tiles(box, 640, 500, 20_100, 20_000, 8_000))
    assert len(subs) == 9  # 3 x 3 tiles of under 8 km
    for (w, _s, _e, n), (c0, c1), (r0, r1) in subs:
        seen[r0:r1, c0:c1] += 1
        assert w == pytest.approx(box[0] + (box[2] - box[0]) * c0 / 640)
        assert n == pytest.approx(box[3] - (box[3] - box[1]) * r0 / 500)
    assert (seen == 1).all()


async def test_a_big_area_is_drawn_in_tiles(client, settings, mukeys):
    # 20 km: the flood and wetland drawings come in 3 x 3 tiles, stitched back in place.
    box = (-112.65, 34.60, -112.43, 34.78)
    calls = []
    with respx.mock(assert_all_called=False) as router:
        mock_sources(router, flood_west=False)

        def flood(request):
            calls.append(request.url.params["bbox"])
            w, h = size_of(request)
            m = np.ones((h, w), dtype=bool) if len(calls) == 1 else np.zeros((h, w), dtype=bool)
            return httpx.Response(200, content=png(m), headers={"content-type": "image/png"})

        router.get(scout.NFHL).mock(side_effect=flood)
        r = await scout.scout(client, settings, box)
    assert len(calls) == 9
    g = grid(r.layers["flood_share"], r.rows, r.cols)
    assert np.nansum(g) == pytest.approx(r.rows * r.cols / 9, rel=0.15)  # one tile of nine
