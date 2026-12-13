"""Real-land elevation + imagery (Phase 6), with every upstream service mocked."""

import io
import math
import re

import httpx
import numpy as np
import pytest
import respx
from PIL import Image

from app import land
from tests.conftest import LAT, LON


@pytest.fixture(autouse=True)
def small_grids(monkeypatch):
    monkeypatch.setattr(land, "DEM_N", 9)
    monkeypatch.setattr(land, "IMAGE_PX", 16)


def tiff(values: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(values.astype(np.float32), mode="F").save(buf, "TIFF")
    return buf.getvalue()


def jpeg(color=(120, 140, 90), size=16) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (size, size), color).save(buf, "JPEG")
    return buf.getvalue()


def png_terrarium(elev: float, size=256) -> bytes:
    v = elev + 32768
    r, g = divmod(int(v), 256)
    b = int((v - int(v)) * 256)
    buf = io.BytesIO()
    Image.new("RGB", (size, size), (r, g, b)).save(buf, "PNG")
    return buf.getvalue()


DEM = np.linspace(1500, 1508, 81).reshape(9, 9)


@respx.mock
async def test_3dep_and_naip_are_fetched_cached_and_served(client, tmp_path):
    respx.get(land.THREEDEP).respond(200, content=tiff(DEM), headers={"content-type": "image/tiff"})
    naip = respx.get(land.NAIP).respond(200, content=jpeg(), headers={"content-type": "image/jpeg"})

    first = await land.get_land(client, tmp_path, LAT, LON, 600)
    assert first.dem.source.startswith("USGS 3DEP")
    assert first.dem.center_m == pytest.approx(DEM[4, 4], abs=0.01)
    assert first.imagery.source.startswith("USGS NAIP")
    folder = tmp_path / "land" / "34.62000_m112.31000_600_9_16_v2"
    heights = np.fromfile(folder / "dem.f32", dtype="<f4").reshape(9, 9)
    assert np.allclose(heights, DEM)
    assert (folder / "image.jpg").exists() and (folder / "land.json").exists()

    second = await land.get_land(client, tmp_path, LAT, LON, 600)
    assert second == first and naip.call_count == 1  # served from the cache


@respx.mock
async def test_naip_outage_falls_back_but_is_not_cached(client, tmp_path):
    respx.get(land.THREEDEP).respond(200, content=tiff(DEM), headers={"content-type": "image/tiff"})
    respx.get(land.NAIP).respond(502, text="Bad Gateway")
    tiles = respx.get(url__regex=r"basemap\.nationalmap\.gov/.*/tile/\d+/").respond(
        200, content=jpeg(size=256), headers={"content-type": "image/jpeg"}
    )

    result = await land.get_land(client, tmp_path, LAT, LON, 600)
    assert result.imagery.source.startswith("USGS Imagery basemap")
    assert "NAIP unavailable" in result.note
    assert tiles.call_count >= 1
    assert not (tmp_path / "land" / "34.62000_m112.31000_600_9_16_v2" / "land.json").exists()


@respx.mock
async def test_outside_3dep_coverage_uses_terrarium_and_caches(client, tmp_path):
    respx.get(land.THREEDEP).respond(
        200, content=tiff(np.full((9, 9), -3.4e38)), headers={"content-type": "image/tiff"}
    )
    respx.get(url__regex=re.compile(r"elevation-tiles-prod/terrarium/\d+/")).respond(
        200, content=png_terrarium(812.5)
    )
    respx.get(land.NAIP).respond(200, content=jpeg(), headers={"content-type": "image/jpeg"})

    result = await land.get_land(client, tmp_path, LAT, LON, 600)
    assert result.dem.source.startswith("AWS Terrain Tiles")
    assert result.dem.center_m == pytest.approx(812.5, abs=0.1)
    assert (tmp_path / "land" / "34.62000_m112.31000_600_9_16_v2" / "land.json").exists()


@respx.mock
async def test_no_elevation_at_all_is_an_error(client, tmp_path):
    respx.get(land.THREEDEP).mock(side_effect=httpx.ConnectError("down"))
    respx.get(url__regex=r"terrarium").respond(503)
    with pytest.raises(land.LandError, match="No elevation source"):
        await land.get_land(client, tmp_path, LAT, LON, 600)


