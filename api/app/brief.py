"""Site brief (Phase 5): a one-page plain-English summary written by a local Ollama model.

The model sees only a list of facts built from SiteData and the layout. Every number in its
answer must appear in those facts. One retry names any stray numbers; whatever still can't be
traced to a fact is removed and reported, so the brief never shows an invented number.
"""

import re
from datetime import UTC, datetime

import httpx
from pydantic import BaseModel

from app import claude_llm
from app.config import Settings
from app.models import Layout, Site, SiteData, Sourced

BLOCK_NAMES = {
    "house": ("house", "houses"),
    "cabin": ("cabin", "cabins"),
    "commons": ("commons hall", "commons halls"),
    "greenhouse": ("greenhouse", "greenhouses"),
    "workshop": ("workshop", "workshops"),
    "garage": ("garage", "garages"),
    "solar_row": ("solar row", "solar rows"),
    "tank": ("water tank", "water tanks"),
    "tree": ("tree", "trees"),
    "well": ("well", "wells"),
    "septic": ("septic system", "septic systems"),
    "barn": ("barn", "barns"),
    "garden": ("garden (raised beds)", "gardens (raised beds)"),
    "cistern": ("buried cistern", "buried cisterns"),
    "driveway": ("driveway segment", "driveway segments"),
    "existing": ("existing building", "existing buildings"),
}

HYDRO_GROUPS = {
    "A": "high infiltration when wet: sandy or gravelly, low runoff potential",
    "B": "moderate infiltration when wet: moderately low runoff potential",
    "C": "slow infiltration when wet: moderately high runoff potential",
    "D": "very slow infiltration when wet: clay or shallow soil, high runoff potential",
}

SYSTEM = """You write one-page site briefs for people evaluating rural land for a small \
sustainable community (a "Haven"). Write in plain English for a non-expert.

Rules you must follow:
- Use ONLY the facts provided. Quote numbers exactly as they appear in the facts, with units.
- Never introduce a number that isn't in the facts: no conversions (no feet, no Fahrenheit, no \
inches), no estimates, no percentages you computed, no counts you made up.
- If a fact is "unknown", say it's unknown and that it needs checking. Don't guess.
- Interpret soil terms only with the definitions given in the facts. Don't speculate \
about subsidies, regulations, prices, or anything else the facts don't state, and don't add \
consequences the facts don't give.
- Don't call a hazard or a risk "low", "high", "minimal" or "safe" unless the facts use that \
word: give the fact's number and let the reader judge.
- Distances to roads, water and towns are straight lines, not driveway or road lengths.
- Don't number lists or headings. Use "-" bullets.

Format, in Markdown, 300 to 400 words (count them; one sentence a bullet):
## Summary (2-3 sentences)
## Strengths (bullets)
## Risks and open questions (bullets)
## Verify in person (bullets: always include water rights, zoning, septic/percolation test, \
wildfire, flood, and road access, plus anything unknown in the facts)"""


# Ollama's default context for big models can be 32k tokens, whose cache doesn't fit next to a
# 17 GB model in 24 GB of VRAM; the overflow spills to system RAM and runs ~15x slower. Briefs
# and plans need well under 8k.
NUM_CTX = 8192


def gpu_option(settings: Settings) -> dict:
    """OLLAMA_NUM_GPU=0 keeps the model on the CPU (slower, but leaves the GPU alone)."""
    return {} if settings.ollama_num_gpu is None else {"num_gpu": settings.ollama_num_gpu}


class Brief(BaseModel):
    site_id: str
    model: str
    markdown: str
    generated_at: str
    facts: list[str]
    numbers_checked: int
    removed_numbers: list[str]
    attempts: int


class OllamaUnavailable(Exception):
    """The language model (local Ollama, or Claude when HAVENLAND_LLM=claude) couldn't answer;
    the message says why, for the page."""


# Facts


NAME_FACT = "Site name: "


