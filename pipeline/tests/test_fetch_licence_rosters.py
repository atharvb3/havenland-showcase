"""The roster parsers on tiny files laid out like the real ones: the Texas rosters (TBAE's xlsx
with shared strings, TBPELS's zipped CSV with a quoted multi-line employer), and recorded,
trimmed rows of the Virginia, Florida, Minnesota, California, Arizona, Alabama and New Jersey
files; names are placeholders. No network.

Run: api\\.venv\\Scripts\\python -m pytest pipeline\\tests
"""

import io
import sqlite3
import sys
import zipfile
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_licence_rosters as f  # noqa: E402

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
HEAD = ["Reg No", "Prefix", "First Name", "Last Name", "Middle Name", "Firm Name", "City",
        "State", "Lic. Status", "init lic date", "lic exp date"]  # fmt: skip
ROWS = [
    ["26228", "", "Rae", "Bee", "A", "Studio, PLLC", "McKinney", "TX", "Active", "Mar 20 2017",
     "Jan 31 2027"],
    ["026232", "Mr.", "Sam", "Dee", "D.", "Not Published", "Austin", "TX", "Active",
     "Jan 02 2001", "Jul 31 2027"],
]  # fmt: skip


def tiny_xlsx(head=HEAD, rows=ROWS) -> bytes:
    """TBAE's layout: every cell a shared string (t="s"), except one inline string."""
    strings: list[str] = []

    def cell(ref: str, v: str) -> str:
        if v == "Austin":  # one inline string, as other xlsx writers do
            return f'<c r="{ref}" t="inlineStr"><is><t>{v}</t></is></c>'
        strings.append(v)
        return f'<c r="{ref}" s="0" t="s"><v>{len(strings) - 1}</v></c>'

    xml_rows = []
    for i, r in enumerate([head, *rows], start=1):
        cells = "".join(cell(f"{chr(65 + j)}{i}", v) for j, v in enumerate(r))
        xml_rows.append(f'<row r="{i}">{cells}</row>')
    sheet = f'<worksheet xmlns="{MAIN}"><sheetData>{"".join(xml_rows)}</sheetData></worksheet>'
    sst = "".join(f"<si><t>{s}</t></si>" for s in strings)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml", f'<workbook xmlns="{MAIN}"/>')
        z.writestr("xl/worksheets/sheet1.xml", "﻿" + sheet)
        z.writestr("xl/sharedStrings.xml", f'<sst xmlns="{MAIN}">{sst}</sst>')
    return buf.getvalue()


PE_CSV = (
    "pe_number,last_name,first_name,middle_name,prefix,suffix,expire_date,date_granted,employer,"
    "branch1,branch2,branch3,Status\n"
    "12638,TEE,LU,K.,,,7/31/2027,4/18/1955,RETIRED,CIV,,,INACTIVE\n"
    '120104,DOE,JAN,,,JR.,7/31/2027,1/5/2015,"Servinsky Engineering &\nSons",CIV,,,ACT\n'
    ",,,,,,,,,,,,\n"
)


def tiny_zip(text: str = PE_CSV) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("pe_roster.csv", text.encode("utf-8"))
    return buf.getvalue()


def test_the_architects_roster_keeps_number_status_expiry_and_name_only():
    rows = f.parse_tbae(tiny_xlsx())
    assert rows == [
        {"number": "26228", "type": "Architect", "status": "Active", "expires": "2027-01-31",
         "name": "Rae A Bee"},
        {"number": "26232", "type": "Architect", "status": "Active", "expires": "2027-07-31",
         "name": "Sam D. Dee"},
    ]  # fmt: skip
    with pytest.raises(ValueError, match="columns changed"):
        f.parse_tbae(tiny_xlsx(head=["Reg No", "Name"], rows=[["1", "x"]]))


