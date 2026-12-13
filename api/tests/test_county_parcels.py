"""County parcel layers (app/county_parcels.py), each with its answer recorded live on 2026-10-26
(owner and mailing fields redacted)."""

import pytest
import respx

from app import county_parcels, parcels
from tests.conftest import fixture_json

# covers: (point, fixture, parcel id, assessor acres)
SAMPLES = {
    "Mohave County, AZ": ((35.35, -113.75), "county_az_mohave.json", "313-70-031", 37.98),
    "Cochise County, AZ": ((31.65, -109.6), "county_az_cochise.json", "40352017", 320.0),
    "Navajo County, AZ": ((34.6, -110.2), "county_az_navajo.json", "202-26-001", None),
    "Coconino County, AZ": ((35.25001, -112.0459), "county_az_coconino.json", "20310024E", None),
    "Apache County, AZ": ((34.92489, -109.45664), "county_az_apache.json", "206-06-104", None),
    "Nevada County, CA": ((39.35, -121.1), "county_ca_nevada.json", "060150075000", 94.16),
    "Humboldt County, CA": ((40.1, -123.8), "county_ca_humboldt.json", "223-061-051-000", 76.48),
    "Mendocino County, CA": ((39.7, -123.5), "county_ca_mendocino.json", "01446068", None),
    "Siskiyou County, CA": ((41.55, -122.4), "county_ca_siskiyou.json", "020-050-320", 857.2),
    "Placer County, CA": (
        (38.99574, -121.31097),
        "county_ca_placer.json",
        "020-012-014-000",
        39.69,
    ),
    "El Dorado County, CA": ((38.7, -120.6), "county_ca_eldorado.json", "077151008", 5.0),
    "Shasta County, CA": ((40.75, -122.05), "county_ca_shasta.json", "097-030-001", 23.0),
    "Josephine County, OR": ((42.22, -123.3), "county_or_josephine.json", "38053300000200", 240.0),
    "Klamath County, OR": (
        (42.60601, -121.76227),
        "county_or_klamath.json",
        "3408-021D0-02600",
        5.8,
    ),
    "Kenai Peninsula Borough, AK": (
        (60.0427, -151.62623),
        "county_ak_kenai.json",
        "15706374",
        8.51,
    ),
    "Fairbanks North Star Borough, AK": (
        (64.92184, -147.57971),
        "county_ak_fnsb.json",
        "384089",
        8.999,
    ),
    "Valencia County, NM": (
        (34.7, -106.62),
        "county_nm_valencia.json",
        "1016031264264001650",
        None,
    ),
    "Luna County, NM": ((32.00121, -107.49482), "county_nm_luna.json", "3036156306322", None),
    "Washoe County, NV": ((39.95, -119.95), "county_nv_washoe.json", "079-200-05", 120.0),
    "Pennington County, SD": ((44.0, -103.1), "county_sd_pennington.json", "3836100001", 640.0),
    "Marquette County, MI": (
        (46.43, -87.18),
        "county_mi_marquette.json",
        "52-02-033-001-00",
        640.0,
    ),
    "Bradford County, PA": ((41.8, -76.45), "county_pa_bradford.json", "3807300176000000", 98.38),
    "Union County, GA": ((34.86, -83.97), "county_ga_union.json", "086 008", 340.07),
    "Atkinson County, GA": ((31.25, -82.9), "county_ga_atkinson.json", "0054 005", 932.0),
    "Beckham County, OK": (
        (35.3, -99.6),
        "county_ok_beckham.json",
        "0000-35-010-023-0-001-00",
        299.78,
    ),
    "Jackson County, OR": ((42.5, -122.95), "county_or_jackson.json", "352W280000241", 9.12),
    "Deschutes County, OR": ((44.08, -121.03), "county_or_deschutes.json", "1714220001100", None),
    "Crook County, OR": ((44.33, -120.7), "county_or_crook.json", "1417000003200", 695.03),
    "Lane County, OR": ((43.83, -123.23), "county_or_lane.json", "2005130001501", 115.04),
    "Douglas County, OR": ((43.25, -123.4), "county_or_douglas.json", "27060300700", 87.73),
    "Coos County, OR": ((43.1, -124.05), "county_or_coos.json", "28S11W00TL0270000", 597.66),
    "Curry County, OR": ((42.57, -124.36), "county_or_curry.json", "3514-00-01100-00", None),
    "Lake County, OR": ((43.24, -120.65), "county_or_lake.json", "27S17E120002802", 5.0),
    "Harney County, OR": ((43.55, -119.1), "county_or_harney.json", "23S30E000001801", 312.54),
    "Malheur County, OR": ((43.9, -117.3), "county_or_malheur.json", "19S44E00901", 4423.24),
    "Wheeler County, OR": ((44.75, -120.2), "county_or_wheeler.json", "09210000-03200", 496.67),
    "Gilliam County, OR": ((45.4, -120.3), "county_or_gilliam.json", "02S20E0000-01400", 1680.0),
    "Union County, OR": ((45.35, -117.95), "county_or_union.json", "02S39E12600", 231.54),
    "Baker County, OR": ((44.87, -117.6), "county_or_baker.json", "08S42E02100", 267.2),
    "Linn County, OR": ((44.7, -122.8), "county_or_linn.json", "10S01W15 00400", 75.34),
    "Marion County, OR": ((44.98, -122.7), "county_or_marion.json", "071E090000100", 198.0),
    "Polk County, OR": (
        (44.88, -123.45),
        "county_or_polk.json",
        "2708.00S06.00W1700--000000600",
        239.19,
    ),
    "Yamhill County, OR": ((45.25, -123.3), "county_or_yamhill.json", "R4504 00900", 48.0),
    "Clackamas County, OR": ((45.12, -122.55), "county_or_clackamas.json", "52E22 01200", None),
    "Hood River County, OR": ((45.52, -121.6), "county_or_hood_river.json", "01N10E3202300", 58.47),
    "Wasco County, OR": ((45.45, -121.1), "county_or_wasco.json", "1S 14E 0 5000", None),
    "Morrow County, OR": ((45.4, -119.5), "county_or_morrow.json", "02S27E000001100", 874.18),
    "Tillamook County, OR": ((45.28, -123.8), "county_or_tillamook.json", "3S09280000804", None),
    "Clatsop County, OR": ((45.93, -123.5), "county_or_clatsop.json", "50712B000100", None),
    "Columbia County, OR": ((45.95, -123.0), "county_or_columbia.json", "5N3W 1A0 2200", 6.75),
    "Umatilla County, OR": ((45.55, -118.7), "county_or_umatilla.json", "1N33000005100", 73.3),
    "Sherman County, OR": ((45.4, -120.7), "county_or_sherman.json", "02S17E00003000", None),
    "Bollinger County, MO": (
        (37.317303, -90.118795),
        "county_mo_bollinger.json",
        "12-07.0-36-00.0-00-02.01000",
        174.01,
    ),
    "Taney County, MO": (
        (36.648775, -92.95657),
        "county_mo_taney.json",
        "11-9.0-29-000-000-011.000",
        70.19,
    ),
    "Iron County, MO": (
        (37.732995, -90.731038),
        "county_mo_iron.json",
        "01-4.1-20-00-00-000-002.0000",
        160.0,
    ),
    "Madison County, MO": (
        (37.600255, -90.1855),
        "county_mo_madison.json",
        "01-9.0-31-000-000-010.000",
        115.0,
    ),
    "Perry County, MO": (
        (37.799961, -89.988193),
        "county_mo_perry.json",
        "03-7.0-025-000-000-010.01000",
        100.0,
    ),
    "Scott County, MO": (
        (37.171343, -89.697159),
        "county_mo_scott.json",
        "036.014.00000000003.00",
        160.0,
    ),
    "St. Francois County, MO": (
        (37.804615, -90.619758),
        "county_mo_st_francois.json",
        "08902900000000101",
        None,
    ),
    "Newton County, MO": (
        (36.750336, -94.071632),
        "county_mo_newton.json",
        "24-8.0-33-000-000-005.000",
        73.69,
    ),
    "Jasper County, MO": (
        (37.340604, -94.13902),
        "county_mo_jasper.json",
        "01401700000001000",
        79.32,
    ),
    "Franklin County, MO": (
        (38.65944, -91.340836),
        "county_mo_franklin.json",
        "03-1-11.0-0-000-007.000",
        80.75,
    ),
    "Greene County, MO": ((37.410742, -93.105901), "county_mo_greene.json", "01-14-200-009", 78.0),
    "Boone County, MO": ((39.1, -92.25), "county_mo_boone.json", "0750022000050001", None),
    "Clay County, MO": ((39.29436, -94.520043), "county_mo_clay.json", "10702000101300", None),
    "Jefferson County, MO": (
        (38.08384, -90.477603),
        "county_mo_jefferson.json",
        "23502100000010",
        None,
    ),
    "Platte County, MO": (
        (39.493708, -94.83924),
        "county_mo_platte.json",
        "08-5.0-16-000-000-005.003",
        None,
    ),
    "St. Louis County, MO": (
        (38.552, -90.695),
        "county_mo_st_louis_county.json",
        "25X120106",
        5.76,
    ),
    "St. Charles County, MO": (
        (38.594903, -90.788649),
        "county_mo_st_charles.json",
        "1-0044-0059-00-0001.0000000",
        87.75,
    ),
    "Jackson County, MO": (
        (38.95, -94.15),
        "county_mo_jackson.json",
        "56-200-03-09-03-0-00-000",
        13.71,
    ),
    "Cape Girardeau County, MO": (
        (37.414141, -89.655658),
        "county_mo_cape_girardeau.json",
        "107033100017000000",
        20.9,
    ),
    "Washington County, MO": (
        (37.942611, -90.897018),
        "county_mo_washington.json",
        "18-1.0-011-000-000-004.00000",
        240.0,
    ),
    "Cole County, MO": (
        (38.503233, -92.280027),
        "county_mo_cole.json",
        "15-03-05-0000-000-005",
        None,
    ),
    "Buchanan County, MO": (
        (39.66037, -94.808173),
        "county_mo_buchanan.json",
        "11-5.0-22-000-000-001.002",
        11.3,
    ),
    "Callaway County, MO": (
        (38.835547, -91.923446),
        "county_mo_callaway.json",
        "13-05.0-22.0-00-000-005.000",
        67.9,
    ),
    "Christian County, MO": (
        (36.969739, -93.187614),
        "county_mo_christian.json",
        "180112000000003000",
        80.6,
    ),
    "Osage County, MO": (
        (38.464255, -91.859503),
        "county_mo_osage.json",
        "10-40-19-00-000-0004.00",
        209.52,
    ),
    "Saline County, MO": (
        (39.13584, -93.204164),
        "county_mo_saline.json",
        "03-17-20-10-00-000-010.000",
        4.5,
    ),
    "Warren County, MO": (
        (38.761902, -91.159306),
        "county_mo_warren.json",
        "10-08.0-0-00-002.000.000",
        168.79,
    ),
    "Mobile County, AL": ((31.07, -88.2), "parcels_al_mobile.json", "0803080000001.000", 330.9011),
    "Baldwin County, AL": (
        (30.5, -87.65),
        "parcels_al_baldwin.json",
        "05-48-08-27-0-000-007.000",
        None,
    ),
    "Madison County, AL": (
        (34.9, -86.45),
        "parcels_al_madison.json",
        "09-03-06-0-000-001.000",
        113.0,
    ),
    "Jackson County, AL": ((34.75, -86.0), "parcels_al_jackson.json", "2008280000011000", None),
    "Cullman County, AL": ((34.1, -86.95), "parcels_al_cullman.json", "2102100001011000", None),
    "DeKalb County, AL": (
        (34.55, -85.65),
        "parcels_al_dekalb.json",
        "14 01 01 0 000 004.000",
        113.0,
    ),
    "Lauderdale County, AL": (
        (34.92, -87.75),
        "parcels_al_lauderdale.json",
        "0607360000016002",
        71.8,
    ),
    "Limestone County, AL": (
        (34.85, -87.05),
        "parcels_al_limestone.json",
        "06 05 22 0 004 014.002",
        None,
    ),
    "York County, SC": ((34.85, -81.35), "parcels_sc_york.json", "2150000003", 85.81),
    "Lancaster County, SC": ((34.6, -80.7), "parcels_sc_lancaster.json", "0132-00-008.00", 104.8),
    "Orangeburg County, SC": (
        (33.4, -80.95),
        "parcels_sc_orangeburg.json",
        "0128-00-08-031.000",
        None,
    ),
    "Horry County, SC": ((34.0, -79.1), "parcels_sc_horry.json", "23200000002", 26.4),
    "Spartanburg County, SC": (
        (35.12, -82.1),
        "parcels_sc_spartanburg.json",
        "1-22-00-077.02",
        323.718,
    ),
    "Anderson County, SC": ((34.4, -82.55), "parcels_sc_anderson.json", "2070003003", 58.9),
    "Adams County, IL": ((39.95, -91.1), "parcels_il_adams.json", "130033000000", 160.0),
    "Macon County, IL": ((39.95, -88.8), "parcels_il_macon.json", "09-07-100-003", 64.51),
    "Randolph County, IL": ((38.05, -89.8), "parcels_il_randolph.json", "0604701300", 24.29),
    "Bond County, IL": ((38.885924, -89.436592), "parcels_il_bond.json", "051016201001", 17.96),
    "Brown County, IL": ((39.962069, -90.75031), "parcels_il_brown.json", "0521300004", 80.0),
    "Bureau County, IL": (
        (41.401304, -89.528377),
        "parcels_il_bureau.json",
        "15-01-300-005",
        75.59,
    ),
    "Christian County, IL": (
        (39.545524, -89.279593),
        "parcels_il_christian.json",
        "17-13-26-305-003-00",
        8.67,
    ),
    "Cumberland County, IL": (
        (39.273121, -88.240619),
        "parcels_il_cumberland.json",
        "08-30-403-011",
        0.262,
    ),
    "DeKalb County, IL": ((41.894615, -88.768925), "parcels_il_dekalb.json", "0834300064", 12.21),
    "Douglas County, IL": (
        (39.766078, -88.222867),
        "parcels_il_douglas.json",
        "09-09-08-200-001",
        40.0,
    ),
    "Edgar County, IL": (
        (39.679037, -87.74711),
        "parcels_il_edgar.json",
        "09-13-09-400-001",
        160.0,
    ),
    "Edwards County, IL": (
        (38.417095, -88.047941),
        "parcels_il_edwards.json",
        "07-24-400-009",
        39.25,
    ),
    "Effingham County, IL": (
        (39.047944, -88.592849),
        "parcels_il_effingham.json",
        "09-13-300-008",
        125.87,
    ),
    "Ford County, IL": ((40.596539, -88.224588), "parcels_il_ford.json", "050730300001", 128.58),
    "Franklin County, IL": (
        (38.021852, -88.896321),
        "parcels_il_franklin.json",
        "08-08-200-001",
        48.0,
    ),
    "Fulton County, IL": (
        (40.46524, -90.202269),
        "parcels_il_fulton.json",
        "13-13-31-200-001",
        152.32,
    ),
    "Grundy County, IL": ((41.29241, -88.401055), "parcels_il_grundy.json", "0534400005", 77.84),
    "Hamilton County, IL": (
        (38.081536, -88.538697),
        "parcels_il_hamilton.json",
        "08-22-100-001",
        6.0,
    ),
    "Iroquois County, IL": (
        (40.748866, -87.833601),
        "parcels_il_iroquois.json",
        "25-09-100-013",
        25.0,
    ),
    "Jackson County, IL": (
        (37.816096, -89.351212),
        "parcels_il_jackson.json",
        "09-20-100-009",
        5.02,
    ),
    "Jasper County, IL": (
        (39.004886, -88.150724),
        "parcels_il_jasper.json",
        "90-08-31-100-005",
        32.0,
    ),
    "Jersey County, IL": ((39.080194, -90.361385), "parcels_il_jersey.json", "05-006-002-00", 80.0),
    "Kankakee County, IL": (
        (41.139511, -87.891116),
        "parcels_il_kankakee.json",
        "07-09-30-300-010",
        54.91,
    ),
    "LaSalle County, IL": (
        (41.373341, -88.855931),
        "parcels_il_lasalle.json",
        "13-34-401-000",
        133.76,
    ),
    "Lawrence County, IL": (
        (38.71897, -87.730241),
        "parcels_il_lawrence.json",
        "06-000-587-00",
        40.0,
    ),
    "Logan County, IL": ((40.129166, -89.365297), "parcels_il_logan.json", "07-006-007-00", 115.86),
    "Macoupin County, IL": (
        (39.265914, -89.92633),
        "parcels_il_macoupin.json",
        "18-000-491-00",
        30.0,
    ),
    "McLean County, IL": (
        (40.494559, -88.844539),
        "parcels_il_mclean.json",
        "15-35-300-001",
        312.18,
    ),
    "Morgan County, IL": ((39.71767, -90.205081), "parcels_il_morgan.json", "09-27-100-008", 47.5),
    "Putnam County, IL": ((41.19881, -89.298444), "parcels_il_putnam.json", "0125179000", 17.09),
    "Rock Island County, IL": (
        (41.43842, -90.542125),
        "parcels_il_rock_island.json",
        "1730100032",
        57.7,
    ),
    "Shelby County, IL": (
        (39.384916, -88.798865),
        "parcels_il_shelby.json",
        "2013-19-00-100-002",
        321.0,
    ),
    "St. Clair County, IL": (
        (38.512393, -90.159993),
        "parcels_il_st_clair.json",
        "06-25.0-100-005",
        None,  # its acreage is computed from the outline
    ),
    "Tazewell County, IL": (
        (40.508074, -89.51626),
        "parcels_il_tazewell.json",
        "11-11-26-200-005",
        20.0,
    ),
    "Vermilion County, IL": (
        (40.186755, -87.726778),
        "parcels_il_vermilion.json",
        "17-21-602-004",
        232.65,
    ),
    "Wabash County, IL": (
        (38.445821, -87.839167),
        "parcels_il_wabash.json",
        "10-10-200-002",
        120.0,
    ),
    "Warren County, IL": ((40.850441, -90.620223), "parcels_il_warren.json", "801600700", 83.97),
    "Wayne County, IL": ((38.431857, -88.43243), "parcels_il_wayne.json", "14-16-023-016", 37.0),
    "Woodbury County, IA": ((42.45, -95.95), "parcels_ia_woodbury.json", "884410400001", 40.0),
    "Pottawattamie County, IA": (
        (41.35, -95.55),
        "parcels_ia_pottawattamie.json",
        "764127300005",
        39.24,
    ),
    "Johnson County, IA": ((41.8, -91.45), "parcels_ia_johnson.json", "0129126001", 38.0),
    "Grundy County, IA": ((42.33, -92.6), "parcels_ia_grundy.json", "871521451022", 7.88),
    "Story County, IA": ((42.1, -93.55), "parcels_ia_story.json", "0608200300", None),
    "Lee County, IA": ((40.7, -91.4), "parcels_ia_lee.json", "0811400017", None),
    "Douglas County, KS": (
        (38.8, -95.3),
        "parcels_ks_douglas.json",
        "023-168-28-0-00-00-005.01-0",
        None,
    ),
    "Dickinson County, KS": (
        (38.95, -97.1),
        "parcels_ks_dickinson.json",
        "021-102-04-0-00-00-006.00-0",
        149.44,
    ),
    "Comanche County, KS": (
        (37.23, -99.25),
        "parcels_ks_comanche.json",
        "0170872600000001000",
        517.6,
    ),
    "Elk County, KS": ((37.45, -96.25), "parcels_ks_elk.json", "0251530700000004000", 240.8),
    "Geary County, KS": ((38.95, -96.7), "parcels_ks_geary.json", "0311530600000003000", 225.0),
    "Franklin County, KS": (
        (38.55, -95.2),
        "parcels_ks_franklin.json",
        "030-128-28-0-00-00-001.03-0",
        95.7,
    ),
    "Chautauqua County, KS": (
        (37.154259, -96.245396),
        "parcels_ks_chautauqua.json",
        "0101093000000003000",
        270.6,
    ),
    "Gray County, KS": (
        (37.744513, -100.451715),
        "parcels_ks_gray.json",
        "0351173600000002000",
        157.1,
    ),
    "Cheyenne County, KS": (
        (39.789901, -101.727317),
        "parcels_ks_cheyenne.json",
        "0121541700000003000",
        None,
    ),
    "Rawlins County, KS": (
        (39.786198, -101.076738),
        "parcels_ks_rawlins.json",
        "0771661300000001000",
        None,
    ),
    "Sherman County, KS": (
        (39.381352, -101.689859),
        "parcels_ks_sherman.json",
        "0911530500000001000",
        None,
    ),
    "Thomas County, KS": (
        (39.357678, -101.093755),
        "parcels_ks_thomas.json",
        "0971651500000001000",
        None,
    ),
    "Fayette County, KY": ((38.15, -84.46), "parcels_ky_fayette.json", "38308540", 77.66),
    "Scott County, KY": ((38.36, -84.62), "parcels_ky_scott.json", "101-00-007.000", 6.5),
    "Simpson County, KY": ((36.68, -86.55), "parcels_ky_simpson.json", "043-00-00-008.01", None),
    "McCracken County, KY": ((37.02, -88.78), "parcels_ky_mccracken.json", "047-00-00-049", 27.21),
    "Webster County, KY": ((37.52, -87.68), "parcels_ky_webster.json", "051-020-001", None),
    "Calcasieu Parish, LA": (
        (30.35, -93.4),
        "parcels_la_calcasieu.json",
        "210810-0000-340-0001",
        None,
    ),
    "East Baton Rouge Parish, LA": (
        (30.6, -91.1),
        "parcels_la_east_baton_rouge.json",
        "012-9030-4",
        21.95,
    ),
    "Acadia Parish, LA": ((30.3, -92.45), "parcels_la_acadia.json", "0400254800", 158.74),
    "St. Landry Parish, LA": ((30.6, -92.0), "parcels_la_st_landry.json", "0500663000B", 197.79),
    "St. James Parish, LA": ((29.99, -90.72), "parcels_la_st_james.json", "0600094400", 454.622),
    "South Kingstown, RI": ((41.495, -71.545), "parcels_ri_south_kingstown.json", "14:8", None),
    "Portsmouth, RI": ((41.55, -71.27), "parcels_ri_portsmouth.json", "60-26", 62.0),
    "West Greenwich, RI": ((41.63, -71.65), "parcels_ri_west_greenwich.json", "017-0001-00", None),
    "Narragansett, RI": ((41.43, -71.456), "parcels_ri_narragansett.json", "D-53", 0.69327),
    "Cranston, RI": ((41.77, -71.55), "parcels_ri_cranston.json", "32-8", 83.3),
}


