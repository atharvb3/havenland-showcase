"""Licence checks against the states' open records (recorded answers, personal names masked):
active, expired, not found, no open record, a service down, and what the directory shows."""

import sys
from datetime import date
from pathlib import Path

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import licences as lic
from app.main import create_app

TODAY = date(2026, 11, 4)
WA = next(s for s in lic.SOURCES if s.state == "WA")
ROW = {"contractorlicensenumber": "ECOSTSC758NN", "contractorlicensestatus": "ACTIVE",
       "licenseexpirationdate": "2027-08-15T00:00:00.000",
       "businessname": "ECO STAR C G CONSTRUCTION LLC",
       "primaryprincipalname": "G***, C***"}  # fmt: skip


async def test_an_active_washington_contractor(client):
    with respx.mock as router:
        route = router.get(WA.url).respond(json=[ROW])
        r = await lic.check(client, "WA", "builder", "ECOSTSC758NN", ["Eco Star"], TODAY)
    assert (r.status, r.record_status, r.expires) == ("verified", "ACTIVE", "2027-08-15")
    assert r.name_matches is True and r.source == WA.name
    assert (
        "upper(contractorlicensenumber) in('ECOSTSC758NN'"
        in route.calls[0].request.url.params["$where"]
    )


async def test_expired_or_inactive_isnt_verified(client):
    old = {**ROW, "licenseexpirationdate": "2025-01-01T00:00:00.000"}
    with respx.mock as router:
        router.get(WA.url).respond(json=[old])
        r = await lic.check(client, "WA", "builder", "ECOSTSC758NN", ["Someone Else"], TODAY)
    assert r.status == "inactive" and r.name_matches is False
    with respx.mock as router:
        router.get(WA.url).respond(json=[{**ROW, "contractorlicensestatus": "SUSPENDED"}])
        r = await lic.check(client, "WA", "builder", "ECOSTSC758NN", [], TODAY)
    assert r.status == "inactive" and r.record_status == "SUSPENDED"


async def test_not_found_no_source_and_down(client):
    with respx.mock as router:
        router.get(WA.url).respond(json=[])
        r = await lic.check(client, "WA", "builder", "NOPE123", ["x"], TODAY)
    assert r.status == "not_found" and "check the number" in r.note
    r = await lic.check(client, "AZ", "builder", "ROC123456", ["x"], TODAY)
    assert r.status == "no_source" and "not checked" in r.note
    with respx.mock as router:
        router.get(WA.url).mock(side_effect=httpx.ConnectTimeout(""))
        r = await lic.check(client, "WA", "builder", "ECOSTSC758NN", ["x"], TODAY)
    assert r.status == "unknown"


def test_numbers_in_the_forms_states_keep_them():
    assert "631057" in lic.variants("HIC.0631057") and "HIC.0631057" in lic.variants("hic 631057")
    assert lic.parse_date("03/06/2028") == date(2028, 3, 6)
    assert lic.parse_date("30-SEP-27") == date(2027, 9, 30)
    assert lic.parse_date("10312028") == date(2028, 10, 31)
    assert set(lic.covered()["agent"]) >= {"TX", "NY", "CO", "CT", "DE", "IL"}


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def test_builders_and_agents_need_a_licence_to_be_listed_and_the_check_shows(api):
    api.post("/auth/signup", json={"email": "b@example.com", "password": "correct horse battery",
                                   "name": "Eco Star", "role": "builder"})  # fmt: skip
    r = api.put("/me", json={"public": {"listed": True}})
    assert r.status_code == 422 and "licence" in r.text
    with respx.mock(assert_all_called=False) as router:
        router.get(WA.url).respond(json=[ROW])
        r = api.put("/me", json={"builder": {"licence": "ECOSTSC758NN", "licence_state": "WA"}})
    assert r.json()["builder"]["licence_check"]["status"] == "verified"
    assert api.put("/me", json={"public": {"listed": True}}).status_code == 200
    p = api.get("/directory", params={"examples": False}).json()[0]
    assert (p["licence_status"], p["licence_expires"], p["licence_name_matches"]) == (
        "verified", "2027-08-15", True,
    )  # fmt: skip
    # A builder whose state doesn't license the trade says so, and is listed as such.
    api.cookies.clear()
    api.post("/auth/signup", json={"email": "c@example.com", "password": "correct horse battery",
                                   "name": "Ranch Fencing", "role": "builder"})  # fmt: skip
    api.put("/me", json={"builder": {"no_state_licence": True}})
    assert api.put("/me", json={"public": {"listed": True}}).status_code == 200
    two = api.get("/directory", params={"examples": False}).json()
    assert any(p["no_state_licence"] for p in two)