def test_the_engineers_roster_keeps_act_and_inactive():
    rows = f.parse_tbpels(tiny_zip())
    assert rows == [
        {"number": "12638", "type": "PE", "status": "INACTIVE", "expires": "2027-07-31",
         "name": "LU K. TEE"},
        {"number": "120104", "type": "PE", "status": "ACT", "expires": "2027-07-31",
         "name": "JAN DOE JR."},
    ]  # fmt: skip
    with pytest.raises(ValueError, match="columns changed"):
        f.parse_tbpels(tiny_zip("license,name\n1,x\n"))


def test_writing_one_roster_keeps_the_other(tmp_path):
    path = tmp_path / f.FILE
    f.write(path, "tx_tbae_architect", f.parse_tbae(tiny_xlsx()), "2026-11-07", f.TBAE_URL)
    f.write(path, "tx_tbpels_pe", f.parse_tbpels(tiny_zip()), "2026-11-06", f.TBPELS_URL)
    f.write(path, "tx_tbpels_pe", f.parse_tbpels(tiny_zip())[:1], "2026-11-08", f.TBPELS_URL)
    con = sqlite3.connect(path)
    counts = dict(con.execute("SELECT roster, count(*) FROM licences GROUP BY roster"))
    dates = dict(con.execute("SELECT roster, source_date FROM rosters"))
    con.close()
    assert counts == {"tx_tbae_architect": 2, "tx_tbpels_pe": 1}
    assert dates == {"tx_tbae_architect": "2026-11-07", "tx_tbpels_pe": "2026-11-08"}


def test_the_rosters_date():
    today = date(2026, 11, 7)
    s3 = httpx.Headers({"last-modified": "Sat, 07 Nov 2026 07:00:16 GMT"})
    assert f.source_date(s3, date(2026, 11, 9)) == "2026-11-07"
    assert f.source_date(httpx.Headers(), today) == "2026-11-07"
    assert f.norm_number(" 026228 ") == "26228" and f.norm_number("pe-1") == "PE1"
    assert (
        f.norm_number("PM068235") == "PM68235" and f.norm_number("13VH06940100") == "13VH06940100"
    )
    assert f.excel_date("46568") == "2027-06-30" and f.excel_date("6/30/2027", "%m/%d/%Y")


# The other states' files: recorded 2026-11-07 and trimmed to a few rows, names replaced by
# placeholders and addresses, phones and emails replaced (api/tests/fixtures/licence_rosters).
FIX = Path(__file__).resolve().parents[2] / "api" / "tests" / "fixtures" / "licence_rosters"


def _read(name: str):
    return f._text(FIX / name)


def _by_number(rows) -> dict:
    return {r["number"]: r for r in rows}


def test_virginia_lists():
    with _read("va_2705a__crnt.txt") as fh:
        rows = _by_number(f.parse_va(fh))
    assert rows["2705011199"] == {
        "number": "2705011199",
        "type": "A PLB GFC",
        "status": None,
        "expires": "2028-04-30",
        "name": "EXAMPLE CONTRACTING LLC",
    }
    # A row with a stray tab in its address is read from the end.
    assert rows["2705041747"]["expires"] == "2027-11-30"
    with _read("va_2719__crnt.txt") as fh:
        assert [r["number"] for r in f.parse_va(fh)] == ["2719000679"]  # the trainee left out
    with _read("va_0225s_inact.txt") as fh:
        (agent,) = f.parse_va(fh, "Inactive")
    assert (agent["number"], agent["status"], agent["type"]) == ("225173660", "Inactive", "SALP")
    with pytest.raises(ValueError, match="columns changed"):
        list(f.parse_va(io.StringIO("BOARD\tNAME\n1\tx\n")))


def test_florida_extracts():
    with _read("fl_construction.csv") as fh:
        rows = _by_number(f.parse_fl(fh, f.FL_CILB))
    # Qualified businesses and financially responsible officers aren't licences to build.
    assert set(rows) == {"CBC6261", "CRC1118063", "CRCA18063"}
    assert rows["CBC6261"]["status"] == "Current, Inactive"
    assert rows["CRC1118063"] == {
        "number": "CRC1118063",
        "type": "CRC",
        "status": "Current, Active",
        "expires": "2028-08-31",
        "name": "NOE, KIM EXAMPLE HOMES",
    }
    with _read("fl_lic02ai.csv") as fh:
        arc = list(f.parse_fl(fh, {"AR"}))  # interior designers left out
    assert [(r["number"], r["status"]) for r in arc] == [("AR7142", "Current, Inactive")]
    with _read("fl_realestate.csv") as fh:
        agents = _by_number(f.parse_fl_realestate(fh))
    assert agents["BK468849"]["status"] == "Current, Active"
    assert agents["BK468849"]["expires"] == "2027-09-30"
    assert agents["SL466634"]["status"] == "Invol Inactive, Inactive"