def test_every_county_layer_has_a_recorded_answer():
    assert {s.covers for s in county_parcels.COUNTIES} == set(SAMPLES)
    assert all(s in parcels.SERVICES for s in county_parcels.COUNTIES + county_parcels.REGIONAL)
    # The regional layers come after the counties' own, so a county's layer answers first.
    order = parcels.SERVICES.index
    assert min(map(order, county_parcels.REGIONAL)) > max(map(order, county_parcels.COUNTIES))


@pytest.mark.parametrize("covers", SAMPLES)
@respx.mock
async def test_each_county_reads_its_parcel(client, tmp_path, covers):
    (lat, lon), fixture, pid, acres = SAMPLES[covers]
    here = parcels.services_at(lat, lon)
    svc = next(s for s in here if s.covers == covers)
    for other in here:  # neighbours whose boxes reach this point: nothing there
        respx.get(other.url).respond(json={"type": "FeatureCollection", "features": []})
    respx.get(svc.url).respond(json=fixture_json(fixture))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert (p.source, p.parcel_id, p.acres_assessor) == (svc.name, pid, acres)
    assert p.county == covers.split(" County")[0].split(" Borough")[0] or p.county in covers
    assert p.state == covers[-2:] and p.country == "US"
    assert "REDACTED" not in p.model_dump_json()