CO_DESIGN = next(s for s in lic.SOURCES if s.state == "CO" and "architect" in s.kinds)
CT = next(s for s in lic.SOURCES if s.state == "CT")
# Recorded from data.colorado.gov 7s5z-vewr on 2026-11-07 (names masked).
CO_ARC = {"lastname": "H***", "firstname": "R***", "licensetype": "ARC",
          "licensenumber": "401416", "licenseexpirationdate": "2027-10-31T00:00:00.000",
          "licensestatusdescription": "Active"}  # fmt: skip


async def test_architects_and_engineers_are_checked_as_their_own_kind(client):
    with respx.mock as router:
        route = router.get(CO_DESIGN.url).respond(json=[CO_ARC])
        r = await lic.check(client, "CO", "architect", "401416", [], TODAY)
    assert r.status == "verified" and r.kind == "architect" and r.expires == "2027-10-31"
    assert "licensetype = 'ARC'" in route.calls[0].request.url.params["$where"]
    with respx.mock as router:
        route = router.get(CO_DESIGN.url).respond(json=[])
        r = await lic.check(client, "CO", "engineer", "401416", [], TODAY)
    assert r.status == "not_found"
    assert "licensetype = 'PE'" in route.calls[0].request.url.params["$where"]
    cov = lic.covered()
    assert set(cov["architect"]) == {"CA", "CO", "CT", "DE", "FL", "IL", "MI", "NJ", "TX", "VA"}
    assert set(cov["engineer"]) == {"CA", "CO", "CT", "IL", "MI", "NJ", "TX", "VA"}
    assert cov["designer"] == []
    assert "VT" in cov["builder"]
    # A building designer's title isn't licensed: nothing to check against.
    assert (await lic.check(client, "CO", "designer", "X123", [], TODAY)).status == "no_source"


async def test_a_number_counts_only_for_its_licence_type(client):
    """The CT, CO, DE and IL datasets hold every licence (nurses, notaries): each kind asks
    only for its own types, so a nurse's number doesn't verify a builder."""
    with respx.mock as router:
        route = router.get(CT.url).respond(json=[])
        r = await lic.check(client, "CT", "builder", "100622", [], TODAY)
    where = route.calls[0].request.url.params["$where"]
    assert r.status == "not_found" and "'HIC'" in where and "'NHC'" in where
    for s in lic.SOURCES:
        if s.state in ("CT", "CO", "DE", "IL"):
            assert all(s.where.get(k) for k in s.kinds if k != "agent" or s.state != "CO"), s


def test_an_architects_profile_is_checked_as_an_architect(api):
    api.post("/auth/signup", json={"email": "a@example.com", "password": "correct horse battery",
                                   "name": "Rae H", "role": "designer"})  # fmt: skip
    with respx.mock as router:
        router.get(CO_DESIGN.url).respond(json=[CO_ARC])
        r = api.put("/me", json={"designer": {"discipline": "architect", "licence": "401416",
                                              "licence_state": "CO"}})  # fmt: skip
    chk = r.json()["designer"]["licence_check"]
    assert chk["status"] == "verified" and chk["kind"] == "architect"
    assert chk["source"] == CO_DESIGN.name


async def test_texas_trades_only(client):
    """TDLR's dataset also holds cosmetologists and tow trucks: only trades count for builders,
    and apprentices don't (found 2026-11-07)."""
    tx = next(s for s in lic.SOURCES if s.state == "TX" and "builder" in s.kinds)
    with respx.mock as router:
        route = router.get(tx.url).respond(json=[])
        await lic.check(client, "TX", "builder", "999982", [], TODAY)
    where = route.calls[0].request.url.params["$where"]
    assert "'Electrical Contractor'" in where and "'Water Well Driller/Pump Installer'" in where
    assert "Cosmetology" not in where and "Apprentice" not in where
    co = next(s for s in lic.SOURCES if s.state == "CO" and "builder" in s.kinds)
    assert "'APE'" not in co.where["builder"] and "'EC'" in co.where["builder"]


