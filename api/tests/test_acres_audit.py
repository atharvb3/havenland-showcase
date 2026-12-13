"""How well the mapped acres (the app's own area of the outline) agree with the assessor's,
over every recorded parcel fixture that carries an assessor figure, through the app's own
lookup. Not a test of any one layer: a guard on area_m2, pick_polygon and the readers
together, and the number Havenland can honestly quote for its acreage.

Where they disagree it's the data, not the measure: a record that counts land elsewhere or in
several pieces (the app draws the largest piece and says so), or a layer whose outline is
rough. Any gap over 10% is already flagged on the parcel record. Run with -s to see the table.
"""

import statistics

import httpx
import pytest
import respx

from app import county_parcels, parcels
from tests import test_county_parcels as tc
from tests import test_parcels as tp
from tests.conftest import fixture_json

EMPTY = {"type": "FeatureCollection", "features": []}


def _cases():
    for covers, ((lat, lon), fixture, _pid, acres) in tc.SAMPLES.items():
        if acres is not None:
            yield covers, lat, lon, fixture, acres, lambda s, c=covers: s.covers == c
    for state, ((lat, lon), _pid, _county, acres, _legal) in tp.STATE_SAMPLES.items():
        if acres is not None:
            fixture = f"parcel_{state.lower()}_sample.json"
            yield f"{state} statewide", lat, lon, fixture, acres, lambda s, st=state: s.state == st
    for (lat, lon), fixture, county, _pid, acres in tc.REGIONAL_SAMPLES:
        if acres is not None:
            pick = lambda s: s in county_parcels.REGIONAL  # noqa: E731
            yield f"{county} (regional)", lat, lon, fixture, acres, pick


async def _mapped(client, tmp_path, lat, lon, fixture, pick) -> tuple[float, float | None]:
    here = parcels.services_at(lat, lon)
    svc = next(s for s in here if pick(s))
    with respx.mock(assert_all_called=False) as router:
        for other in here:
            router.get(other.url).respond(json=EMPTY)
        router.get(svc.url).respond(json=fixture_json(fixture))
        p = await parcels.parcel_at(client, tmp_path / svc.name.replace("/", "_"), lat, lon)
    return p.acres_mapped, p.acres_assessor


@pytest.mark.asyncio
async def test_mapped_acres_agree_with_the_assessors(tmp_path):
    errs = []
    async with httpx.AsyncClient() as client:
        for name, lat, lon, fixture, acres, pick in _cases():
            mapped, read = await _mapped(client, tmp_path, lat, lon, fixture, pick)
            assert read == pytest.approx(acres, abs=1e-5), name  # to the roll's precision
            e = (mapped - acres) / acres
            errs.append(abs(e))
            print(f"{name:32s} assessor {acres:9.2f}  mapped {mapped:9.2f}  {100 * e:+6.1f}%")
    n = len(errs)
    within = {t: sum(e <= t for e in errs) / n for t in (0.02, 0.05, 0.10)}
    print(
        f"\n{n} parcels: median |error| {100 * statistics.median(errs):.1f}%; "
        + "; ".join(f"within {100 * t:.0f}%: {100 * v:.0f}%" for t, v in within.items())
    )
    # Measured 2026-10-30 over 103 parcels: median 1.1%, 67% within 2%, 78% within 5%, 83%
    # within 10%. The rest are multi-piece parcels or records counting land elsewhere.
    assert n >= 100
    assert statistics.median(errs) <= 0.02
    assert within[0.02] >= 0.6
    assert within[0.05] >= 0.75
