"""Polygons a parcel layer holds that aren't parcels (lakes, rights of way), and owner names
inside legal descriptions: neither is ever shown."""

import pytest

from app import parcels

MT = next(s for s in parcels.SERVICES if s.state == "MT")
NC = next(s for s in parcels.SERVICES if s.state == "NC")


def square(acres: float) -> dict:
    side = (acres * parcels.M2_PER_ACRE) ** 0.5 / 111_320
    ring = [[-114.1, 47.85], [-114.1 + side, 47.85], [-114.1 + side, 47.85 + side], [-114.1, 47.85]]
    return {"type": "Polygon", "coordinates": [[*ring, ring[0]]]}


@pytest.mark.parametrize(
    "props, acres, skipped",
    [
        ({"PARCELID": None, "CountyName": "Lake", "GISAcres": 88451.6}, 88_000, True),
        ({"PARCELID": "", "LegalDescriptionShort": "FLATHEAD LAKE"}, 3, True),
        ({"PARCELID": None, "LegalDescriptionShort": "ROAD RIGHT OF WAY"}, 2, True),
        ({"PARCELID": None, "LegalDescriptionShort": "S12, T25 N, R20 W"}, 40, False),
        ({"PARCELID": "15-3245-12-1-01-01-0000", "CountyName": "Lake"}, 5_000, False),
    ],
)
def test_unnumbered_water_and_roads_are_not_parcels(props, acres, skipped):
    feat = {"properties": props, "geometry": square(acres)}
    piece = parcels.pick_polygon(feat["geometry"])
    assert parcels.not_a_parcel(MT, feat, piece) is skipped


def test_montana_gis_acres_are_not_the_assessors():
    assert MT.read({"PARCELID": "1", "GISAcres": 88451.6})["acres"] is None
    assert MT.read({"PARCELID": "1", "TotalAcres": 20.0})["acres"] == 20.0


@pytest.mark.parametrize(
    "legal, shown",
    [
        ("87.538 A FROM ARTIE OWENS", "87.538 A FROM [name left out]"),
        (
            "1.2 AC FROM EDWARD &AMP; ROBERT LONG; PB 3 PG 4",
            "1.2 AC FROM [name left out]; PB 3 PG 4",
        ),
        ("N/F JONES, 3 AC", "N/F [name left out], 3 AC"),
        ("TRACT 2 ESTATE OF MARY K. SMITH 12-3", "TRACT 2 ESTATE OF [name left out] 12-3"),
        ("LOT 4 FROM THE POINT OF BEGINNING", "LOT 4 FROM THE POINT OF BEGINNING"),
        ("SW4 SEC 3 T25N R8W", "SW4 SEC 3 T25N R8W"),
    ],
)
def test_names_in_legal_descriptions_are_left_out(legal, shown):
    feat = {"properties": {"parno": "1234", "legdecfull": legal}, "geometry": square(5)}
    rec = parcels.record_from(NC, feat, parcels.pick_polygon(feat["geometry"]), 0)
    assert rec.legal == shown


@pytest.mark.parametrize(
    "legal, shown",
    [
        ("LOT 44-45 & 46 FROM ARTIE E WOODIE ET AL", "LOT 44-45 & 46 FROM [name left out]"),
        ("FROM ARTIE OWENS OFF RT 1568", "FROM [name left out] OFF RT 1568"),
        ("FROM JOHN AND MARY SMITH", "FROM [name left out]"),
        ("12 AC FROM SMITH N 45 E 100 FT", "12 AC FROM [name left out] N 45 E 100 FT"),
    ],
)
def test_initials_and_et_al_are_part_of_the_name_and_places_end_it(legal, shown):
    assert parcels.without_names(legal) == shown


def test_a_saved_parcel_record_never_keeps_a_name():
    from app.models import ParcelSource

    ps = ParcelSource(
        state="NC", legal="87.538 A FROM ARTIE OWENS", source="NC OneMap", retrieved_at="2026-10-31"
    )
    assert ps.legal == "87.538 A FROM [name left out]"


def test_a_road_number_after_a_name_stays():
    assert parcels.without_names("13.79 A FROM JANE DOE NCSR 1563 (CLIFTON ROAD)") == (
        "13.79 A FROM [name left out] NCSR 1563 (CLIFTON ROAD)"
    )