def _fmt(v: float) -> str:
    return f"{v:g}"


def _pct(v: float) -> str:
    """A percentage with two decimals, or two significant figures when smaller (0.0041%), so
    a small chance is never written as 0."""
    if v == 0 or abs(v) >= 0.01:
        return _fmt(round(v, 2))
    return f"{v:.2g}"


# Words that mark an adapter's note as being about the app (keys, limits, retries), not the land.
TECHNICAL = re.compile(
    r"api[ _]?key|demo_key|rate limit|\.env\b|http\s*\d{3}|\bretry|reload|timed? ?out|"
    r"didn't answer|did not answer|unavailable|traceback|error",
    re.I,
)


def _unknown(name: str, s: Sourced) -> str:
    """An unknown, with its reason when the reason is about the land (no map, no station) and
    "the source didn't answer this time" when it's about the app (a key, a limit, a timeout)."""
    note = (s.note or "").strip()
    if not note:
        return f"{name}: unknown (no data)"
    if TECHNICAL.search(note):
        return f"{name}: unknown (the data source didn't answer this time)"
    return f"{name}: unknown ({note})"


def flood_fact(h) -> str:
    """What FEMA's zone says, by zone: only an unshaded X is outside the mapped floodplains, and
    zone D means flood risk wasn't studied (unknown, not low)."""
    zone = (h.flood_zone or "").strip().upper()
    sub = (h.flood_zone_subtype or "").upper()
    if not zone:
        return "FEMA flood zone: unknown (no FEMA flood map here)"
    if h.in_sfha:
        where = "inside the 100-year floodplain (FEMA Special Flood Hazard Area)"
    elif zone == "D":
        where = "flood risk not studied by FEMA (possible but undetermined: unknown)"
    elif zone == "X" and ("0.2" in sub or "500" in sub):
        where = "in the 500-year floodplain (0.2% annual chance), outside the 100-year floodplain"
    elif zone in ("X", "C", "B"):
        where = "outside the 100- and 500-year floodplains on FEMA's map"
    else:
        where = "outside FEMA's Special Flood Hazard Area"
    return f"FEMA flood zone {zone}, {where}"


MAX_RISE_M = 300  # a soil station counts only this near the site's height (as on the site card)