def test_units_and_blanks_read_as_unknown_not_zero():
    fnsb = next(s for s in county_parcels.COUNTIES if "Fairbanks" in s.covers)
    assert (
        fnsb.read({"LRM_GEOM_DOC_AREA": "8.999", "LRM_GEOM_DOC_UNITS": "acres"})["acres"] == 8.999
    )
    assert fnsb.read({"LRM_GEOM_DOC_AREA": "8.999", "LRM_GEOM_DOC_UNITS": None})["acres"] is None
    mendocino = next(s for s in county_parcels.COUNTIES if "Mendocino" in s.covers)
    assert mendocino.read({"ACRES": "0"})["acres"] is None
    washoe = next(s for s in county_parcels.COUNTIES if "Washoe" in s.covers)
    assert washoe.read({"SUBNAME": "Not Available"})["legal"] is None


# Layers spanning several counties: (point, fixture, county, parcel id, assessor acres).
REGIONAL_SAMPLES = [
    ((44.60, -121.20), "county_or_jefferson.json", "Jefferson", "1113200000200", None),
    ((44.62, -123.82), "county_or_lincoln.json", "Lincoln", "11-09-00-00-03500-00", 197.4),
    ((44.43, -119.10), "county_or_grant.json", "Grant", "13S30E02500", 300.9),
    (
        (37.968527, -92.774431),
        "county_mo_camden.json",
        "Camden",
        "18-1.0-02.0-000.0-001-006.000",
        78.0,
    ),
    ((38.275627, -93.261378), "county_mo_benton.json", "Benton", "152004000002015000", 44.0),
    ((38.262022, -92.669219), "county_mo_miller.json", "Miller", "047035000000007000", 85.2),
    ((38.308971, -92.735591), "county_mo_morgan.json", "Morgan", "144018400001004000", 80.49),
    ((38.9106, -77.0420), "parcels_dc_statewide.json", "District of Columbia", "0136 0807", 0.128),
]


