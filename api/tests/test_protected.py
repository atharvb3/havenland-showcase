"""Public and protected land from PAD-US (recorded answer at Yellowstone; mocked otherwise)."""

import httpx
import respx

from app import protected
from tests.conftest import fixture_json


async def test_a_national_park_is_public_land_not_to_build_on(client, tmp_path):
    with respx.mock as router:
        route = router.get(protected.URL).respond(json=fixture_json("padus_yellowstone.json"))
        r = await protected.protected_at(client, tmp_path, 44.46, -110.59)
        again = await protected.protected_at(client, tmp_path, 44.46, -110.59)
    assert r.status == "public" and route.call_count == 1 and again.status == "public"
    a = r.areas[0]
    assert (a.name, a.designation, a.owner_type, a.manager) == (
        "Yellowstone National Park", "National Park", "Federal", "NPS",
    )  # fmt: skip
    assert "Yellowstone National Park (National Park), Federal land managed by NPS" in r.warning


def test_an_easement_on_private_land_warns_and_nothing_found_isnt_proof():
    attrs = {"Category": "Easement", "Own_Type": "PVT", "Des_Tp": "CONE", "Unit_Nm": "Smith CE"}
    ease = {"features": [{"attributes": attrs}]}
    r = protected.read(ease, "now")
    assert r.status == "easement" and "Conservation Easement" in r.warning
    none = protected.read({"features": []}, "now")
    assert none.status == "none" and none.warning is None and "doesn't prove" in none.note


async def test_no_answer_is_unknown_and_not_kept(client, tmp_path):
    with respx.mock as router:
        router.get(protected.URL).mock(side_effect=httpx.ReadTimeout(""))
        r = await protected.protected_at(client, tmp_path, 44.46, -110.59)
    assert r.status == "unknown" and "ReadTimeout" in r.note
    assert not (tmp_path / "protected").exists()