def winter_facts(data: SiteData) -> list[str]:
    """Radon and the ground's freezing, as the site card gives them: EPA's radon zone, the
    100-year air freezing index, the frost line where a state sets it, measured soil freezing at
    a station near the site's height, and NWS frost-depth reports."""
    out = []
    rd = data.radon
    if rd.value:
        r = rd.value
        out.append(
            f"Radon: EPA zone {r.zone} for {r.county}, {r.state} (zone 1 is the highest potential, "
            "3 the lowest; a county's potential, not a reading: EPA says to test every home) "
            f"(source: {rd.source})"
        )
    else:
        out.append(_unknown("Radon zone", rd))

    fr = data.frost
    if fr and fr.value and fr.value.design_afi_f_days is not None:
        f = fr.value
        out.append(
            f"Design air freezing index: {_fmt(f.design_afi_f_days)} °F-days, the 100-year winter "
            f"at the {f.station} weather station, {_fmt(round(f.distance_km or 0, 1))} km away; "
            "frost-protected shallow foundations are sized from it (IRC R403.3) "
            f"(source: {SOURCE_AFI})"
        )
    elif fr:
        out.append(_unknown("Design air freezing index", fr))
    if fr and fr.value and fr.value.code_depth_ft is not None:
        f = fr.value
        zone = f" ({f.code_zone})" if f.code_zone else ""
        out.append(
            f"Frost line: {f.code_rule} sets a minimum footing depth of {_fmt(f.code_depth_ft)} ft"
            f"{zone} in {f.code_county} (source: {f.code_rule})"
        )
    else:
        out.append(
            "Frost line for footings: set by the town or county building department; no "
            "national dataset has it"
        )

    sf = data.soil_frost
    v = sf.value if sf else None
    elev = data.elevation_m.value
    station = None
    if v and v.stations and elev is not None:
        station = next(
            (
                s
                for s in v.stations
                if s.elevation_m is not None and abs(s.elevation_m - elev) <= MAX_RISE_M
            ),
            None,
        )
    if station and station.winters:
        counts: dict[tuple, list[int]] = {}
        for w in station.winters:
            counts.setdefault((w.frozen_to_in, w.not_to_in), []).append(w.winter)
        (frozen, not_to), years = max(counts.items(), key=lambda kv: len(kv[1]))
        if frozen is None:
            depth = f"not below 32 °F even at {not_to} in"
        elif not_to is None:
            depth = f"below 32 °F to {frozen} in or deeper"
        else:
            depth = f"below 32 °F to between {frozen} and {not_to} in"
        out.append(
            f"Measured soil freezing at the {station.name} {station.network} station, "
            f"{_fmt(round(station.distance_km, 1))} km away: daily mean soil temperature "
            f"{depth} in {len(years)} of {len(station.winters)} winters; measured at the "
            "station, not the site, and not the code frost line (source: USDA NRCS Air and "
            "Water Database)"
        )
    if v and v.reports:
        r = v.reports
        deepest = max(w.peak_in for w in r.winters)
        out.append(
            f"Frost depth reported to the National Weather Service at {r.name}, {r.state}, "
            f"{_fmt(round(r.distance_km, 1))} km away: {_fmt(r.median_peak_in)} in in a middling "
            f"winter, {_fmt(deepest)} in at most, over {len(r.winters)} winters; not "
            "quality-controlled (source: NWS North Central River Forecast Center)"
        )
    return out


SOURCE_AFI = "NOAA NCEI 1981-2010 Normals, air freezing index return periods"


def zoning_fact(z) -> str:
    """The zoning district and its entered rules, or that zoning is unknown."""
    if z is None or z.status == "unknown":
        why = z.notes[0] if z and z.notes else "the county's zoning layer didn't answer"
        return f"Zoning: unknown ({why})"
    if z.status == "unzoned":
        return f"Zoning: the county's own zoning layer marks this land unzoned ({z.jurisdiction})"
    if z.status == "no_county_zoning":
        return (
            "Zoning: Havenland found no county zoning ordinance for this county; that isn't "
            "proof there are no land-use rules (subdivision, septic and building rules still "
            "apply): check with the county"
        )
    head = f"Zoning: {z.jurisdiction or z.county}, district {z.district}" + (
        f" ({z.district_name})" if z.district_name and z.district_name != z.district else ""
    )
    rules = [f"{r.label}: {r.text}" for r in z.rules[:8]]
    return head + (
        "; rules entered from the ordinance: " + "; ".join(rules)
        if rules
        else "; its rules aren't entered in Havenland (see the district's regulations)"
    )