@pytest.mark.parametrize("sample", REGIONAL_SAMPLES, ids=lambda s: s[2])
@respx.mock
async def test_regional_layers_name_the_county_from_the_record(client, tmp_path, sample):
    (lat, lon), fixture, county, pid, acres = sample
    here = parcels.services_at(lat, lon)
    svc = next(s for s in here if s in county_parcels.REGIONAL)
    for other in here:  # no county layer of its own has a parcel here
        respx.get(other.url).respond(json={"type": "FeatureCollection", "features": []})
    respx.get(svc.url).respond(json=fixture_json(fixture))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert (p.source, p.county, p.parcel_id, p.acres_assessor) == (svc.name, county, pid, acres)
    assert p.state == svc.state


async def test_linn_county_is_asked_without_outsr(client):
    linn = next(s for s in county_parcels.COUNTIES if s.covers == "Linn County, OR")
    with respx.mock:
        route = respx.get(linn.url).respond(json=fixture_json("county_or_linn.json"))
        feats = await linn.query(client, linn, 44.70, -122.80, 0)
    assert feats and "outSR" not in route.calls.last.request.url.params
    assert route.calls.last.request.url.params["f"] == "geojson"


def test_oregon_township_and_range_read_with_directions():
    baker = next(s for s in county_parcels.COUNTIES if s.covers == "Baker County, OR")
    a = {"Town": 8, "TownDir": "S", "Range": 42, "RangeDir": "E", "SecNumber": 0, "Taxlot": "02100"}
    assert baker.read(a)["legal"] == "T8S R42E · taxlot 2100"
    a |= {"SecNumber": 12}
    assert baker.read(a)["legal"] == "T8S R42E S12 · taxlot 2100"
    assert baker.read({})["legal"] is None