def test_bbox_is_square_in_metres():
    west, south, east, north = land.bbox(LAT, LON, 600)
    assert (north - south) * land.M_PER_DEG == pytest.approx(1200)
    import math

    assert (east - west) * land.M_PER_DEG * math.cos(math.radians(LAT)) == pytest.approx(1200)


@respx.mock
async def test_rings_ask_for_their_own_size_and_cache_separately(client, tmp_path):
    dem = respx.get(land.THREEDEP).respond(
        200, content=tiff(np.full((5, 5), 1200.0)), headers={"content-type": "image/tiff"}
    )
    naip = respx.get(land.NAIP).respond(200, content=jpeg(), headers={"content-type": "image/jpeg"})
    near = await land.get_land(client, tmp_path, LAT, LON, 600)
    far = await land.get_land(client, tmp_path, LAT, LON, 24000, 5, 32)
    assert dem.calls[1].request.url.params["size"] == "5,5"
    assert naip.calls[1].request.url.params["size"] == "32,32"
    assert (far.radius_m, far.dem.n, far.imagery.size_px) == (24000, 5, 32)
    assert near.dem.url != far.dem.url  # each ring has its own cache folder


def test_tile_zoom_matches_the_wanted_sharpness():
    near = land.bbox(LAT, LON, 600)  # 1.2 km at 4000 px: ~0.3 m/px, sharper than any tile
    far = land.bbox(LAT, LON, 24000)  # 48 km at 1024 px: ~47 m/px
    assert land._zoom_for(near, 4000) == 16
    assert land._zoom_for(far, 1024) == 12
    assert land._zoom_for(far, 1024, max_zoom=14) == 12


@respx.mock
async def test_a_truncated_3dep_answer_falls_back_to_terrarium(client, tmp_path):
    # Outside its coverage (seen at 0,0 and 25,-71) 3DEP sends 200 image/tiff, cut short.
    respx.get(land.THREEDEP).respond(
        200, content=tiff(np.full((9, 9), 812.5))[:-120], headers={"content-type": "image/tiff"}
    )
    respx.get(url__regex=re.compile(r"elevation-tiles-prod/terrarium/\d+/")).respond(
        200, content=png_terrarium(812.5)
    )
    respx.get(land.NAIP).respond(200, content=jpeg(), headers={"content-type": "image/jpeg"})
    result = await land.get_land(client, tmp_path, LAT, LON, 600, 9, 16)
    assert result.dem.source.startswith("AWS Terrain Tiles")
    assert "can't be read" in result.note


@pytest.mark.parametrize("color", [(0, 0, 0), (255, 255, 255)])
@respx.mock
async def test_a_flat_black_or_white_naip_answer_is_no_imagery(client, tmp_path, color):
    # NAIP outside its coverage: white in some places, black in Canada and Mexico.
    respx.get(land.THREEDEP).respond(200, content=tiff(DEM), headers={"content-type": "image/tiff"})
    respx.get(land.NAIP).respond(200, content=jpeg(color), headers={"content-type": "image/jpeg"})
    respx.get(url__regex=r"basemap\.nationalmap\.gov").respond(200, content=jpeg())
    result = await land.get_land(client, tmp_path, LAT, LON, 600, 9, 16)
    assert result.imagery is None or not result.imagery.source.startswith("USGS NAIP")


def test_exports_are_asked_in_mercator_so_the_extent_is_kept():
    # ArcGIS widens an extent to the image's shape. A box square on the ground, asked in
    # degrees, came back 1/cos(lat) taller than asked (22% at this latitude). In Web Mercator
    # it is square, so a square image keeps it exactly.
    box = land.bbox(LAT, LON, 600)
    p = land._export_params(box, 257, "tiff")
    assert (p["bboxSR"], p["imageSR"], p["size"]) == (3857, 3857, "257,257")
    x0, y0, x1, y1 = (float(v) for v in p["bbox"].split(","))
    assert (x1 - x0) == pytest.approx(y1 - y0, rel=1e-4)
    # And a box's ground shape is its Mercator shape: 2 km by 1 km asks for 2:1.
    wide = (LON - 0.01, LAT - 0.0045, LON + 0.01, LAT + 0.0045)
    x0, y0, x1, y1 = land.merc_box(wide)
    ground = (0.02 * land.M_PER_DEG * math.cos(math.radians(LAT))) / (0.009 * land.M_PER_DEG)
    assert (x1 - x0) / (y1 - y0) == pytest.approx(ground, rel=1e-3)