def test_minnesota_trades_only(tmp_path):
    path = tmp_path / "export.zip"
    with zipfile.ZipFile(path, "w") as z:
        z.write(FIX / "mn_export.csv", "LIC_SNAP_11_07_2026.csv")
    with f._zipped_csv(path) as fh:
        rows = _by_number(f.parse_mn(fh))
    # Registered unlicensed electricians are left out; expired licences are kept.
    assert set(rows) == {"PM49698", "PM68235", "BC139567"}
    assert rows["PM68235"]["status"] == "Issued" and rows["PM68235"]["expires"] == "2026-12-31"
    assert rows["PM49698"]["status"] == "Expired"
    assert rows["BC139567"]["type"] == "Residential Contractors: Residential Building Contractor"


def test_california_lists():
    with _read("ca_cslb.csv") as fh:
        cslb = _by_number(f.parse_cslb(fh))
    assert cslb["1000002"] == {"number": "1000002", "type": "C57", "status": "CLEAR",
                               "expires": "2027-01-31", "name": "EXAMPLE CONSTRUCTION"}  # fmt: skip
    assert cslb["1000035"]["status"] == "Contr Bond Susp"
    assert cslb["630405"]["status"] == "Inactive"  # inactivated in 1996, never reactivated
    with _read("ca_dre.csv") as fh:
        dre = list(f.parse_dre(fh))
    assert [r["number"] for r in dre] == ["54705", "129114"]  # the repeated row kept once
    assert dre[1]["status"] == "Licensed" and dre[1]["expires"] == "2030-03-17"
    assert dre[0]["status"] == "Licensed NBA" and dre[1]["name"] == "ALEX SMITH4"
    with _read("ca_dca_architects.txt") as fh:
        arc = list(f.parse_dca(fh, f.dca_architect))
    assert [(r["number"], r["type"], r["status"], r["expires"]) for r in arc] == [
        ("2950", "Architect", "Active", "2027-05-31")]  # fmt: skip
    with _read("ca_dca_engineers.txt") as fh:
        pe = list(f.parse_dca(fh, f.dca_engineer))
    assert [(r["number"], r["type"], r["status"]) for r in pe] == [
        ("10056", "Civil Engineer", "Active"),
        ("1798", "Electrical Engineer", "Delinquent"),
    ]


def test_arizona_and_alabama():
    with _read("az_adre.csv") as fh:
        az = _by_number(f.parse_adre(fh))
    assert set(az) == {"SA40043000", "SA523481000"}  # the cemetery broker left out
    assert az["SA40043000"]["status"] == "Active" and az["SA40043000"]["expires"] == "2028-10-31"
    assert az["SA523481000"]["status"] == "Terminated"
    with _read("al_gcb.csv") as fh:
        al = _by_number(f.parse_al(fh))
    assert set(al) == {"S53030", "53745", "IA46799", "56255"}
    assert al["53745"]["expires"] == "2026-12-31"  # extended past its 9/30/2026 expiry
    assert al["IA46799"]["status"] == "INACTIVE" and al["56255"]["status"] is None


NV_HEAD = ["License No", "Expiration Date", "First Issuance Date", "Name", "Company", "Address",
           "City", "State", "Zip Code", "County", "BLN - Business License Number",
           "VET - Veteran?"]  # fmt: skip