def build_facts(
    site: Site,
    data: SiteData,
    layout: Layout | None,
    placed_solar: Sourced | None,
    zoning=None,
) -> list[str]:
    # The name is the user's text: one line, no markup, and its numbers aren't facts.
    name = " ".join(site.name.split())[:80]
    facts = [f"{NAME_FACT}{name}"]
    if site.parcel:
        p = site.parcel
        drawn = (
            "the county's mapped parcel outline"
            if site.parcel_source
            else "a boundary the user drew"
        )
        facts.append(
            f"Parcel: about {_fmt(round(p.acres, 1))} acres, {_fmt(round(p.perimeter_m))} m "
            f"around (computed from {drawn}, not a survey)"
            + ("" if p.contains_site else "; the site point is outside this boundary")
        )

    e = data.elevation_m
    facts.append(
        f"Elevation: {_fmt(e.value)} m (source: {e.source})"
        if e.value is not None
        else _unknown("Elevation", e)
    )

    sl = data.slope
    if sl.value:
        v = sl.value
        facts.append(
            f"Slope around the site: mean {_fmt(v.mean_deg)} degrees, steepest "
            f"{_fmt(v.max_deg)} degrees, {_fmt(v.pct_under_8deg)}% of the area under 8 degrees "
            f"(source: {sl.source})"
        )
    else:
        facts.append(_unknown("Slope", sl))

    so = data.soil
    if so.value:
        groups: set[str] = set()
        prime = False
        for c in so.value[:3]:
            if c.hydrologic_group:
                groups.update(g for g in c.hydrologic_group.split("/") if g)
            prime = prime or "prime" in (c.farmland_class or "").lower()
            share = f"{c.pct_of_map_unit}% of the map unit, " if c.pct_of_map_unit else ""
            facts.append(
                f"Soil component {c.component or 'unknown'} ({share}map unit "
                f'"{c.map_unit or "unknown"}"): drainage {c.drainage or "unknown"}, '
                f"farmland class {c.farmland_class or 'unknown'}, hydrologic group "
                f"{c.hydrologic_group or 'unknown'} (source: {so.source})"
            )
        # Fixed USDA definitions, so the model reads the codes correctly instead of guessing.
        for g in sorted(groups & HYDRO_GROUPS.keys()):
            facts.append(
                f"Definition: hydrologic soil group {g} means {HYDRO_GROUPS[g]} (USDA NRCS)"
            )
        if any(c.hydrologic_group and "/" in c.hydrologic_group for c in so.value[:3]):
            facts.append(
                "Definition: a dual hydrologic group such as C/D means the first letter if the "
                "soil is drained and the second if it isn't (USDA NRCS)"
            )
        if prime:
            facts.append(
                "Definition: farmland class is the USDA classification of the soil for crop "
                "production; it says nothing about zoning, permits, or subsidies"
            )
    else:
        facts.append(_unknown("Soil", so))

    su = data.solar_10kw
    if su.value:
        facts.append(
            f"Solar for a {_fmt(su.value.system_kw)} kW fixed array: "
            f"{_fmt(su.value.annual_kwh)} kWh per year, capacity factor "
            f"{_fmt(su.value.capacity_factor)}% (source: {su.source})"
        )
    else:
        facts.append(_unknown("Solar yield", su))

    cl = data.climate_10yr
    if cl.value:
        c = cl.value
        facts.append(
            f"Climate {c.years}: average daily low {_fmt(c.tmin_c)} °C, average daily high "
            f"{_fmt(c.tmax_c)} °C, precipitation {_fmt(c.precip_mm_yr)} mm per year, "
            f"{_fmt(c.frost_days_yr)} frost days per year (source: {cl.source})"
        )
    else:
        facts.append(_unknown("Climate", cl))

    nb = data.nearby
    if nb.value:
        n = nb.value
        road = (
            f"nearest road {_fmt(n.road_km)} km away ({n.road_name or 'unnamed'})"
            if n.road_km is not None
            else "nearest road unknown"
        )
        water = (
            f"nearest mapped water {_fmt(n.water_km)} km away ({n.water_name or 'unnamed'})"
            if n.water_km is not None
            else "nearest mapped water unknown"
        )
        town = (
            f"nearest town {n.town}, {_fmt(n.town_km)} km away"
            + (f", population {n.town_population}" if n.town_population else "")
            if n.town
            else "nearest town unknown"
        )
        facts.append(f"Nearby: {road}; {water}; {town} (straight-line distances)")
        if n.on_water:
            facts.append(
                f"Location warning: the site's point is on open water ({n.water_name or 'a lake'}"
                "), not land; the parcel and soil facts may describe the water. Say so first: "
                "the pin should be moved ashore"
            )
    else:
        facts.append(_unknown("Nearby roads, water, and towns", nb))

    hz = data.hazards
    if hz.value:
        h = hz.value
        parts = []
        parts.append(flood_fact(h))
        if h.burn_probability is not None:
            parts.append(
                f"annual wildfire burn probability {_pct(h.burn_probability * 100)}%"
                + (
                    f"; if a fire comes, {_fmt(round(h.flame_over_4ft_probability * 100))}% chance "
                    "of flames over 4 feet"
                    if h.flame_over_4ft_probability is not None
                    else ""
                )
            )
        facts.append(f"Hazards: {'; '.join(parts)} (source: {hz.source})")
    else:
        facts.append(_unknown("Flood and wildfire hazards", hz))

    gw = data.groundwater
    if gw.value and gw.value.nearest:
        w = gw.value.nearest[0]
        r = gw.value.nearest_recent
        facts.append(
            f"Groundwater: the nearest monitored well, {_fmt(w.distance_km)} km away, had water "
            f"{_fmt(w.depth_to_water_ft)} feet below ground when last measured on {w.measured}"
            + (
                (
                    "; that reading is since 2015"
                    if r.id == w.id
                    else f"; a different well, {_fmt(r.distance_km)} km away, had the nearest "
                    f"reading since 2015: {_fmt(r.depth_to_water_ft)} feet on {r.measured} "
                    "(two wells, so the two depths can't be compared as a change over time)"
                )
                if r
                else "; there is no reading since 2015 nearby"
            )
            + f" (source: {gw.source})"
        )
    else:
        facts.append(_unknown("Groundwater", gw))

    gr = data.growing
    if gr.value:
        g = gr.value
        parts = []
        if g.frost_free_days is not None:
            dates = (
                f", last spring frost around {g.last_spring_frost} and first fall frost around "
                f"{g.first_fall_frost} (month-day, 1991-2020 medians)"
                if g.last_spring_frost and g.first_fall_frost
                else " (no frost in a typical year)"
                if g.frost_free_days >= 365
                else ""
            )
            parts.append(f"{g.frost_free_days} frost-free days{dates}")
        if g.hardiness_zone and g.extreme_min_f is not None:
            parts.append(
                f"USDA hardiness zone {g.hardiness_zone} (average coldest night "
                f"{_fmt(g.extreme_min_f)} °F)"
            )
        if g.heating_degree_days is not None and g.cooling_degree_days is not None:
            facts.append(
                f"Heating and cooling at the same station: {_fmt(round(g.heating_degree_days))} "
                f"heating degree days and {_fmt(round(g.cooling_degree_days))} cooling degree "
                f"days a year, base 65 °F (source: {gr.source})"
            )
        facts.append(
            f"Growing season at the {g.station} weather station, {_fmt(g.station_km)} km away: "
            + ("; ".join(parts) or "no frost dates on record")
            + f" (source: {gr.source})"
        )
    else:
        facts.append(_unknown("Growing season", gr))

    wd = data.wind
    if wd.value and wd.value.mean_mph is not None:
        w = wd.value
        facts.append(
            f"Wind at the {w.station} weather station, {_fmt(w.station_km)} km away: "
            f"{_fmt(w.mean_mph)} mph on average, calm {_fmt(w.calm_pct)}% of the time"
            + (f", most often from the {w.prevailing}" if w.prevailing else "")
            + f" (source: {wd.source}; an open airport site, so a sheltered lot sees less)"
        )
    else:
        facts.append(_unknown("Wind", wd))

    sm = data.seismic
    if sm.value and sm.value.sdc:
        q = sm.value
        facts.append(
            f"Seismic design category {q.sdc} (ASCE 7-22, homes on untested soil), with a "
            f"short-period design acceleration of {_fmt(q.sds)} g (source: {sm.source})"
        )
    else:
        facts.append(_unknown("Seismic design values", sm))

    facts.extend(winter_facts(data))

    fu = data.future
    if fu.value and len(fu.value.ssp245) == 3:
        now, mid, _ = fu.value.ssp245
        hi = fu.value.ssp585[1]
        parts = []
        if now.days_ge95f is not None and mid.days_ge95f is not None:
            parts.append(
                f"days at or above 95 °F a year go from {_fmt(round(now.days_ge95f))} in the "
                f"2010s to {_fmt(round(mid.days_ge95f))} in the 2050s on a lower-emissions path"
                + (
                    f" ({_fmt(round(hi.days_ge95f))} on a very high one)"
                    if hi.days_ge95f is not None
                    else ""
                )
            )
        if now.frost_nights is not None and mid.frost_nights is not None:
            parts.append(
                f"nights at or below 32 °F from {_fmt(round(now.frost_nights))} to "
                f"{_fmt(round(mid.frost_nights))}"
            )
        if now.precip_in is not None and mid.precip_in is not None:
            parts.append(
                f"yearly precipitation from {_fmt(now.precip_in)} to {_fmt(mid.precip_in)} inches"
            )
        if parts:
            facts.append(
                f"Climate projections for the {fu.value.area} (an area average, model decades): "
                + "; ".join(parts)
                + f" (source: {fu.source})"
            )
    else:
        facts.append(_unknown("Climate projections", fu))

    if layout and layout.blocks:
        counts: dict[str, int] = {}
        for b in layout.blocks:
            counts[b.type] = counts.get(b.type, 0) + 1
        parts = [
            f"{n} {BLOCK_NAMES[t][0] if n == 1 else BLOCK_NAMES[t][1]}" for t, n in counts.items()
        ]
        facts.append("Planned layout: " + ", ".join(parts))
        kw = sum(b.kw or 0 for b in layout.blocks if b.type == "solar_row")
        if kw and placed_solar and placed_solar.value:
            facts.append(
                f"Planned solar: {_fmt(kw)} kW, about {_fmt(placed_solar.value.annual_kwh)} "
                f"kWh per year (source: {placed_solar.source})"
            )
        elif kw:
            facts.append(f"Planned solar: {_fmt(kw)} kW; yearly output unknown")
    else:
        facts.append("Planned layout: none yet")
    facts.append(zoning_fact(zoning))
    return facts