def test_acres_written_in_text_and_names_after_slashes():
    assert county_parcels._acres_in("158.74 AC") == 158.74
    assert county_parcels._acres_in("21.95 ACRES, AS LOT B") == 21.95
    assert county_parcels._acres_in("S28, T17, R20E,  Acres 95.7, TR BEG") == 95.7
    assert county_parcels._acres_in("DUE WEST HWY") is None
    st_james = next(s for s in county_parcels.COUNTIES if s.covers == "St. James Parish, LA")
    got = st_james.read(
        {"Legal_desc": "12.5 ACRES BD. NORTH BY HWY.//////DOE JOHN", "Township_R": "T13S R17E"}
    )
    assert "DOE" not in got["legal"] and got["acres"] == 12.5


def test_roll_reader_takes_only_its_fields():
    read = county_parcels._roll(
        ("parcel_number", "pin"), ("gross_acres", "deed_acres"), "legal", zoning="zone"
    )
    a = {
        "parcel_number": " 05-10-16-201-001 ",
        "gross_acres": 0,  # the roll's 0 is unknown: the next acres field is tried
        "deed_acres": "17.96",
        "legal": "S16 T5 R3~PT E 1/2 NE.~   ~D 22-406",
        "zone": "AG-1",
        "owner1_name": "DOE JOHN",
    }
    assert read(a) == {
        "parcel_id": "05-10-16-201-001",
        "acres": 17.96,
        "legal": "S16 T5 R3 · PT E 1/2 NE. · D 22-406",
        "zoning": "AG-1",
        "record_url": None,
    }
    assert read({"pin": "0510"})["parcel_id"] == "0510"  # the second number field
    assert read({"gross_acres": "0", "deed_acres": None})["acres"] is None
    # Only a web link is taken as the record's page.
    linked = county_parcels._roll("PIN", url="link")
    assert linked({"link": r"o:\surveys\17-13-26.pdf"})["record_url"] is None
    assert linked({"link": "https://x.example/p/1"})["record_url"] == "https://x.example/p/1"