NV_ROWS = [
    ["S.0036002", "46568", "34864", "A DOE", "EXAMPLE REALTY", "1 MAIN ST", "LAS VEGAS", "NV",
     "89128", "Clark", "N/A", "No"],
    ["B.0046285.LLC", "46843", "36614", "B ROE", "EXAMPLE REALTY LLC", "1 MAIN ST", "LAS VEGAS",
     "NV", "89137", "Clark", "NV20031055549", "No"],
]  # fmt: skip
MI_HEAD = ["Last Name", "First Name", "Middle Name", "Suffix", "Facility Name", "Profession",
           "Type", "Specialities", "License No", "Status", "Issue Date", "Expiration", "Addr 1",
           "Addr 2", "Addr 3", "Addr City", "State", "Zip", "County", "Email"]  # fmt: skip
MI_ROWS = [
    ["DOE", "JANE", "", "", "", "Real Estate", "Salesperson", "", "6501456155", "Active", "45351",
     "46446", "1 MAIN ST", "", "", "LANSING", "MI", "48933", "Ingham", "x@example.com"],
    ["", "", "", "", "EXAMPLE REALTY", "Real Estate", "Branch Office", "", "6505000001", "Active",
     "45351", "46446", "1 MAIN ST", "", "", "LANSING", "MI", "48933", "Ingham", ""],
    ["ROE", "RAE", "", "", "", "Real Estate", "Salesperson", "", "6501000002", "Suspended",
     "45351", "46446", "1 MAIN ST", "", "", "LANSING", "MI", "48933", "Ingham", ""],
]  # fmt: skip


def test_nevada_and_michigan_spreadsheets():
    nv = list(f.parse_nv(tiny_xlsx(NV_HEAD, NV_ROWS), "Salesperson"))
    assert [(r["number"], r["expires"], r["status"]) for r in nv] == [
        ("S36002", "2027-06-30", None), ("B46285", "2028-03-31", None)]  # fmt: skip
    mi = list(f.parse_mi(tiny_xlsx(MI_HEAD, MI_ROWS), "Real Estate", f.MI_LISTS[0][4]))
    assert [(r["number"], r["status"], r["expires"], r["name"]) for r in mi] == [
        ("6501456155", "Active", "2027-02-28", "JANE DOE"),
        ("6501000002", "Suspended", "2027-02-28", "RAE ROE"),
    ]  # the branch office left out; fmt: skip
    with pytest.raises(ValueError, match="columns changed"):
        list(f.parse_mi(tiny_xlsx(["License No"], [["1"]]), "Real Estate", None))


def test_new_jersey_standard_files():
    with _read("nj_individuals.txt") as fh:
        ind = list(f.parse_nj(fh))
    # The apprentice and the engineer-in-training are left out.
    assert [(k, r["number"], r["expires"]) for k, r in ind] == [
        ("nj_dca_engineer", "24GE01512700", "2028-04-30"),
        ("nj_dca_builder", "36BI00060000", "2027-06-30")]  # fmt: skip
    assert ind[0][1]["name"] == "ALEX SMITH15" and ind[0][1]["status"] == "Active"
    with _read("nj_facilities.txt") as fh:
        fac = list(f.parse_nj(fh))
    assert [(k, r["number"], r["name"]) for k, r in fac] == [
        ("nj_dca_builder", "13VH06940100", "EXAMPLE HOME IMPROVEMENT LLC")]  # fmt: skip


# A public Box folder page, trimmed to the listing it embeds (recorded from DCA's folder).
BOX_HTML = (
    '<html><script>Box.postStreamData = {"/app-api/enduserapp/shared-item": {"itemID": 1},'
    ' "/app-api/enduserapp/shared-folder": {"pageCount": 1, "items": [{"typedID": '
    '"f_2573245135190", "type": "file", "name": "Architects_Data00.xls", "contentUpdated": '
    '1793923214}, {"typedID": "f_2573245437105", "type": "file", "name": '
    '"Architects_Counts.csv", "contentUpdated": 1793923211}]}};</script></html>'
)


def test_box_folder_listing():
    items = f.box_page(BOX_HTML)["items"]
    assert [i["name"] for i in items] == ["Architects_Data00.xls", "Architects_Counts.csv"]
    assert f.box_date(items[0]) == "2026-11-06"
    with pytest.raises(ValueError, match="Box folder page changed"):
        f.box_page("<html>sign in</html>")