# Number checking

_NUMBER = re.compile(r"(?<![\w.])-?\d[\d,]*(?:\.\d+)?")
_LIST_MARKER = re.compile(r"^\s*\d+[.)]\s", re.M)


def numbers_in(text: str) -> list[str]:
    """Numeric tokens, ignoring list markers like "1." at the start of a line."""
    return _NUMBER.findall(_LIST_MARKER.sub(" ", text))


def _value(token: str) -> float | None:
    try:
        return float(token.replace(",", ""))
    except ValueError:
        return None


def allowed_values(facts: list[str]) -> set[float]:
    """Every number in the facts, plus the same numbers rounded (1517.2 may be written 1,517).
    The site's name is the user's own text, so its numbers don't count."""
    allowed: set[float] = set()
    for token in numbers_in("\n".join(f for f in facts if not f.startswith(NAME_FACT))):
        v = _value(token)
        if v is None:
            continue
        allowed.update({v, round(v), round(v, 1)})
    return allowed


def percents(facts: list[str]) -> set[float]:
    """The values the facts give as percentages ("35% of the map unit")."""
    out: set[float] = set()
    for m in re.finditer(r"(-?\d[\d,]*(?:\.\d+)?)\s*%", "\n".join(facts)):
        v = _value(m.group(1))
        if v is not None:
            out.update({v, round(v), round(v, 1)})
    return out


