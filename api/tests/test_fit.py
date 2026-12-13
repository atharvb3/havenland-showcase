"""Fit checks: each threshold edge, unknowns, and the endpoint."""

import copy

import pytest

from app import fit
from app.fit import (
    assess,
    flood,
    groundwater,
    growing_season,
    rainfall,
    road,
    septic,
    slope_mean,
    sun,
    wildfire,
)
from app.models import ParcelStats, SiteData
from app.soilmap import SoilMap, SoilRating, SoilUnit
from app.terrain import ParcelSlope

S = {"source": "test source", "retrieved_at": "2026-10-25T00:00:00+00:00"}


def site(**over) -> SiteData:
    base = {
        "site_id": None,
        "lat": 34.6,
        "lon": -112.4,
        "elevation_m": {**S, "value": 1500},
        "slope": {**S, "value": {"mean_deg": 4.4, "max_deg": 10, "pct_under_8deg": 89}},
        "soil": {
            **S,
            "value": [
                {
                    "map_unit": "Barkerville",
                    "component": "Barkerville",
                    "drainage": "Well drained",
                    "farmland_class": "Not prime farmland",
                    "hydrologic_group": "B",
                    "pct_of_map_unit": 90,
                }
            ],
        },
        "solar_10kw": {
            **S,
            "value": {
                "system_kw": 10,
                "annual_kwh": 18066,
                "monthly_kwh": [1500] * 12,
                "capacity_factor": 20.6,
            },
        },
        "climate_10yr": {
            **S,
            "value": {
                "tmin_c": 8,
                "tmax_c": 21,
                "precip_mm_yr": 318,
                "frost_days_yr": 76,
                "years": "2016-2025",
            },
        },
        "nearby": {
            **S,
            "value": {"road_km": 0.3, "road_name": "Hwy 89", "town": "Prescott", "town_km": 7},
        },
        "hazards": {
            **S,
            "value": {
                "flood_zone": "X",
                "flood_zone_subtype": "Area of minimal flood hazard",
                "in_sfha": False,
                "burn_probability": 0.0024,
            },
        },
        "groundwater": {
            **S,
            "value": {
                "radius_km": 10,
                "wells_with_levels": 3,
                "nearest": [
                    {
                        "id": "w1",
                        "distance_km": 0.8,
                        "depth_to_water_ft": 53,
                        "measured": "1982-03-04",
                    }
                ],
            },
        },
        "growing": {
            **S,
            "value": {
                "station": "Prescott Love Fld, AZ",
                "station_id": "USW00023184",
                "station_km": 10.7,
                "last_spring_frost": "04-20",
                "first_fall_frost": "10-27",
                "frost_free_days": 188,
                "hardiness_zone": "8a",
            },
        },
        "future": {**S, "value": None, "note": "not in these tests"},
        "wind": {**S, "value": None, "note": "not in these tests"},
        "seismic": {**S, "value": None, "note": "not in these tests"},
        "radon": {**S, "value": None, "note": "not in these tests"},
    }
    for key, value in over.items():
        base[key] = value
    return SiteData.model_validate(copy.deepcopy(base))


def test_the_granite_dells_site():
    report = assess(site())
    by_use = {u.use: u for u in report.uses}
    home = {c.id: c.status for c in by_use["homestead"].checks}
    assert home == {
        "slope": "pass",
        "flood": "pass",
        "wildfire": "watch",  # 0.24% a year
        "groundwater": "pass",
        "septic": "pass",
        "road": "pass",
        "buildable": "unknown",  # no parcel drawn
    }
    food = {c.id: c.status for c in by_use["food"].checks}
    assert food["rainfall"] == "watch" and food["farmland"] == "watch"
    assert by_use["solar"].checks[0].status == "pass"
    assert by_use["homestead"].passes == 5 and by_use["homestead"].watches == 1
    assert "rules of thumb" in report.note


