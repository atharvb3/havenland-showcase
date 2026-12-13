"""Fit checks: how a site suits each intended use, as plain pass / watch / fail checks.

Every check compares one number from the site's data (with its source) to a threshold, and
says both. The thresholds are Havenland's rules of thumb for a first look, not codes or
standards, and the report says so; nothing is blended into an opaque score. A check whose data
is missing is "unknown", never a guess.
"""

from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel

from app.adapters.osm import FAR
from app.models import ParcelSource, ParcelStats, SiteData, Sourced
from app.parcel import SQM_PER_ACRE
from app.soilmap import SoilMap
from app.terrain import ParcelSlope

Status = Literal["pass", "watch", "fail", "unknown"]
Use = Literal["homestead", "food", "solar", "community"]

USE_TITLES: dict[Use, str] = {
    "homestead": "A home on the land",
    "food": "Growing food",
    "solar": "Solar power",
    "community": "Cabins or a small community",
}

RULES_NOTE = (
    "Thresholds are Havenland's rules of thumb for a first look, not building codes or "
    "lending standards. Every check names the number and the source it used."
)


class Check(BaseModel):
    id: str
    label: str
    status: Status
    value: str  # the site's number, in words
    rule: str  # the threshold it was judged against
    source: str | None = None
    next_step: str | None = None  # what to ask or do about a watch, fail or unknown


class UseFit(BaseModel):
    use: Use
    title: str
    checks: list[Check]
    passes: int
    watches: int
    fails: int
    unknowns: int


class FitReport(BaseModel):
    uses: list[UseFit]
    note: str = RULES_NOTE


def _band(v: float, good: float, ok: float, higher_is_better: bool) -> Status:
    if higher_is_better:
        return "pass" if v >= good else "watch" if v >= ok else "fail"
    return "pass" if v <= good else "watch" if v <= ok else "fail"


def _unknown(id_: str, label: str, rule: str, s: Sourced) -> Check:
    return Check(
        id=id_,
        label=label,
        status="unknown",
        value=f"unknown ({s.note or 'no data'})",
        rule=rule,
        source=s.source,
    )


def _g(v: float) -> str:
    return f"{v:,.2f}".rstrip("0").rstrip(".")


# --- the checks ---------------------------------------------------------------------------


def slope_mean(d: SiteData, good: float = 8, ok: float = 15) -> Check:
    rule = f"mean slope ≤ {good}° passes, ≤ {ok}° watch, steeper fails"
    s = d.slope
    if not s.value:
        return _unknown("slope", "Ground slope", rule, s)
    v = s.value.mean_deg
    return Check(
        id="slope",
        label="Ground slope",
        status=_band(v, good, ok, higher_is_better=False),
        value=f"{_g(v)}° mean (max {_g(s.value.max_deg)}°)",
        rule=rule,
        source=s.source,
    )


def flat_share(d: SiteData, good: float = 60, ok: float = 30) -> Check:
    rule = f"≥ {good:g}% of the area under 8° passes, ≥ {ok:g}% watch, less fails"
    s = d.slope
    if not s.value:
        return _unknown("flat_share", "Room to build", rule, s)
    v = s.value.pct_under_8deg
    return Check(
        id="flat_share",
        label="Room to build",
        status=_band(v, good, ok, higher_is_better=True),
        value=f"{_g(v)}% of the area is under 8°",
        rule=rule,
        source=s.source,
    )


def flood(d: SiteData) -> Check:
    rule = "outside FEMA's 100- and 500-year floodplains passes; 500-year watch; 100-year fails"
    s = d.hazards
    if not s.value or not s.value.flood_zone:
        return _unknown("flood", "Flood zone", rule, s)
    h = s.value
    zone = h.flood_zone
    if h.in_sfha or zone.startswith(("A", "V")):
        status, words = "fail", f"zone {zone}: in the 100-year floodplain"
    elif zone == "X" and h.flood_zone_subtype and "0.2" in h.flood_zone_subtype:
        status, words = "watch", f"zone {zone}: in the 500-year floodplain"
    elif zone == "X":
        status, words = "pass", f"zone {zone}: minimal mapped flood risk"
    else:
        status, words = "unknown", f"zone {zone}: flood risk not studied"
    return Check(
        id="flood", label="Flood zone", status=status, value=words, rule=rule, source=s.source
    )