def test_one_source_failing_keeps_its_old_rows_and_the_others_build(tmp_path, monkeypatch, capsys):
    path = tmp_path / f.FILE
    f.write(
        path,
        "ca_cslb_builder",
        [{"number": "1", "type": "B", "status": "CLEAR", "expires": None, "name": "OLD"}],
        "2026-11-01",
        "u",
    )

    def broken(get):
        yield "ca_cslb_builder", {"number": "2", "type": "B", "status": "CLEAR", "expires": None,
                                  "name": "NEW"}  # fmt: skip
        raise httpx.ReadTimeout("the board's server stopped")

    def fine(get):
        with _read("az_adre.csv") as fh:
            for r in f.parse_adre(fh):
                yield "az_adre_agent", r

    monkeypatch.setattr(
        f,
        "FETCHES",
        {
            "ca_cslb": f.Fetch(("ca_cslb_builder",), "u", broken),
            "az_adre": f.Fetch(("az_adre_agent",), "u", fine),
        },
    )
    monkeypatch.setattr(f, "ROSTERS", {"ca_cslb_builder": "ca_cslb", "az_adre_agent": "az_adre"})
    assert f.main(["--out", str(path), "--only", "ca_cslb,az_adre"]) == 1
    out = capsys.readouterr().out
    assert "ca_cslb: failed (ReadTimeout" in out and "az_adre_agent: 2 licences" in out
    con = sqlite3.connect(path)
    rows = dict(con.execute("SELECT roster, group_concat(name) FROM licences GROUP BY roster"))
    con.close()
    assert rows["ca_cslb_builder"] == "OLD"  # rolled back: the old roster kept whole
    assert "az_adre_agent" in rows
    # An empty roster is refused the same way.
    monkeypatch.setattr(f, "FETCHES", {"ca_cslb": f.Fetch(("ca_cslb_builder",), "u",
                                                          lambda get: iter(()))})  # fmt: skip
    assert f.main(["--out", str(path), "ca_cslb_builder"]) == 1
    assert "no licences for ca_cslb_builder" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        f.main(["--only", "xx_nowhere"])


def test_downloads_are_streamed_to_part_files_and_removed(tmp_path):
    import respx

    with respx.mock as router:
        router.get("https://example.org/list.csv").respond(
            content=b"a,b\n1,2\n", headers={"last-modified": "Mon, 02 Nov 2026 13:48:00 GMT"}
        )
        router.get("https://example.org/blocked").respond(
            text="<html>Just a moment...</html>", headers={"content-type": "text/html"}
        )
        with httpx.Client() as c:
            get = f.Getter(c, tmp_path, "test", date(2026, 11, 7))
            path = get.file("https://example.org/list.csv")
            assert path.name == "licence_test_0.part" and path.read_bytes() == b"a,b\n1,2\n"
            assert get.date() == "2026-11-02"
            with pytest.raises(ValueError, match="web page"):
                get.file("https://example.org/blocked")
            get.cleanup()
    assert not list(tmp_path.glob("*.part"))


def test_parsed_files_can_be_deleted_at_once(tmp_path):
    """Windows can't delete a file still open: every parser closes its zip, even one that stops
    early (the full run first failed on TBAE's xlsx, 2026-11-07)."""
    xlsx = tmp_path / "roster.xlsx"
    xlsx.write_bytes(tiny_xlsx())
    assert len(f.parse_tbae(xlsx)) == 2
    xlsx.unlink()
    xlsx.write_bytes(tiny_xlsx(NV_HEAD, NV_ROWS))
    assert next(iter(f.parse_nv(xlsx, "Broker")))["number"] == "S36002"  # stopped after one row
    f.Getter(None, tmp_path, "t", date(2026, 11, 7)).cleanup()  # collects the stopped parser
    xlsx.unlink()
    zipped = tmp_path / "roster.zip"
    zipped.write_bytes(tiny_zip())
    assert len(f.parse_tbpels(zipped)) == 2
    zipped.unlink()