# Recorded from data.vermont.gov cy8e-89cz on 2026-11-07 (trimmed: names masked, address dropped).
VT = next(s for s in lic.SOURCES if s.state == "VT")
VT_EJ = {"last_name": "W***", "first_name": "B***", "license_number": "EJ-09138",
         "license_exp_date": "2029-10-31T00:00:00.000", "type_desc": "Electrician",
         "level_desc": "Journeyman"}  # fmt: skip
VT_GB = {"last_name": "I***", "first_name": "B***", "license_number": "GB-04512 (G)",
         "license_exp_date": "2025-01-31T00:00:00.000", "type_desc": "Gas Installer",
         "level_desc": "Propane/Natural"}  # fmt: skip


async def test_vermont_trades(client):
    """Vermont's list is active licences only; trades count, inspectors don't, and a number
    may carry endorsements on the record ("GB-04512 (G)")."""
    with respx.mock as router:
        route = router.get(VT.url).respond(json=[VT_EJ])
        r = await lic.check(client, "VT", "builder", "EJ 9138", ["Bo W"], TODAY)
    assert (r.status, r.expires, r.source, r.number) == ("verified", "2029-10-31", VT.name,
                                                         "EJ 9138")  # fmt: skip
    where = route.calls[0].request.url.params["$where"]
    assert "'EJ-09138'" in where and "upper(license_number) like 'EJ-09138 (%'" in where
    assert "type_desc in('Electrician','Plumber','Gas Installer','Oil Installer'," in where
    assert "level_desc != 'Inspector'" in where and "TQP" not in where
    # As printed, endorsements and all; listed but past its expiry date: not verified.
    with respx.mock as router:
        route = router.get(VT.url).respond(json=[VT_GB])
        r = await lic.check(client, "VT", "builder", "GB-04512 (G)", [], TODAY)
    assert r.status == "inactive" and r.expires == "2025-01-31" and r.number == "GB-04512 (G)"
    assert "like 'GB-04512 (%'" in route.calls[0].request.url.params["$where"]
    with respx.mock as router:
        router.get(VT.url).respond(json=[])
        r = await lic.check(client, "VT", "builder", "BI-00744", [], TODAY)
    assert r.status == "not_found" and "active licences only" in r.note


# Texas architects and engineers: whole rosters, downloaded by pipeline/fetch_licence_rosters.py
# into the data dir; the fixture roster below is written by that script's own writer.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "pipeline"))
import fetch_licence_rosters as rosters  # noqa: E402

ARC = {"number": "26228", "type": "Architect", "status": "Active", "expires": "2027-01-31",
       "name": "Rae A Bee"}  # fmt: skip
PES = [
    {"number": "120104", "type": "PE", "status": "ACT", "expires": "2027-07-31", "name": "Al Tee"},
    {"number": "12638", "type": "PE", "status": "INACTIVE", "expires": "2027-07-31", "name": "L K"},
    {"number": "55555", "type": "PE", "status": "ACT", "expires": "2026-06-30", "name": "Ex Pyre"},
]


def _build(folder: Path, which=("arc", "pe")) -> None:
    path = folder / lic.ROSTER_FILE
    if "arc" in which:
        rosters.write(path, "tx_tbae_architect", [ARC], "2026-11-07", rosters.TBAE_URL)
    if "pe" in which:
        rosters.write(path, "tx_tbpels_pe", PES, "2026-11-06", rosters.TBPELS_URL)


async def test_texas_architects_and_engineers_from_the_local_rosters(client, tmp_path):
    assert rosters.FILE == lic.ROSTER_FILE and {r.key for r in lic.ROSTERS} == set(rosters.ROSTERS)
    _build(tmp_path)
    with respx.mock:  # no network: any request would fail the test
        a = await lic.check(client, "TX", "architect", "026228", ["Rae Bee"], TODAY, tmp_path)
        pe = await lic.check(client, "TX", "engineer", "PE 120104", ["Someone"], TODAY, tmp_path)
        gone = await lic.check(client, "TX", "engineer", "12638", [], TODAY, tmp_path)
        old = await lic.check(client, "TX", "engineer", "55555", [], TODAY, tmp_path)
        none = await lic.check(client, "TX", "architect", "99999", [], TODAY, tmp_path)
        wrong = await lic.check(client, "TX", "architect", "120104", [], TODAY, tmp_path)
    assert (a.status, a.record_status, a.expires, a.name_matches) == (
        "verified", "Active", "2027-01-31", True)  # fmt: skip
    assert a.source == "Texas Board of Architectural Examiners" and a.source_date == "2026-11-07"
    assert a.source_url.startswith("https://indreg.tbae.texas.gov/")
    assert (pe.status, pe.record_status, pe.name_matches, pe.source_date) == (
        "verified", "ACT", False, "2026-11-06")  # fmt: skip
    assert "Professional Engineers" in pe.source and pe.source_url.startswith("https://pels.")
    assert gone.status == "inactive" and gone.record_status == "INACTIVE"
    assert old.status == "inactive" and old.expires == "2026-06-30"  # ACT, but expired
    assert none.status == "not_found" and "active licences only" in none.note
    # An engineer's number doesn't verify an architect.
    assert wrong.status == "not_found"