def wildfire(d: SiteData) -> Check:
    rule = "annual burn probability < 0.1% passes, < 1% watch, higher fails"
    s = d.hazards
    if not s.value or s.value.burn_probability is None:
        return _unknown("wildfire", "Wildfire likelihood", rule, s)
    p = s.value.burn_probability * 100
    return Check(
        id="wildfire",
        label="Wildfire likelihood",
        status=_band(p, 0.1, 1.0, higher_is_better=False) if p > 0 else "pass",
        # The model gives 0 where the land cover doesn't burn (farmland, towns, water, rock);
        # nearby wildland can still burn.
        value=f"{_g(p)}% chance a year"
        + (
            " (land cover the model treats as non-burnable; check nearby wildland)"
            if p == 0
            else ""
        ),
        rule=rule,
        source=s.source,
    )


def groundwater(d: SiteData) -> Check:
    rule = "nearest well's water ≤ 150 ft down passes, ≤ 400 ft watch, deeper fails"
    s = d.groundwater
    if not s.value or not s.value.nearest:
        return _unknown("groundwater", "Depth to groundwater", rule, s)
    w = s.value.nearest_recent or s.value.nearest[0]
    return Check(
        id="groundwater",
        label="Depth to groundwater",
        status=_band(w.depth_to_water_ft, 150, 400, higher_is_better=False),
        value=(
            f"{_g(w.depth_to_water_ft)} ft at a well {_g(w.distance_km)} km away "
            f"(measured {w.measured})"
        ),
        rule=rule,
        source=s.source,
    )


DRAINS_WELL = {"well drained", "moderately well drained", "somewhat excessively drained"}
DRAINS_POORLY = {"poorly drained", "very poorly drained", "somewhat poorly drained"}


def septic(d: SiteData) -> Check:
    rule = (
        "NRCS's septic absorption field rating: not limited passes, somewhat limited watch, "
        "very limited fails (an engineered or alternative system may still work). Without a "
        "rating: well drained passes, excessively drained watch, poorly drained or group D fails"
    )
    s = d.soil
    if not s.value:
        return _unknown("septic", "Soil for a septic field", rule, s)
    main = max(s.value, key=lambda c: c.pct_of_map_unit or 0)
    drainage = (main.drainage or "").lower()
    group = (main.hydrologic_group or "").upper()
    rating = (main.septic_rating or "").lower()
    if rating in RATED:
        return Check(
            id="septic",
            label="Soil for a septic field",
            status=RATED[rating],
            value=(
                f"{main.component}: {rating} for septic fields "
                f"(NRCS rating; {drainage or 'drainage unknown'})"
            ),
            rule=rule,
            source=s.source,
        )
    if not drainage:
        return _unknown("septic", "Soil for a septic field", rule, s)
    if drainage in DRAINS_POORLY or group.startswith("D"):
        status = "fail"
    elif drainage in DRAINS_WELL:
        status = "pass"
    else:
        status = "watch"
    return Check(
        id="septic",
        label="Soil for a septic field",
        status=status,
        value=f"{main.component}: {drainage}, hydrologic group {group or 'unknown'}",
        rule=rule,
        source=s.source,
    )


RATED: dict[str, Status] = {
    "not limited": "pass",
    "somewhat limited": "watch",
    "very limited": "fail",
}