def unverified(
    text: str, allowed: set[float], name: str = "", pct: set[float] | None = None
) -> list[str]:
    """Numbers in the text that aren't in the facts. A sign matters (-5 °F isn't 5 °F). The
    site's name quoted as it is ("Lot 42") isn't checked; a percentage has to be one the facts
    give as a percentage (35% + 30% written "65%" isn't saved by an unrelated "65 °F")."""
    if name.strip():
        text = text.replace(name.strip(), " ")
    bad = []
    for m in _NUMBER.finditer(_LIST_MARKER.sub(" ", text)):
        token = m.group(0)
        v = _value(token)
        is_pct = pct is not None and re.match(r"\s*%", text[m.end() : m.end() + 3]) is not None
        if v is None or v not in allowed or (is_pct and v not in pct):
            bad.append(token)
    return bad


HAZARDS = (
    r"(?:flood(?:ing)?|wildfire|fire|burn|seismic|earthquake|radon|hazard|risk|danger|exposure)"
)
JUDGED = re.compile(
    rf"\b(low|lower|minimal|negligible|moderate|high|higher|significant|severe|major|elevated|"
    rf"safe|extreme|considerable|limited)(?:\s+|-)(?:\w+\s+){{0,2}}?{HAZARDS}\b"
    rf"|\b{HAZARDS}(?:\s+\w+){{0,3}}?\s+(?:is|are|appears?|seems?|remains?)\s+"
    rf"(low|minimal|negligible|moderate|high|significant|severe|elevated|safe|extreme)\b",
    re.I,
)


