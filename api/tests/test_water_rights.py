"""Water rights: places of use over the point and diversions within a mile, from the state
water agencies (recorded answers near Bozeman MT, Boise ID and Loveland CO), without owners."""

import httpx
import respx

from app import water_rights as wr
from app import zoning
from tests.conftest import fixture_json

COUNTY = {
    "MT": {"features": [{"attributes": {"GEOID": "30031", "NAME": "Gallatin"}}]},
    "ID": {"features": [{"attributes": {"GEOID": "16001", "NAME": "Ada"}}]},
    "CO": {"features": [{"attributes": {"GEOID": "08069", "NAME": "Larimer"}}]},
    "AZ": {"features": [{"attributes": {"GEOID": "04025", "NAME": "Yavapai"}}]},
}


def mock(router, state: str):
    router.get(zoning.COUNTIES).respond(json=COUNTY[state])
    reg = next(r for r in wr.REGISTRIES.values() if r.state == state)
    asked: list[httpx.Request] = []
    if state == "CO":
        router.get(wr.CO_URL).mock(
            side_effect=lambda q: (
                asked.append(q) or httpx.Response(200, json=fixture_json("water_rights_co.json"))
            )
        )
        return asked
    rec = fixture_json(f"water_rights_{state.lower()}.json")
    for layer, key in ((reg.pod, "pod"), (reg.pou, "pou")):
        router.get(layer.url).mock(
            side_effect=lambda q, k=key: asked.append(q) or httpx.Response(200, json=rec[k])
        )
    return asked


async def test_montana_places_of_use_here_and_wells_nearby(client, tmp_path):
    with respx.mock as router:
        asked = mock(router, "MT")
        r = await wr.water_rights_at(client, tmp_path, 45.75, -111.15)
    assert all("OWNER" not in q.url.params["outFields"] for q in asked)
    assert (r.status, r.state, r.places_of_use) == ("ok", "MT", True)
    assert [x.priority for x in r.here] == sorted(x.priority for x in r.here)  # oldest first
    irr = next(x for x in r.here if x.number == "41H 15825 00")
    assert (irr.priority, irr.uses, irr.flow_cfs) == (
        "1866-06-01",
        "Irrigation · Sprinkler/Flood",
        59.03,
    )
    assert irr.link and irr.link.startswith("https://wrqsproxy.dnrc.mt.gov/")
    assert r.nearby and all(x.miles is not None for x in r.nearby)
    assert [x.miles for x in r.nearby] == sorted(x.miles for x in r.nearby)
    # A pending notice with no priority is kept, with its priority unknown (not invented).
    pending = next(x for x in r.nearby if x.number == "41H 30177411")
    assert pending.priority is None and pending.flow_cfs is None
    assert "quarter-quarter" in r.notes[0]


async def test_idaho_district_wide_places_of_use_are_counted_apart(client, tmp_path):
    with respx.mock as router:
        mock(router, "ID")
        r = await wr.water_rights_at(client, tmp_path, 43.55, -116.45)
    assert r.here == [] and r.large_here == 4
    assert "large places of use of 4 rights" in r.notes[0]
    first = next(x for x in r.nearby if x.number == "63-4916")
    assert first.priority == "1922-10-01"  # before 1970: read on Windows too
    assert first.uses == "Domestic, Stockwater" and first.kind == "Statutory Claim"


async def test_colorado_rights_grouped_by_structure(client, tmp_path):
    with respx.mock as router:
        asked = mock(router, "CO")
        r = await wr.water_rights_at(client, tmp_path, 40.4, -105.1)
    assert asked[0].url.params["radius"] == "1.0" and r.places_of_use is False
    ditch = next(x for x in r.nearby if x.number == "WDID 0400503")
    assert ditch.name == "Big Thompson Ditch & Manufacturing Co Ditch"
    assert ditch.priority == "1861-11-10"  # the structure's most senior right
    rows = fixture_json("water_rights_co.json")["ResultList"]
    total = sum(
        x["netAbsolute"] for x in rows if x["wdid"] == "0400503" and x["decreedUnits"] == "C"
    )
    assert ditch.flow_cfs == round(total, 4)
    assert ditch.link and ditch.link.startswith("https://dwr.state.co.us/")


def test_dead_records_are_left_out_and_dates_read():
    assert wr.dead(wr.WaterRight(number="1", status="Withdrawn"))
    assert wr.dead(wr.WaterRight(number="1", status="TERMINATED"))
    assert not wr.dead(wr.WaterRight(number="1", status="Active"))
    assert (
        wr._slash_date("1866/06/01") == "1866-06-01" and wr._slash_date("20071115") == "2007-11-15"
    )
    assert wr._ms_date(-3268857600000) == "1866-06-01" and wr._num(0) is None


async def test_unconnected_state_and_a_down_service_are_unknown(client, tmp_path):
    with respx.mock as router:
        router.get(zoning.COUNTIES).respond(json=COUNTY["AZ"])
        r = await wr.water_rights_at(client, tmp_path, 34.5, -112.68)
    assert r.status == "unknown" and "doesn't read this state's" in r.notes[0]
    with respx.mock as router:
        router.get(zoning.COUNTIES).respond(json=COUNTY["MT"])
        router.get(url__startswith=wr.MT).mock(side_effect=httpx.ReadTimeout(""))
        r = await wr.water_rights_at(client, tmp_path, 45.0, -111.0)
    assert r.status == "unknown" and r.state == "MT" and not (tmp_path / "water_rights").exists()


def test_a_montana_water_reservation_is_counted_apart():
    pou = wr.REGISTRIES["30"].pou
    assert pou.large({"WR_TYPE": "WATER RESERVATION"})
    assert not pou.large({"WR_TYPE": "STATEMENT OF CLAIM"})