def road(d: SiteData, good: float = 0.5, ok: float = 2) -> Check:
    rule = f"nearest road ≤ {good:g} km passes, ≤ {ok:g} km watch, further fails"
    s = d.nearby
    if s.value and s.value.road_km is None and not (s.note or "").startswith("Roads and water"):
        # The search ran and found nothing: the nearest mapped road is further than it looked.
        return Check(
            id="road",
            label="Road access",
            status="fail",
            value=f"no mapped road within {FAR['road'] // 1000} km (OSM can miss rural tracks)",
            rule=rule,
            source=s.source,
        )
    if not s.value or s.value.road_km is None:
        # Only the roads' reason: the nearby note also carries the towns' attribution.
        why = (s.note or "no data").split(" Town: ")[0]
        return _unknown("road", "Road access", rule, s.model_copy(update={"note": why}))
    v = s.value.road_km
    return Check(
        id="road",
        label="Road access",
        status=_band(v, good, ok, higher_is_better=False),
        value=f"{_g(v)} km to {s.value.road_name or 'an unnamed road'} (straight line)",
        rule=rule,
        source=s.source,
    )


def town(d: SiteData) -> Check:
    rule = "nearest town ≤ 30 km passes, ≤ 60 km watch, further fails"
    s = d.nearby
    if not s.value or s.value.town_km is None:
        return _unknown("town", "Town for supplies and work", rule, s)
    v = s.value.town_km
    return Check(
        id="town",
        label="Town for supplies and work",
        status=_band(v, 30, 60, higher_is_better=False),
        value=f"{_g(v)} km to {s.value.town}",
        rule=rule,
        source=s.source,
    )


def farmland(d: SiteData) -> Check:
    rule = "prime farmland passes; of statewide or local importance watch; not prime watch"
    s = d.soil
    if not s.value:
        return _unknown("farmland", "Farmland class", rule, s)
    main = max(s.value, key=lambda c: c.pct_of_map_unit or 0)
    cls = main.farmland_class or ""
    low = cls.lower()
    if not cls:
        return _unknown("farmland", "Farmland class", rule, s)
    status: Status = (
        "pass"
        if low.startswith("all areas are prime") or low.startswith("prime farmland")
        else "watch"
    )
    return Check(
        id="farmland",
        label="Farmland class",
        status=status,
        value=f"{main.component}: {cls}",
        rule=rule + " (gardens can still do well with amended beds)",
        source=s.source,
    )


def rainfall(d: SiteData) -> Check:
    rule = "≥ 600 mm a year passes, ≥ 300 mm watch (plan to irrigate), less fails"
    s = d.climate_10yr
    if not s.value:
        return _unknown("rainfall", "Rain and snow", rule, s)
    v = s.value.precip_mm_yr
    return Check(
        id="rainfall",
        label="Rain and snow",
        status=_band(v, 600, 300, higher_is_better=True),
        value=f"{_g(v)} mm a year ({s.value.years})",
        rule=rule,
        source=s.source,
    )


def growing_season(d: SiteData) -> Check:
    rule = (
        "≥ 150 frost-free days passes, ≥ 110 watch, fewer fails (most vegetables need 90-120; "
        "squash, corn, peppers and orchards want more)"
    )
    s = d.growing
    if not s.value or s.value.frost_free_days is None:
        return _unknown("growing", "Growing season", rule, s)
    v = s.value
    return Check(
        id="growing",
        label="Growing season",
        status=_band(v.frost_free_days, 150, 110, higher_is_better=True),
        value=(
            f"{v.frost_free_days} frost-free days (last frost ~{_md(v.last_spring_frost)}, "
            f"first ~{_md(v.first_fall_frost)}) at {v.station}, {_g(v.station_km)} km away"
        ),
        rule=rule,
        source=s.source,
    )


def _md(mmdd: str | None) -> str:
    """'04-20' -> 'Apr 20'."""
    if not mmdd:
        return "none"
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    m, d = mmdd.split("-")
    return f"{months[int(m) - 1]} {int(d)}"