MAX_WORDS = 450  # the prompt asks 300-400; past this the brief is sent back once
WORKED_OUT = re.compile(
    r"\b(?:one|two|three)[- ](?:half|halves|third|thirds|quarter|quarters|fourths?)\b"
    r"|\b(?:half|twice|double|triple|a third|a quarter|majority|most) of the\b",
    re.I,
)


def worked_out(text: str, facts: list[str]) -> list[str]:
    """Fractions and multiples the model worked out ("two-thirds of the map unit"), which no
    fact gives; the same words in a fact are fine."""
    said = " ".join(facts).lower()
    return [m.group(0) for m in WORKED_OUT.finditer(text) if m.group(0).lower() not in said]


def judgments(text: str, facts: list[str]) -> list[str]:
    """Hazard judgments ("low wildfire risk", "flood risk is minimal") the facts don't make.
    A word the facts themselves use about a hazard ("high runoff potential") isn't one."""
    said = " ".join(facts).lower()
    out = []
    for m in JUDGED.finditer(text):
        word = (m.group(1) or m.group(2) or "").lower()
        if f"{word} " in said and m.group(0).lower() in said:
            continue
        out.append(m.group(0))
    return out


def unjudge(text: str, found: list[str]) -> str:
    """Take the judging word out of each phrase: "Low Wildfire Probability" → "Wildfire
    Probability", "the flood risk is minimal" → "the flood risk is as the data shows"."""
    for phrase in sorted(set(found), key=len, reverse=True):
        m = JUDGED.search(phrase)
        if not m:
            continue
        if m.group(1):
            new = re.sub(rf"^{re.escape(m.group(1))}[\s-]+", "", phrase, flags=re.I)
            new = new[:1].upper() + new[1:] if phrase[:1].isupper() else new
        else:
            new = re.sub(
                rf"\s+(?:is|are|appears?|seems?|remains?)\s+{re.escape(m.group(2))}$",
                " is as the data shows",
                phrase,
                flags=re.I,
            )
        text = text.replace(phrase, new)
    return text


def redact(text: str, bad: list[str]) -> str:
    for token in sorted(set(bad), key=len, reverse=True):
        # Not a number's start or end: "12" mustn't match inside "12.9" or "1.12".
        text = re.sub(rf"(?<![\w.]){re.escape(token)}(?![\d]|\.\d)", "[number removed]", text)
    return text


# Ollama