def test_kansas_shared_layers_name_the_county_from_its_code():
    # Elk's and Chautauqua's boxes meet along the county line, and both ask the same layer: the
    # record's own code names the county, whichever box asked.
    elk = next(s for s in county_parcels.COUNTIES if s.covers == "Elk County, KS")
    got = elk.read({"KSPID": "0101093000000003000", "CO_ABBR": "CQ", "ACRES": "270.6"})
    assert (got["county"], got["acres"]) == ("Chautauqua", 270.6)
    assert elk.read({"KSPID": "1", "CO_ABBR": "??"})["county"] == "Elk"
    # The northwest counties' layer has no appraiser's roll: acres unknown, never the outline's.
    thomas = next(s for s in county_parcels.COUNTIES if s.covers == "Thomas County, KS")
    got = thomas.read({"KSPID": "0971651500000001000", "CO_ABBR": "SH", "ACRES": "300"})
    assert (got["county"], got["acres"], got["legal"]) == ("Sherman", None, None)


# Owner, taxpayer, buyer, seller and mailing fields the layers added on 2026-11-07 carry
# (some under odd names: MAPNAME and PDF_NAME hold the owner's name in Missouri's assessor
# export, install_1_paid_by the payer's in Illinois's tax rolls).
OWNER_FIELDS = [
    "Main_Name", "Main_Addre", "NAME1", "NAME2", "CONAME1_AD", "CONAME1_ADDRESS", "ADDRESS1",
    "MAILTO_NAM", "MAILTO_N_1", "MAILTO_NAME", "MAILTO_ADD", "MAILTO_ADDRESS1", "MAILTO_CIT",
    "Owner1", "Owner2", "OwnerAddress1", "OwnerMailCity", "DEED_HIS", "Name", "OWNERNAME",
    "ADDRESS", "BUYER", "SELLER", "MAPNAME", "PDF_NAME", "PDFNAME", "name", "address1",
    "address2", "DEED_HOLDE", "DeedHold", "DEEDHOLDER", "Deed_Holde", "OWNER_NAME",
    "owner1_name", "owner1_nam", "owner1_add", "owner1_address1", "owner2_name", "mailto_name",
    "mailto_nam", "mailto_address1", "taxbill_name", "taxbill_addr1", "install_1_paid_by",
    "install_2_paid_by", "PrimaryName", "PrimaryAddress", "Owner", "OwnerName", "OwnerAddress",
    "MailToAddress", "TaxBillMailedTo", "MailingAddress", "MailingAddress1", "Owner1Name",
    "Owner2Name", "Grantor", "Grantee", "Taxpayer", "FirstOwnerName", "Name1", "Name2",
    "RECORD_NAME", "BillingName", "BillingAddress", "Billing_Name", "Owner_Name_1", "TAXNAME",
    "TaxADDRESS1", "last_name", "first_name", "OwnerAddressLine1", "SecondOwnerName",
    "GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.taxname",
    "GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.MailAddr1",
    "OWNER1", "PRIMARYOWNER", "PARTYADDRESS", "PROPERTYADDRESS",
]  # fmt: skip
NEW_MO = "Cape Girardeau,Washington,Cole,Buchanan,Callaway,Christian,Osage,Saline,Warren"
NEW_KS = "Chautauqua,Gray,Cheyenne,Rawlins,Sherman,Thomas"
ADDED_2026_11_07 = [
    c
    for c in SAMPLES
    if (c.endswith(", IL") and not c.startswith(("Adams ", "Macon ", "Randolph ")))
    or (c.endswith(", MO") and c.split(" County")[0] in NEW_MO.split(","))
    or (c.endswith(", KS") and c.split(" County")[0] in NEW_KS.split(","))
]
OWNER = "Jane Q Ownerperson"


def test_the_added_counties_are_all_sampled():
    assert len(ADDED_2026_11_07) == 9 + 35 + 6  # St. Clair IL added in round AH


@pytest.mark.parametrize("covers", ADDED_2026_11_07)
@respx.mock
async def test_owner_fields_never_come_back(client, tmp_path, covers):
    """Every owner-like field the new layers carry, filled in on the recorded parcel: none of
    it reaches the record (the readers take only the number, acres, legal and the like)."""
    (lat, lon), fixture, pid, _acres = SAMPLES[covers]
    answer = fixture_json(fixture)
    for feat in answer["features"]:
        feat["properties"] |= {f: f"{OWNER} {i}" for i, f in enumerate(OWNER_FIELDS)}
    here = parcels.services_at(lat, lon)
    svc = next(s for s in here if s.covers == covers)
    for other in here:
        respx.get(other.url).respond(json={"type": "FeatureCollection", "features": []})
    respx.get(svc.url).respond(json=answer)
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert p.parcel_id == pid
    assert "Ownerperson" not in p.model_dump_json()