@pytest.mark.parametrize(
    ("mean", "status"), [(8, "pass"), (8.01, "watch"), (15, "watch"), (15.5, "fail")]
)
def test_slope_edges(mean, status):
    d = site(slope={**S, "value": {"mean_deg": mean, "max_deg": 30, "pct_under_8deg": 10}})
    assert slope_mean(d).status == status


@pytest.mark.parametrize(
    ("zone", "subtype", "sfha", "status"),
    [
        ("AE", None, True, "fail"),
        ("VE", None, True, "fail"),
        ("X", "0.2 pct annual chance flood hazard", False, "watch"),
        ("X", "Area of minimal flood hazard", False, "pass"),
        ("D", None, False, "unknown"),
    ],
)
def test_flood_zones(zone, subtype, sfha, status):
    d = site(
        hazards={**S, "value": {"flood_zone": zone, "flood_zone_subtype": subtype, "in_sfha": sfha}}
    )
    assert flood(d).status == status


def test_wildfire_bands_and_zero():
    def at(p):
        return wildfire(site(hazards={**S, "value": {"burn_probability": p}})).status

    assert (at(0.0), at(0.0009), at(0.005), at(0.02)) == ("pass", "pass", "watch", "fail")


def test_groundwater_prefers_the_recent_reading():
    gw = {
        **S,
        "value": {
            "radius_km": 10,
            "wells_with_levels": 2,
            "nearest": [
                {"id": "old", "distance_km": 0.5, "depth_to_water_ft": 40, "measured": "1975-01-01"}
            ],
            "nearest_recent": {
                "id": "new",
                "distance_km": 3,
                "depth_to_water_ft": 450,
                "measured": "2024-05-02",
            },
        },
    }
    c = groundwater(site(groundwater=gw))
    assert c.status == "fail" and "2024-05-02" in c.value


def test_septic_soils():
    def soil(drainage, group, rating=None):
        return {
            **S,
            "value": [
                {
                    "map_unit": "m",
                    "component": "c",
                    "drainage": drainage,
                    "farmland_class": None,
                    "hydrologic_group": group,
                    "pct_of_map_unit": 80,
                    "septic_rating": rating,
                }
            ],
        }

    assert septic(site(soil=soil("Well drained", "B"))).status == "pass"
    assert septic(site(soil=soil("Excessively drained", "A"))).status == "watch"
    assert septic(site(soil=soil("Poorly drained", "C"))).status == "fail"
    assert septic(site(soil=soil("Well drained", "D"))).status == "fail"
    # NRCS's own rating wins over drainage: shallow rock can rule out a well-drained soil.
    rated = septic(site(soil=soil("Well drained", "B", "Very limited")))
    assert rated.status == "fail" and "very limited" in rated.value
    assert septic(site(soil=soil("Poorly drained", "D", "Not limited"))).status == "pass"
    assert septic(site(soil=soil(None, None, "Somewhat limited"))).status == "watch"


def test_missing_data_is_unknown_with_its_reason():
    missing = {**S, "value": None, "note": "Overpass was down"}
    c = road(site(nearby=missing))
    assert c.status == "unknown" and "Overpass was down" in c.value
    assert rainfall(site(climate_10yr=missing)).status == "unknown"
    assert sun(site(solar_10kw=missing)).status == "unknown"


def test_every_check_states_its_rule_and_source():
    for use in assess(site(), LOT, SLOPE).uses:
        for c in use.checks:
            assert c.rule and c.source, c.id
            if c.id not in ("parcel", "buildable"):
                assert c.source == "test source", c.id


SLOPE = ParcelSlope(
    area_m2=79577,
    shares=[0.8154, 0.1595, 0.0251, 0.0],
    buildable_m2=77580,
    mean_deg=5.68,
    cell_m=3,
    source="USGS 3DEP elevation (lidar where available, else 10 m)",
    retrieved_at="2026-10-25T10:35:50+00:00",
)