async def test_a_roster_not_built_yet_is_unknown_never_not_found(client, tmp_path):
    with respx.mock:
        r = await lic.check(client, "TX", "architect", "26228", [], TODAY, tmp_path)
    assert r.status == "unknown" and "fetch_licence_rosters.py" in r.note
    assert r.source == "Texas Board of Architectural Examiners"
    _build(tmp_path, which=("arc",))  # the file exists, but not the engineers' roster
    with respx.mock:
        r = await lic.check(client, "TX", "engineer", "120104", [], TODAY, tmp_path)
        a = await lic.check(client, "TX", "architect", "26228", [], TODAY, tmp_path)
    assert r.status == "unknown" and "fetch_licence_rosters.py" in r.note
    assert a.status == "verified"


# The other states' rosters, built from recorded and trimmed rows of their files
# (tests/fixtures/licence_rosters; names are placeholders) by the pipeline's own parsers.
FIX = Path(__file__).resolve().parent / "fixtures" / "licence_rosters"


def _rows(name, parse, *args):
    with rosters._text(FIX / name) as fh:
        return list(parse(fh, *args))


def _build_states(folder: Path) -> None:
    path = folder / lic.ROSTER_FILE
    va = _rows("va_2705a__crnt.txt", rosters.parse_va)
    rosters.write(path, "va_dpor_builder", va, "2026-11-02", rosters.VA_PAGE)
    agents = _rows("va_0225s_inact.txt", rosters.parse_va, "Inactive")
    rosters.write(path, "va_dpor_agent", agents, "2026-11-02", rosters.VA_PAGE)
    fl = _rows("fl_construction.csv", rosters.parse_fl, rosters.FL_CILB)
    rosters.write(path, "fl_dbpr_builder", fl, "2026-11-07", rosters.FL_PAGE)
    fl_re = _rows("fl_realestate.csv", rosters.parse_fl_realestate)
    rosters.write(path, "fl_dbpr_agent", fl_re, "2026-11-06", rosters.FL_PAGE)
    rosters.write(path, "mn_dli_builder", _rows("mn_export.csv", rosters.parse_mn), "2026-11-07",
                  rosters.MN_PAGE)  # fmt: skip
    pe = _rows("ca_dca_engineers.txt", rosters.parse_dca, rosters.dca_engineer)
    rosters.write(path, "ca_dca_engineer", pe, "2026-11-06", rosters.DCA_PAGE)
    rosters.write(path, "ca_cslb_builder", _rows("ca_cslb.csv", rosters.parse_cslb), "2026-11-07",
                  rosters.CSLB_PAGE)  # fmt: skip
    rosters.write(path, "az_adre_agent", _rows("az_adre.csv", rosters.parse_adre), "2026-11-07",
                  rosters.ADRE_PAGE)  # fmt: skip
    rosters.write(path, "al_gcb_builder", _rows("al_gcb.csv", rosters.parse_al), "2026-11-07",
                  rosters.AL_PAGE)  # fmt: skip
    nv = [{"number": "S36002", "type": "Salesperson", "status": None, "expires": "2027-06-30",
           "name": "A DOE"}]  # fmt: skip
    rosters.write(path, "nv_red_agent", nv, "2026-10-15", rosters.NV_PAGE)
    with rosters._text(FIX / "nj_individuals.txt") as fh:
        nj = [r for k, r in rosters.parse_nj(fh) if k == "nj_dca_engineer"]
    rosters.write(path, "nj_dca_engineer", nj, "2026-10-01", rosters.NJ_BOX)