def sun(d: SiteData) -> Check:
    rule = "PVWatts capacity factor ≥ 18% passes, ≥ 14% watch, lower fails"
    s = d.solar_10kw
    if not s.value:
        return _unknown("sun", "Solar resource", rule, s)
    v = s.value.capacity_factor
    return Check(
        id="sun",
        label="Solar resource",
        status=_band(v, 18, 14, higher_is_better=True),
        value=f"{_g(v)}% capacity factor ({s.value.annual_kwh:,.0f} kWh a year per 10 kW)",
        rule=rule,
        source=s.source,
    )


def parcel_size(parcel: ParcelStats | None, good: float, ok: float, why: str) -> Check:
    rule = f"pass ≥ {_g(good)} acres, watch ≥ {_g(ok)} acres ({why})"
    if parcel is None:
        return Check(
            id="parcel",
            label="Parcel size",
            status="unknown",
            value="unknown (no boundary drawn; draw the parcel on the map)",
            rule=rule,
        )
    return Check(
        id="parcel",
        label="Parcel size",
        # Judged to a tenth of an acre: a "10-acre" lot recorded as 9.988 is ten acres.
        status=_band(round(parcel.acres, 1), good, ok, higher_is_better=True),
        value=f"about {_g(parcel.acres)} acres",
        rule=rule,
        source="Computed from the boundary drawn in Havenland (not a survey)",
    )


def buildable(
    slope: ParcelSlope | str | None,
    good: float,
    ok: float,
    why: str,
    parcel: ParcelStats | None = None,
) -> Check:
    """Ground under 15° in the drawn parcel (gentle or moderate), from its slope analysis. The
    grid counts the parcel a little differently from the boundary's own area, so the share is
    applied to the boundary's area (buildable is never more than the parcel)."""
    rule = f"pass ≥ {_g(good)} acres under 15°, watch ≥ {_g(ok)} acres ({why})"
    if slope is None or isinstance(slope, str):
        reason = slope or "no boundary drawn; draw the parcel on the map"
        return Check(
            id="buildable",
            label="Buildable ground",
            status="unknown",
            value=f"unknown ({reason})",
            rule=rule,
        )
    share = slope.shares[0] + slope.shares[1]
    area = parcel.area_m2 if parcel else slope.area_m2
    acres = min(slope.buildable_m2, share * area, area) / SQM_PER_ACRE
    return Check(
        id="buildable",
        label="Buildable ground",
        status=_band(acres, good, ok, higher_is_better=True),
        value=f"about {_g(round(acres, 2))} acres under 15° ({round(share * 100)}% of the parcel)",
        rule=rule,
        source=f"{slope.source}, slope over the parcel boundary",
    )


# Checks that look at the parcel rather than the site's data.
PARCEL_CHECKS: dict[Use, Callable[[ParcelStats | None], Check]] = {
    "food": lambda p: parcel_size(p, 1, 0.25, "a large garden, orchard and a few animals"),
    "community": lambda p: parcel_size(
        p, 10, 3, "several cabins with room for wells, septic fields and spacing"
    ),
}

CHECKS: dict[Use, list[Callable[[SiteData], Check]]] = {
    "homestead": [slope_mean, flood, wildfire, groundwater, septic, road],
    "food": [farmland, rainfall, growing_season, flat_share, groundwater],
    "solar": [sun, lambda d: slope_mean(d, 10, 20), flood],
    "community": [flat_share, flood, wildfire, groundwater, road, town],
}


SLOPE_CHECKS: dict[Use, Callable[[ParcelSlope | str | None, ParcelStats | None], Check]] = {
    "homestead": lambda s, p: buildable(
        s, 1, 0.25, "a house, a septic field, a well and a yard", p
    ),
    "community": lambda s, p: buildable(
        s, 5, 2, "several buildings, their septic fields and paths", p
    ),
}


def open_water(d: SiteData) -> str | None:
    """Why the point looks like open water (the elevation model reads sea level there and no
    soil survey covers it), else None: its slope and rain say nothing about land then."""
    e, soil = d.elevation_m.value, d.soil.value
    if e is not None and e <= 0.5 and not soil:
        return f"the point looks like open water: elevation {_g(e)} m and no soil survey"
    return None


