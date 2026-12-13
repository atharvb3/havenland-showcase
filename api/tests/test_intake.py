"""Reading listings and land documents for parcel numbers, acres, prices, addresses, county and
state, the legal description and township-range-section."""

from fastapi.testclient import TestClient

from app.intake import read_pdf, read_text
from app.main import create_app

LISTING = """21.81 Acres of Land for Sale in Prescott, AZ — $549,995
13655 N Pheasant Run, Prescott, AZ 86305. APN: 300-28-092C. Yavapai County. Zoned R1L-10A.
Seller financing available. HOA dues $120/month.
Legal description: Beginning at the NE corner; thence S 00°02'14" W 579.94 feet; thence
N 89°57'46" W 702.15 feet; thence N 00°02'14" E 579.94 feet; thence S 89°57'46" E 702.15 feet
to the point of beginning, containing 9.35 acres, more or less. Located in T15N R2W Sec 12."""


def test_reads_a_pasted_listing():
    r = read_text(LISTING)
    assert [p.value for p in r.parcel_numbers] == ["300-28-092C"]
    assert "APN: 300-28-092C" in r.parcel_numbers[0].context
    assert [a.value for a in r.acres] == ["21.81", "9.35"]
    assert [p.value for p in r.prices] == ["549995"]  # not the $120/month dues
    assert [a.value for a in r.addresses] == ["13655 N Pheasant Run, Prescott, AZ 86305"]
    assert (r.county, r.state) == ("Yavapai", "AZ")
    assert r.legal_description.startswith("Beginning at the NE corner")
    assert r.legal_description.endswith("containing 9.35 acres, more or less.")
    assert r.calls == 4
    assert [p.value for p in r.plss] == ["T15N R2W S12"]


def test_other_ways_of_writing_a_parcel_number_and_nothing_made_up():
    r = read_text(
        "Tax Parcel No. 06120906101010000 in Gallatin County, Montana. Parcel ID: unknown. "
        "PIN 41-12-300-004."
    )
    assert [p.value for p in r.parcel_numbers] == ["06120906101010000", "41-12-300-004"]
    assert (r.county, r.state) == ("Gallatin", "MT")
    empty = read_text("A lovely view and quiet neighbours.")
    assert (empty.parcel_numbers, empty.acres, empty.prices, empty.legal_description) == (
        [],
        [],
        [],
        None,
    )


def _pdf(lines: list[str]) -> bytes:
    """A one-page PDF with these lines of text (Helvetica), built by hand."""
    stream = (
        "BT /F1 11 Tf 50 750 Td 14 TL "
        + " ".join(
            "(" + ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ") '"
            for ln in lines
        )
        + " ET"
    )
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = b"%PDF-1.4\n"
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return out


def test_reads_a_pdf_and_says_when_it_is_a_scan():
    pdf = _pdf(["WARRANTY DEED", "APN 100-17-015G, Yavapai County, Arizona", "4.27 acres"])
    r = read_pdf(pdf)
    assert r.pages == 1 and r.note is None
    assert [p.value for p in r.parcel_numbers] == ["100-17-015G"]
    assert [a.value for a in r.acres] == ["4.27"]
    assert (r.county, r.state) == ("Yavapai", "AZ")
    blank = read_pdf(_pdf([]))
    assert "scan" in (blank.note or "")


def test_endpoints(settings):
    with TestClient(create_app(settings)) as api:
        t = api.post("/intake/text", json={"text": LISTING})
        assert t.status_code == 200 and t.json()["parcel_numbers"][0]["value"] == "300-28-092C"
        p = api.post(
            "/intake/pdf",
            content=_pdf(["APN 100-17-015G"]),
            headers={"content-type": "application/pdf"},
        )
        assert p.status_code == 200 and p.json()["parcel_numbers"][0]["value"] == "100-17-015G"
        bad = api.post("/intake/pdf", content=b"hello", headers={"content-type": "text/plain"})
        assert bad.status_code == 415
        broken = api.post(
            "/intake/pdf", content=b"%PDF-1.4 nonsense", headers={"content-type": "application/pdf"}
        )
        assert broken.status_code == 422