async def pick_model(client: httpx.AsyncClient, settings: Settings) -> str:
    if settings.llm == "claude":
        if not claude_llm.has_key():
            raise OllamaUnavailable(
                "HAVENLAND_LLM=claude, but ANTHROPIC_API_KEY isn't set in .env."
            )
        return settings.claude_model
    if settings.ollama_model:
        return settings.ollama_model
    try:
        res = await client.get(f"{settings.ollama_url}/api/tags", timeout=5)
        res.raise_for_status()
    except httpx.HTTPError as err:
        raise OllamaUnavailable(
            f"Ollama isn't reachable at {settings.ollama_url}. Start it with `ollama serve`."
        ) from err
    models = [m for m in res.json().get("models", []) if "embed" not in m["name"]]
    if not models:
        raise OllamaUnavailable("No chat model in Ollama. Pull one, e.g. `ollama pull qwen3:8b`.")
    return max(models, key=lambda m: m.get("size", 0))["name"]


async def _chat(
    client: httpx.AsyncClient, settings: Settings, model: str, messages: list[dict]
) -> str:
    if settings.llm == "claude":
        try:
            return await claude_llm.chat(settings, messages, purpose="site brief", effort="low")
        except claude_llm.ClaudeUnavailable as err:
            raise OllamaUnavailable(str(err)) from err
    body = {
        "model": model,
        "messages": messages,
        "stream": False,
        "think": False,
        "options": {"temperature": 0.2, "num_ctx": NUM_CTX, **gpu_option(settings)},
    }
    try:
        res = await client.post(
            f"{settings.ollama_url}/api/chat", json=body, timeout=settings.ollama_timeout_s
        )
        res.raise_for_status()
    except httpx.HTTPError as err:
        raise OllamaUnavailable(f"Ollama request failed: {str(err) or type(err).__name__}") from err
    text = res.json().get("message", {}).get("content", "")
    # Some reasoning models still emit their thinking inline.
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


async def write_brief(
    client: httpx.AsyncClient,
    settings: Settings,
    site: Site,
    facts: list[str],
    model: str | None = None,
) -> Brief:
    model = model or await pick_model(client, settings)
    allowed = allowed_values(facts)
    pct = percents(facts)
    name = " ".join(site.name.split())[:80]
    fact_block = "\n".join(f"- {f}" for f in facts)
    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": f"Facts about the site:\n{fact_block}\n\nWrite the brief."},
    ]
    text = await _chat(client, settings, model, messages)
    attempts = 1
    bad = unverified(text, allowed, name, pct)
    judged = judgments(text, facts)
    counted = worked_out(text, facts)
    long = len(text.split()) > MAX_WORDS
    if bad or judged or counted or long:
        attempts = 2
        asks = []
        if bad:
            asks.append(
                "These numbers are not in the facts: "
                + ", ".join(sorted(set(bad)))
                + ". Use only numbers that appear in the facts, as they appear."
            )
        if judged:
            asks.append(
                "These phrases judge a hazard the facts only give numbers for: "
                + "; ".join(f'"{j}"' for j in judged[:8])
                + ". Give the fact's number instead and let the reader judge."
            )
        if counted:
            asks.append(
                "These are fractions or counts you worked out, not facts: "
                + "; ".join(f'"{c}"' for c in counted[:6])
                + ". Use the facts' own numbers (each component's percentage) instead."
            )
        if long:
            asks.append(f"It is {len(text.split())} words: keep it to 300-400.")
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": " ".join(asks) + " Rewrite the whole brief."},
        ]
        text = await _chat(client, settings, model, messages)
        bad = unverified(text, allowed, name, pct)
        judged = judgments(text, facts)
    if bad:
        text = redact(text, bad)
    if judged:
        text = unjudge(text, judged)
    return Brief(
        site_id=site.id,
        model=model,
        markdown=text,
        generated_at=datetime.now(UTC).isoformat(timespec="seconds"),
        facts=facts,
        numbers_checked=len(numbers_in(text)),
        removed_numbers=sorted(set(bad)),
        attempts=attempts,
    )
