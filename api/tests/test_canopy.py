"""Trees from the canopy height map, with the map read mocked (no GDAL network calls)."""

import math

import numpy as np

from app import canopy
from tests.conftest import LAT, LON


def crown(shape, r0, c0, height, radius_px):
    rr, cc = np.mgrid[: shape[0], : shape[1]]
    d = np.hypot(rr - r0, cc - c0)
    return np.where(d <= radius_px, height * (1 - 0.5 * (d / radius_px) ** 2), 0)


def test_quadkey_matches_the_published_tile_names():
    assert canopy.quadkey(34.5905, -112.4235) == "023102022"  # the tile holding Prescott, AZ
    assert len(canopy.quadkey(LAT, LON)) == canopy.TILE_ZOOM


def test_find_trees_one_per_crown_with_measured_size():
    chm = np.maximum(crown((60, 60), 15, 15, 10.0, 5), crown((60, 60), 40, 42, 4.0, 2))
    chm += 0.3  # grass
    trees = canopy.find_trees(chm.astype(np.float32), 1.0)
    assert len(trees) == 2
    (r1, c1, h1, w1), (r2, c2, h2, w2) = trees  # tallest first
    assert (r1, c1) == (15, 15) and h1 == np.float32(10.3) and 2.5 <= w1 <= 5.2
    assert (r2, c2) == (40, 42) and h2 == np.float32(4.3) and w2 < w1


def test_brush_too_low_is_not_a_tree_and_crowns_are_capped():
    chm = np.full((40, 40), 1.0, dtype=np.float32)  # 1 m brush everywhere
    assert canopy.find_trees(chm, 1.0) == []
    chm[:, :] = 3.0  # a solid 3 m thicket: the crown measure would run to the edge
    chm[20, 20] = 3.5
    trees = canopy.find_trees(chm, 1.0)
    assert trees and all(w <= 0.45 * h + 0.5 for _, _, h, w in trees)


def test_to_local_puts_the_centre_at_the_origin():
    bounds = canopy._merc_bounds(LAT, LON, 600)
    east, south = canopy.to_local(49.5, 49.5, (100, 100), bounds, LAT, LON)
    assert math.hypot(east, south) < 1.0
    east, south = canopy.to_local(0, 99, (100, 100), bounds, LAT, LON)  # north-east corner
    assert east > 550 and south < -550


async def test_get_trees_reads_once_then_serves_the_cache(tmp_path, monkeypatch):
    calls = []

    def fake_read(lat, lon, radius_m):
        calls.append(radius_m)
        chm = crown((1200, 1200), 600, 650, 12.0, 4).astype(np.float32)
        return chm, canopy._merc_bounds(lat, lon, radius_m)

    monkeypatch.setattr(canopy, "read_chm", fake_read)
    first = await canopy.get_trees(tmp_path, LAT, LON, 600)
    second = await canopy.get_trees(tmp_path, LAT, LON, 600)
    assert calls == [600] and first == second
    [[east, south, h, w]] = first.trees
    assert abs(east - 50) < 2 and abs(south) < 2 and h == 12.0 and w > 1
    assert "CC BY 4.0" in first.source


async def test_map_errors_give_no_trees_and_are_not_cached(tmp_path, monkeypatch):
    def broken(*_):
        raise OSError("HTTP 503")

    monkeypatch.setattr(canopy, "read_chm", broken)
    result = await canopy.get_trees(tmp_path, LAT, LON, 600)
    assert result.trees == [] and "unavailable" in result.note
    assert not list(tmp_path.glob("land/trees_*"))


async def test_no_tile_is_an_empty_cached_answer(tmp_path, monkeypatch):
    monkeypatch.setattr(canopy, "read_chm", lambda *_: None)
    result = await canopy.get_trees(tmp_path, LAT, LON, 600)
    assert result.trees == [] and "no tile" in result.note
    assert list((tmp_path / "land").glob("trees_*"))