def test_more_parcel_number_labels():
    r = read_text(
        "Geocode: 46-1234-12-3-45-67-0000. Map/Taxlot 09S05E12-00-01000. Schedule # R0027773. "
        "SPAN 156-049-10321. Ten acres (parcel 27773) on a county road. Tax Lot 1200."
    )
    got = [p.value for p in r.parcel_numbers]
    for want in (
        "46-1234-12-3-45-67-0000",
        "09S05E12-00-01000",
        "R0027773",
        "156-049-10321",
        "27773",
        "1200",
    ):
        assert want in got


def test_township_range_and_section_in_any_order():
    r = read_text("Sec. 11, Twp. 25 N, Rge. 8 W. Also Section 4, Township 5 North, Range 41 East.")
    assert [p.value for p in r.plss] == ["T25N R8W S11", "T5N R41E S4"]
    assert [p.value for p in read_text("T15N R2W Sec 12").plss] == ["T15N R2W S12"]


def test_short_and_aliquot_legal_descriptions():
    assert read_text("Legal: N2SW4 of Section 12, T25N R8W\nPrice $40,000").legal_description == (
        "N2SW4 of Section 12, T25N R8W"
    )
    lots = read_text("40 acres. Lots 3 & 4 of Section 4, T5N R41E, Madison County, Idaho.")
    assert lots.legal_description.startswith("Lots 3 & 4 of Section 4")


def test_county_and_state_written_other_ways():
    assert (
        read_text("10 ac in Baxter Co., AR").county,
        read_text("10 ac in Baxter Co., AR").state,
    ) == ("Baxter", "AR")
    ashe = read_text("LAND IN ASHE COUNTY NC, 12 ACRES")
    assert (ashe.county, ashe.state) == ("Ashe", "NC")
    assert read_text("Wooded lot near Corinth, VT with a brook").state == "VT"
    # A county named for a state is not that state.
    assert read_text("Washington County, Arkansas").state == "AR"


def test_rates_and_down_payments_are_not_prices():
    r = read_text(
        "Price $49,000 ($7,000/ac). Owner financing: $2,500 down, $450/month. "
        "Down payment of $1,000. Or $42,000 cash."
    )
    assert [p.value for p in r.prices] == ["49000", "42000"]


def test_an_address_starts_at_its_house_number():
    r = read_text("Block 36 Lot 37. 3871 Moffat Rd, Bailey, CO 80421")
    assert [a.value for a in r.addresses] == ["3871 Moffat Rd, Bailey, CO 80421"]


def test_a_legal_line_stops_where_the_listing_goes_on():
    r = read_text(
        "Legal: The SW1/4 of Section 19, Township 1 North, Range 7 East, P.M.M. "
        "TBD Bridger Canyon Rd, Bozeman, MT 59715. $1,950,000. Elk, wildflowers and views."
    )
    assert r.legal_description == "The SW1/4 of Section 19, Township 1 North, Range 7 East, P.M.M."
    assert [a.value for a in r.addresses] == ["TBD Bridger Canyon Rd, Bozeman, MT 59715"]


def test_an_abbreviation_isnt_the_start_of_the_legal():
    r = read_text(
        "Land on State Highway No. 5 in the E 1/2 SE 1/4 NW 1/4 of Section 12, T18N R13W. "
        "Great views."
    )
    assert "State Highway No. 5 in the E 1/2 SE 1/4 NW 1/4 of Section 12" in r.legal_description
    assert "Great views" not in r.legal_description


def test_a_rural_road_address():
    r = read_text("12 acres at CR 675 (end of road), Mountain Home, AR 72653. Owner financing.")
    assert [a.value for a in r.addresses] == ["CR 675 (end of road), Mountain Home, AR 72653"]


def test_a_price_before_the_legal_in_the_same_sentence_is_left_out():
    r = read_text(
        "5 acres $45,000 Lying South of State Highway No. 5 in the E 1/2 SE 1/4 NW 1/4 of "
        "Section 5, T19N R13W, Baxter County, AR"
    )
    assert r.legal_description.startswith("Lying South of State Highway No. 5 in the E 1/2")