async def test_more_states_from_their_rosters(client, tmp_path):
    assert {r.key for r in lic.ROSTERS} == set(rosters.ROSTERS)
    _build_states(tmp_path)

    async def chk(state, kind, number, names=()):
        return await lic.check(client, state, kind, number, list(names), TODAY, tmp_path)

    with respx.mock:  # no network
        va = await chk("VA", "builder", "2705-011199", ["Example Contracting"])
        va_agent = await chk("VA", "agent", "0225173660")
        fl = await chk("FL", "builder", "CRC 1118063")
        fl_old = await chk("FL", "builder", "CRCA18063")
        fl_off = await chk("FL", "builder", "CBC006261")
        fl_re = await chk("FL", "agent", "SL466634")
        mn = await chk("MN", "builder", "PM068235")
        mn_reg = await chk("MN", "builder", "RE755507")
        cslb = await chk("CA", "builder", "1000035")
        civil = await chk("CA", "engineer", "C 10056", ["Alex Smith"])
        az = await chk("AZ", "agent", "SA040043000")
        az_old = await chk("AZ", "agent", "SA523481000")
        al = await chk("AL", "builder", "53745")
        al_off = await chk("AL", "builder", "IA-46799")
        nv = await chk("NV", "agent", "S.0036002.LLC")
        nj = await chk("NJ", "engineer", "24GE01512700")
        nj_none = await chk("NJ", "engineer", "24GE09999900")
        va_arc = await chk("VA", "architect", "0401004770")
    assert (va.status, va.expires, va.name_matches, va.source_date) == (
        "verified", "2028-04-30", True, "2026-11-02")  # fmt: skip
    assert va.record_status == "active" and va.source_url == rosters.VA_PAGE
    assert va_agent.status == "inactive" and va_agent.record_status == "Inactive"
    assert fl.status == fl_old.status == "verified" and fl.record_status == "Current, Active"
    assert fl_off.status == "inactive" and fl_off.record_status == "Current, Inactive"
    assert fl_re.status == "inactive" and fl_re.record_status == "Invol Inactive, Inactive"
    assert mn.status == "verified" and mn.expires == "2026-12-31"
    assert mn_reg.status == "not_found"  # a registered unlicensed electrician isn't a builder
    assert cslb.status == "inactive" and cslb.record_status == "Contr Bond Susp"
    assert civil.status == "verified" and civil.name_matches is True
    assert az.status == "verified" and az_old.status == "inactive"
    assert al.status == "verified" and al.expires == "2026-12-31"  # extended
    assert al_off.status == "inactive" and al_off.record_status == "INACTIVE"
    assert nv.status == "verified" and nv.expires == "2027-06-30"
    assert nj.status == "verified" and nj.source_date == "2026-10-01"
    # New Jersey's lists may not hold every licence: a number not on them isn't "not found".
    assert nj_none.status == "unknown" and "may not hold every licence" in nj_none.note
    assert va_arc.status == "unknown" and "fetch_licence_rosters.py" in va_arc.note


def test_what_the_states_write_for_a_licence_in_force():
    for s in ("ACT", "Active", "CLEAR", "Issued", "Licensed", "Licensed NBA", "Current, Active",
              "Probation, Active", "Active - In Late Renewal"):  # fmt: skip
        assert lic.in_force(s), s
    for s in ("INACTIVE", "Current, Inactive", "Invol Inactive, Active", "Contr Bond Susp",
              "Delinquent", "Expired", "Voluntary Termination", "Terminated", "Eligible",
              "Disciplinary Limited", "RE-LICENSED"):  # fmt: skip
        assert not lic.in_force(s), s
    assert "PM68235" in lic.variants("PM068235") and "B46285" in lic.variants("B.0046285.LLC")


def test_a_shared_number_prefers_the_active_row_whose_name_matches():
    roster = next(r for r in lic.ROSTERS if r.key == "ca_dca_engineer")
    rows = [{"status": "Active", "expires": "2027-06-30", "name": "Pat Other"},
            {"status": "Active", "expires": "2026-12-31", "name": "Alex Smith"},
            {"status": "Delinquent", "expires": "2024-06-30", "name": "Alex Smith"}]  # fmt: skip
    got = lic.judge(roster, rows, ["Alex Smith"], TODAY)
    assert got["status"] == "verified" and got["expires"] == "2026-12-31" and got["name_matches"]