@pytest.mark.parametrize(
    ("acres", "home", "community"),
    [(19.17, "pass", "pass"), (3, "pass", "watch"), (0.5, "watch", "fail"), (0.1, "fail", "fail")],
)
def test_buildable_ground_by_area_under_15_degrees(acres, home, community):
    slope = SLOPE.model_copy(update={"buildable_m2": acres * 4046.8564224})
    lot = ParcelStats(area_m2=79577, acres=19.66, perimeter_m=1200, points=4, contains_site=True)
    by_use = {u.use: u for u in assess(site(), lot, slope).uses}
    check = lambda use: next(c for c in by_use[use].checks if c.id == "buildable")  # noqa: E731
    assert (check("homestead").status, check("community").status) == (home, community)
    assert "% of the parcel" in check("homestead").value
    assert "3DEP" in check("homestead").source


def test_buildable_ground_says_why_it_is_unknown():
    by_use = {u.use: u for u in assess(site(), LOT, "elevation unavailable: 3DEP 503").uses}
    c = next(c for c in by_use["homestead"].checks if c.id == "buildable")
    assert c.status == "unknown" and "3DEP 503" in c.value


LOT = ParcelStats(area_m2=20_234, acres=5.0, perimeter_m=600, points=4, contains_site=True)


def test_parcel_size_judges_the_drawn_boundary():
    report = {u.use: u for u in assess(site(), LOT).uses}
    food = next(c for c in report["food"].checks if c.id == "parcel")
    community = next(c for c in report["community"].checks if c.id == "parcel")
    assert (food.status, community.status) == ("pass", "watch")
    assert food.value == "about 5 acres" and "not a survey" in food.source
    # Homestead and solar don't judge size.
    assert not any(c.id == "parcel" for c in report["homestead"].checks)


def test_no_boundary_means_parcel_size_is_unknown():
    food = next(c for c in assess(site()).uses if c.use == "food")
    parcel = next(c for c in food.checks if c.id == "parcel")
    assert parcel.status == "unknown" and "draw the parcel" in parcel.value


@pytest.mark.parametrize(
    "days, status", [(150, "pass"), (149, "watch"), (110, "watch"), (90, "fail")]
)
def test_growing_season_bands(days, status):
    g = copy.deepcopy(site().growing.model_dump())
    g["value"]["frost_free_days"] = days
    check = growing_season(site(growing=g))
    assert check.status == status
    assert "Apr 20" in check.value and "Prescott Love Fld, AZ, 10.7 km" in check.value


def test_growing_season_unknown_without_a_station():
    check = growing_season(site(growing={**S, "value": None, "note": "No NOAA station"}))
    assert check.status == "unknown" and "No NOAA station" in check.value


def soils(*units):
    """A soil map with (septic rating, % of the parcel) per map unit."""

    def unit(i, rating, pct):
        ratings = {k: SoilRating() for k in ("septic", "dwelling", "road", "solar")}
        ratings["septic"] = SoilRating(rating=rating, reasons=["Slope"] if rating else [])
        return SoilUnit(
            mukey=str(i),
            symbol=f"U{i}",
            name="unit",
            farmland_class=None,
            component="c",
            pct_of_map_unit=80,
            drainage=None,
            hydrologic_group=None,
            ratings=ratings,
            parcel_pct=pct,
        )

    return SoilMap(
        box=(0, 0, 1, 1),
        units=[unit(i, r, p) for i, (r, p) in enumerate(units)],
        features={"type": "FeatureCollection", "features": []},
        retrieved_at="2026-10-25T00:00:00+00:00",
    )


@pytest.mark.parametrize(
    "units, status",
    [
        # LOT is 20,234 m²: 5% is about 1,012 m², room for a field and its replacement.
        ((("Not limited", 5), ("Very limited", 95)), "pass"),
        ((("Not limited", 4), ("Very limited", 96)), "fail"),
        ((("Not limited", 3), ("Somewhat limited", 3), ("Very limited", 94)), "watch"),
        ((("Very limited", 100),), "fail"),
        ((("Not rated", 100),), "unknown"),
        ((("Very limited", 100), ("Not limited", 0.0)), "fail"),  # only touches the parcel
    ],
)
def test_septic_over_the_whole_parcel(units, status):
    home = next(u for u in assess(site(), LOT, None, soils(*units)).uses if u.use == "homestead")
    check = next(c for c in home.checks if c.id == "septic")
    assert check.status == status
    assert check.value.startswith("Of the parcel:") and "over the drawn boundary" in check.source


