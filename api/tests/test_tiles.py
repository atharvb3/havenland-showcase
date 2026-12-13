"""Wildfire overlay tiles through the API: bounds, caching, errors, legend."""

import io

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from PIL import Image

from app import tiles
from app.main import create_app


def png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (256, 256), (200, 60, 40, 180)).save(buf, "PNG")
    return buf.getvalue()


def test_tile_bbox_corners():
    assert tiles.tile_bbox(0, 0, 0) == pytest.approx(
        (-tiles.ORIGIN, -tiles.ORIGIN, tiles.ORIGIN, tiles.ORIGIN)
    )
    xmin, ymin, xmax, ymax = tiles.tile_bbox(1, 1, 0)  # north-east quarter
    assert (xmin, ymin) == pytest.approx((0, 0)) and xmax == pytest.approx(tiles.ORIGIN)


def test_lonlat_to_tile_round_trip():
    x, y = tiles.lonlat_to_tile(-112.4235, 34.5905, 12)
    xmin, ymin, xmax, ymax = tiles.tile_bbox(12, x, y)
    import math

    mx = math.radians(-112.4235) * 6378137
    my = math.asinh(math.tan(math.radians(34.5905))) * 6378137
    assert xmin <= mx <= xmax and ymin <= my <= ymax


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router, TestClient(create_app(settings)) as c:
        yield c, router


def test_tiles_are_fetched_once_then_cached(api, settings):
    c, router = api
    route = router.get(f"{tiles.WRC_BP}/exportImage").respond(
        200, content=png(), headers={"content-type": "image/png"}
    )
    first = c.get("/tiles/wildfire/12/770/1635.png")
    second = c.get("/tiles/wildfire/12/770/1635.png")
    assert first.status_code == 200 and first.headers["content-type"] == "image/png"
    assert first.content == second.content and route.call_count == 1
    params = route.calls[0].request.url.params
    assert params["bboxSR"] == "3857" and params["size"] == "256,256"
    assert (settings.data_dir / "tiles" / "wildfire" / "12" / "770" / "1635.png").exists()


def test_out_of_range_tiles_are_404_and_upstream_errors_502(api):
    c, router = api
    assert c.get("/tiles/wildfire/3/9/0.png").status_code == 404
    assert c.get("/tiles/wildfire/20/0/0.png").status_code == 404
    router.get(f"{tiles.WRC_BP}/exportImage").mock(side_effect=httpx.ConnectError("down"))
    assert c.get("/tiles/wildfire/5/5/5.png").status_code == 502


def test_legend_passthrough_and_cache(api):
    c, router = api
    legend = {"layers": [{"layerId": 0, "legend": [{"label": "0 to 1-in-10,000"}]}]}
    route = router.get(f"{tiles.WRC_BP}/legend").respond(json=legend)
    assert c.get("/tiles/wildfire/legend").json() == legend
    assert c.get("/tiles/wildfire/legend").json() == legend
    assert route.call_count == 1