FIELD_M2 = 1000  # a drain field and its replacement area, for a three or four bedroom house
SEPTIC_RANK = {"not limited": 0, "somewhat limited": 1, "very limited": 2}


def parcel_septic(soils: SoilMap, parcel: ParcelStats) -> Check | None:
    """Septic over the whole drawn parcel: is there room anywhere on soil NRCS rates well?
    None when the soil map has no parcel shares (the point check stands then)."""
    shares: dict[str, float] = {}
    for u in soils.units:
        if u.parcel_pct is None or u.parcel_pct < 0.05:
            continue
        rating = (u.ratings["septic"].rating or "not rated").lower()
        shares[rating] = shares.get(rating, 0.0) + u.parcel_pct
    if not shares:
        return None
    area = parcel.area_m2 / 100

    def m2(*ratings: str) -> float:
        return sum(shares.get(r, 0.0) for r in ratings) * area

    if m2("not limited") >= FIELD_M2:
        status: Status = "pass"
    elif m2("not limited", "somewhat limited") >= FIELD_M2:
        status = "watch"
    elif m2("very limited") > 0:
        status = "fail"
    else:
        status = "unknown"  # only unrated soils
    order = sorted(shares, key=lambda r: SEPTIC_RANK.get(r, 3))
    parts = ", ".join(f"{_pct(shares[r])} {r}" for r in order)
    return Check(
        id="septic",
        label="Soil for a septic field",
        status=status,
        value=f"Of the parcel: {parts} for septic fields (NRCS ratings)",
        rule=(
            f"pass with ≥ {FIELD_M2:,} m² of soil NRCS rates not limited for septic absorption "
            "fields (a field and its replacement area), watch with that much not or somewhat "
            "limited, fail when it's all very limited (an engineered system may still work)"
        ),
        source=f"{soils.source}, over the drawn boundary",
    )


def _pct(p: float) -> str:
    return "<1%" if p < 1 else f"{round(p)}%"


# What a buyer does about a check that isn't a plain pass: one step each, in plain words. These
# are general practice, not local rules; the county and a professional have the final word.
NEXT_STEPS: dict[str, dict[str, str]] = {
    "septic": {
        "fail": "Ask the seller for a perc test or an existing septic permit, and budget for "
        "an engineered (mound or pressure) system: NRCS rates this soil very limited.",
        "watch": "Ask for a perc test before you buy: some of the soil is limited for a "
        "standard drain field.",
        "unknown": "Ask the county environmental health office whether a septic permit has "
        "been issued here, or for a perc test.",
    },
    "flood": {
        "fail": "Get a flood insurance quote and an elevation certificate before you offer: "
        "lenders require insurance in the 100-year floodplain.",
        "watch": "Ask for a flood insurance quote: the 500-year floodplain carries some risk.",
        "unknown": "Ask the county floodplain manager: FEMA hasn't mapped or studied flood "
        "risk here.",
    },
    "wildfire": {
        "fail": "Get a homeowner's insurance quote early (some insurers won't cover high "
        "wildfire risk) and plan defensible space around any building.",
        "watch": "Get an insurance quote and plan defensible space around buildings.",
    },
    "groundwater": {
        "fail": "Ask for the well log of the nearest wells (the state's well database) and "
        "a driller's estimate: water is deep here.",
        "watch": "Ask the seller for an existing well log, or for nearby wells' logs from the "
        "state's well database.",
        "unknown": "Ask a local well driller how deep wells run here, and check the state's "
        "well database.",
    },
    "road": {
        "fail": "Confirm legal access: ask the title company for a recorded easement to a "
        "public road.",
        "watch": "Confirm the access road is public or covered by a recorded easement, and "
        "who maintains it.",
        "unknown": "Confirm legal and physical access with the title company.",
    },
    "slope": {
        "fail": "Walk the site and ask a builder about grading costs: the ground is steep.",
        "watch": "Walk the site to find the flattest building spot; grading may cost more.",
    },
    "buildable": {
        "fail": "Check where a house, a septic field and a well could all fit on gentle "
        "ground before you offer.",
        "watch": "Check where a house, a septic field and a well could all fit on gentle ground.",
    },
    "flat_share": {
        "fail": "Expect terracing or grading for gardens and buildings on this slope.",
        "watch": "Expect some grading for gardens and buildings.",
    },
    "parcel": {
        "watch": "Compare the acreage with the listing and the deed.",
        "fail": "Compare the acreage with the listing and the deed: it's small for this use.",
        "unknown": "Look up the parcel (County parcel) or draw it, to judge its size.",
    },
    "farmland": {
        "fail": "Plan raised beds or imported soil for growing food.",
        "watch": "Get a soil test (your county extension office) before planting.",
    },
    "rainfall": {
        "fail": "Plan for irrigation from a well, and check whether rainwater collection is "
        "allowed in this state.",
        "watch": "Plan rainwater storage and some irrigation.",
    },
    "growing": {
        "fail": "Plan a greenhouse or cold frames: the frost-free season is short.",
        "watch": "Choose short-season crops, or extend the season with row covers.",
    },
    "sun": {
        "fail": "Get a solar installer's site assessment before counting on solar.",
        "watch": "Get a solar installer's site assessment.",
    },
    "town": {
        "fail": "Weigh the drive for groceries, work and emergencies.",
        "watch": "Weigh the drive for groceries, work and emergencies.",
    },
}