def test_septic_reads_best_class_first_and_falls_back_without_shares():
    report = assess(site(), LOT, None, soils(("Very limited", 79), ("Somewhat limited", 21)))
    home = next(u for u in report.uses if u.use == "homestead")
    check = next(c for c in home.checks if c.id == "septic")
    assert check.value == (
        "Of the parcel: 21% somewhat limited, 79% very limited for septic fields (NRCS ratings)"
    )
    # A soil map without parcel shares leaves the point check in place.
    point = assess(site(), LOT, None, soils(("Very limited", None)))
    home = next(u for u in point.uses if u.use == "homestead")
    assert next(c for c in home.checks if c.id == "septic").status == "pass"


def test_buildable_ground_is_never_more_than_the_parcel():
    # 12598 Old Coach Rd: the slope grid counted 40,425 m² inside a 40,284 m² boundary.
    slope = SLOPE.model_copy(
        update={"area_m2": 40_425, "buildable_m2": 40_425, "shares": [1.0, 0.0, 0.0, 0.0]}
    )
    lot = ParcelStats(area_m2=40_284, acres=9.954, perimeter_m=1000, points=4, contains_site=True)
    home = next(u for u in assess(site(), lot, slope).uses if u.use == "homestead")
    check = next(c for c in home.checks if c.id == "buildable")
    assert check.value.startswith("about 9.95 acres")


def test_open_water_is_unknown_not_flat_buildable_ground():
    data = site().model_copy(
        update={
            "elevation_m": site().elevation_m.model_copy(update={"value": 0.0}),
            "soil": site().soil.model_copy(update={"value": []}),
        }
    )
    statuses = {c.id: c.status for u in assess(data).uses for c in u.checks}
    assert statuses["slope"] == "unknown" and statuses["flat_share"] == "unknown"
    assert "pass" not in statuses.values()


def county(acres):
    from app.models import ParcelSource

    return ParcelSource(
        state="MT",
        source="Montana Cadastral Framework",
        retrieved_at="2026-10-26T00:00:00+00:00",
        acres_assessor=acres,
    )


def test_a_county_parcel_names_the_county_as_its_source():
    report = assess(site(), LOT, county=county(None))
    size = next(c for u in report.uses for c in u.checks if c.id == "parcel")
    assert "Montana Cadastral Framework" in size.source and "drawn" not in size.source


def test_the_assessors_acreage_is_the_size_judged():
    # 12598 Old Coach Rd: a 10-acre listing, 9.988 on the roll, 9.95 as mapped.
    lot = LOT.model_copy(update={"acres": 9.95})
    report = {u.use: u for u in assess(site(), lot, county=county(9.988)).uses}
    size = next(c for c in report["community"].checks if c.id == "parcel")
    assert size.value == "9.99 acres on the assessor's roll (9.95 mapped)"
    assert size.status == "pass"  # ten acres, to the tenth
    assert "assessor" in size.source


def test_every_check_that_isnt_a_pass_has_a_next_step():
    for data in (
        site(),
        site().model_copy(update={"soil": site().soil.model_copy(update={"value": None})}),
    ):
        for u in assess(data, LOT).uses:
            for c in u.checks:
                if c.status == "pass":
                    assert c.next_step is None, c.id
                else:
                    assert c.next_step, (c.id, c.status)


def test_a_septic_fail_says_to_ask_for_a_perc_test():
    check = fit.with_next_step(
        fit.Check(id="septic", label="Soil for a septic field", status="fail", value="", rule="")
    )
    assert "perc test" in check.next_step