def with_next_step(c: Check) -> Check:
    step = NEXT_STEPS.get(c.id, {}).get(c.status)
    if step is None and c.status == "unknown":
        step = f"Ask the seller or the county about {c.label.lower()}: public data had no answer."
    return c.model_copy(update={"next_step": step}) if step else c


def assess(
    data: SiteData,
    parcel: ParcelStats | None = None,
    slope: ParcelSlope | str | None = None,
    soils: SoilMap | None = None,
    county: ParcelSource | None = None,
) -> FitReport:
    """`slope` is the drawn parcel's slope analysis, or why it couldn't be made; `soils` its
    soil map, which answers the septic question over the whole parcel instead of the pin;
    `county` is the county's record when the boundary is a county's parcel: its assessor
    acreage, where given, is the size judged (the outline is a map, the roll is the record)."""
    whole = parcel_septic(soils, parcel) if soils and parcel else None
    water = open_water(data)
    uses = []
    for use, fns in CHECKS.items():
        checks = [fn(data) for fn in fns]
        if whole:
            checks = [whole if c.id == "septic" else c for c in checks]
        if use in PARCEL_CHECKS:
            if county and parcel and county.acres_assessor:
                acres = county.acres_assessor
                size = PARCEL_CHECKS[use](parcel.model_copy(update={"acres": acres}))
                size.value = f"{_g(acres)} acres on the assessor's roll ({_g(parcel.acres)} mapped)"
                size.source = f"{county.source}: the assessor's acreage"
            else:
                size = PARCEL_CHECKS[use](parcel)
                if county and parcel:
                    size.source = f"Measured from {county.source}'s mapped parcel (not a survey)"
            checks.append(size)
        if use in SLOPE_CHECKS:
            checks.append(SLOPE_CHECKS[use](slope, parcel))
        if water:
            checks = [
                c.model_copy(update={"status": "unknown", "value": f"unknown ({water})"})
                if c.status != "unknown"
                else c
                for c in checks
            ]
        checks = [with_next_step(c) for c in checks]
        count = {
            k: sum(c.status == k for c in checks) for k in ("pass", "watch", "fail", "unknown")
        }
        uses.append(
            UseFit(
                use=use,
                title=USE_TITLES[use],
                checks=checks,
                passes=count["pass"],
                watches=count["watch"],
                fails=count["fail"],
                unknowns=count["unknown"],
            )
        )
    return FitReport(uses=uses)
