"""Pydantic schemas mirroring the v0 data model."""

from datetime import datetime
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from app import parcel
from app.plans import BuildingPlan

T = TypeVar("T")


class Model(BaseModel):
    """Every API model: NaN and Infinity are refused (JSON can't carry them back out, so a
    stored one would break every later read)."""

    model_config = ConfigDict(allow_inf_nan=False)


class Sourced(BaseModel, Generic[T]):
    """A value plus where it came from. `value` is None when data is missing; `note` says why."""

    value: T | None = None
    unit: str | None = None
    source: str
    retrieved_at: str
    note: str | None = None


class Slope(Model):
    mean_deg: float
    max_deg: float
    pct_under_8deg: float


class SoilComponent(Model):
    map_unit: str | None
    component: str | None
    drainage: str | None
    farmland_class: str | None
    hydrologic_group: str | None
    pct_of_map_unit: int | None = None
    # NRCS interpretation "ENG - Septic Tank Absorption Fields": Not / Somewhat / Very limited.
    septic_rating: str | None = None
    # NRCS frost action (frost-heave potential): None, Low, Moderate, High.
    frost_action: str | None = None
    # Total air-dry plant production, lb/acre: unfavourable, normal and favourable years.
    range_prod_low: float | None = None
    range_prod: float | None = None
    range_prod_high: float | None = None
    # Nonirrigated pasture yield in animal-unit months per acre (high level of management).
    pasture_aum_low: float | None = None
    pasture_aum: float | None = None
    pasture_aum_high: float | None = None
    pasture_crop: str | None = None
    # NRCS ecological site, and its reference community's total production (lb/acre, EDIT),
    # read only when the survey has neither production nor a pasture yield.
    ecosite: str | None = None
    ecosite_prod_low: float | None = None
    ecosite_prod: float | None = None
    ecosite_prod_high: float | None = None
    # Nonirrigated wheat yield, bushels per acre (high level of management).
    wheat_bu: float | None = None
    wheat_crop: str | None = None
    survey_date: str | None = None  # the soil survey area's last revision (YYYY-MM-DD)


class Solar(Model):
    system_kw: float
    annual_kwh: float
    monthly_kwh: list[float]
    capacity_factor: float  # percent


class HourlySolar(Model):
    """PVWatts output for each hour of a typical year, per kW DC."""

    tz: float  # the hours' time zone: hours from UTC, standard time
    kwh_per_kw: list[float]  # 8,760


class HourlyWeather(Model):
    """A typical year's weather, each hour from Jan 1 00:00 local standard time (PVWatts)."""

    tz: float  # hours from UTC, standard time
    tamb_c: list[float]  # 8,760 outdoor dry-bulb temperatures
    dni_wm2: list[int]  # beam (direct normal) irradiance
    dhi_wm2: list[int]  # diffuse horizontal irradiance


class LoadProfile(Model):
    """One average home's electricity for each hour of a typical year (NREL End-Use Load
    Profiles, a county's single-family detached homes)."""

    county: str
    gisjoin: str
    tz: float  # the hours' time zone (the dataset's EST: -5)
    homes: int  # homes the county aggregate represents
    models: int  # simulated home models behind it
    total: list[float]  # kWh, 8,760
    heating: list[float]  # of which space heating (equipment, fans, pumps)
    cooling: list[float]  # of which space cooling


class OffGrid(Model):
    """Hourly inputs for sizing a battery and generator: the site's solar and a home's use."""

    solar: Sourced
    load: Sourced


class Climate(Model):
    tmin_c: float  # average daily low
    tmax_c: float  # average daily high
    precip_mm_yr: float
    frost_days_yr: float
    years: str
    # Each calendar month's average total, January first: FAO-56 reference evapotranspiration
    # (grass) and rain, mm. For garden and lawn water needs.
    et0_mm_month: list[float] | None = None
    precip_mm_month: list[float] | None = None
    # Air freezing index (°F-days): each winter's (July-June) greatest run of cold, the rise and
    # fall of the running sum of daily mean temperature below 32 °F. Its average over the full
    # winters in the record, the coldest one, and how many winters. For frost and foundations.
    freezing_index_f_days: float | None = None
    freezing_index_max_f_days: float | None = None
    freezing_winters: int | None = None


class MonthNormal(Model):
    """One month's 1991-2020 normals at the growing-season station."""

    month: int  # 1-12
    tavg_f: float | None = None
    precip_in: float | None = None  # liquid equivalent, snow included
    snow_in: float | None = None
    heating_degree_days: float | None = None  # base 65 °F
    cooling_degree_days: float | None = None


class Growing(Model):
    """Growing season at the nearest NOAA normals station (see adapters/noaa_normals.py)."""

    station: str
    station_id: str
    station_km: float
    station_elevation_m: float | None = None
    last_spring_frost: str | None = None  # "MM-DD", median date of the last 32 °F
    first_fall_frost: str | None = None  # median date of the first fall 32 °F
    frost_free_days: int | None = None  # median days between the two
    last_hard_freeze: str | None = None  # median date of the last spring 28 °F
    extreme_min_f: float | None = None  # mean of each year's coldest night, 1991-2020
    extreme_min_years: int = 0
    hardiness_zone: str | None = None  # USDA zone for extreme_min_f, e.g. "7b"
    heating_degree_days: float | None = None  # °F-days a year, base 65 °F
    cooling_degree_days: float | None = None
    # The same station's monthly normals; None when NOAA has none for it.
    monthly: list[MonthNormal] | None = None


class Seismic(Model):
    """ASCE 7-22 seismic design values at the site (see adapters/seismic.py); accelerations in g."""

    sds: float | None  # design spectral acceleration, short period
    sd1: float | None  # design spectral acceleration, 1 second
    ss: float | None  # mapped MCE_R, short period
    s1: float | None  # mapped MCE_R, 1 second
    pgam: float | None  # MCE_G peak ground acceleration
    sdc: str | None  # Seismic Design Category, A-F
    risk_category: str
    site_class: str


class WindMonth(Model):
    month: int  # 1-12
    mean_mph: float | None
    calm_pct: float | None
    prevailing: str | None  # the compass octant most often first, e.g. "SW"


class Wind(Model):
    """Wind at the nearest NOAA station with hourly normals (see adapters/wind.py)."""

    station: str
    station_id: str
    station_km: float
    mean_mph: float | None
    calm_pct: float | None
    prevailing: str | None
    # Per compass octant (N, NE, ... NW): the average % of hours it was among the two most
    # common directions for that hour of the year. A floor on how often wind comes from there.
    rose: dict[str, float]
    months: list[WindMonth]


class ClimateDecade(Model):
    """One decade's yearly averages from a climate projection (see adapters/cmra.py)."""

    decade: int  # first year, e.g. 2050 for the 2050s
    tmax_f: float | None = None  # average daily high, °F
    tmin_f: float | None = None
    days_ge95f: float | None = None
    days_ge100f: float | None = None
    frost_nights: float | None = None  # nights at or below 32 °F
    precip_in: float | None = None
    wettest_day_in: float | None = None
    longest_dry_days: float | None = None


class FutureClimate(Model):
    area: str  # e.g. "Upper Verde watershed"
    area_kind: Literal["watershed", "county"]
    area_id: str
    ssp245: list[ClimateDecade]  # lower emissions: 2010s, 2050s, 2080s
    ssp585: list[ClimateDecade]  # very high emissions


class Nearby(Model):
    water_km: float | None = None
    water_name: str | None = None
    road_km: float | None = None
    road_name: str | None = None
    town: str | None = None
    town_km: float | None = None
    town_population: int | None = None
    on_water: bool | None = None  # the point is inside a mapped lake or pond (water_km is 0)


class Hazards(Model):
    flood_zone: str | None = None  # FEMA zone code: A*, V* (1%-annual-chance), X, D
    flood_zone_subtype: str | None = None
    in_sfha: bool | None = None  # inside the Special Flood Hazard Area (100-year floodplain)
    base_flood_elevation: float | None = None
    base_flood_elevation_unit: str | None = None
    base_flood_datum: str | None = None
    wildfire_hazard_index: int | None = None  # USFS WHP index; US range 0-99,853
    burn_probability: float | None = None  # chance a year that fire reaches this spot
    flame_over_4ft_probability: float | None = None  # if a fire does come


class Well(Model):
    id: str | None
    name: str | None = None
    distance_km: float
    lat: float | None = None  # where the well is, so a placed well can measure from it
    lon: float | None = None
    depth_to_water_ft: float  # below land surface, at the latest reading
    measured: str | None  # date of that reading
    well_depth_ft: float | None = None  # as constructed, where recorded
    approved: bool = True  # USGS approval status of the reading


class Groundwater(Model):
    radius_km: float
    wells_with_levels: int
    nearest: list[Well]
    nearest_recent: Well | None = None


class Radon(Model):
    """EPA radon zone of the county under a site (1 highest potential, 3 lowest)."""

    zone: int
    county: str
    state: str


class Frost(Model):
    """The design (100-year) air freezing index at the nearest NOAA station (1981-2010), and
    the footing depth for frost where a state's code sets one by county (app/frost_lines.py)."""

    station_id: str | None = None  # None: no NOAA station near; the code depth may still be
    station: str | None = None
    distance_km: float | None = None
    station_elevation_m: float | None = None
    design_afi_f_days: int | None = None  # the 100-year return period
    typical_afi_f_days: int | None = None  # the 2-year return period: one winter in two
    record: str | None = None  # NOAA's completeness flag, in words
    code_depth_ft: float | None = None  # the state rule's minimum footing depth for frost
    code_zone: str | None = None
    code_county: str | None = None
    code_rule: str | None = None  # its citation
    code_url: str | None = None
    code_published: str | None = None  # the rule text's publication date
    code_note: str | None = None


class SoilFrostWinter(Model):
    """One winter (named by its spring) at a soil-temperature station: the deepest sensor whose
    daily mean went below 32 °F, every sensor above it too, and the next one down that didn't."""

    winter: int
    frozen_to_in: int | None = None  # None: not even the shallowest sensor
    not_to_in: int | None = None  # None: the deepest sensor went below freezing too


class SoilFrostStation(Model):
    triplet: str  # NRCS's station id, "808:MT:SCAN"
    name: str
    network: str  # SCAN, SNOTEL
    distance_km: float
    elevation_m: float | None = None
    depths_in: list[int]
    winters: list[SoilFrostWinter]


class FrostReportWinter(Model):
    winter: int  # named by its spring
    peak_in: float  # the deepest frost reported (and borne out by another report), inches
    reports: int


class FrostReportSite(Model):
    """The nearest NWS NCRFC frost-depth site within 50 km (upper Midwest, 2004-2024)."""

    nws_id: str
    name: str
    state: str
    distance_km: float
    winters: list[FrostReportWinter]
    median_peak_in: float


class SoilFrost(Model):
    """Measured soil freezing at the nearest NRCS stations (up to three within 50 km), nearest
    first, and frost depth reported to the NWS where there's a site near (the upper Midwest). The
    web app picks a station near the site's height."""

    stations: list[SoilFrostStation]
    reports: FrostReportSite | None = None


class SiteData(Model):
    site_id: str | None
    lat: float
    lon: float
    elevation_m: Sourced[float]
    slope: Sourced[Slope]
    soil: Sourced[list[SoilComponent]]
    solar_10kw: Sourced[Solar]
    climate_10yr: Sourced[Climate]
    nearby: Sourced[Nearby]
    hazards: Sourced[Hazards]
    groundwater: Sourced[Groundwater]
    growing: Sourced[Growing]
    future: Sourced[FutureClimate]
    wind: Sourced[Wind]
    seismic: Sourced[Seismic]
    radon: Sourced[Radon]
    frost: Sourced[Frost] | None = None  # added 2026-11-07: older saved data has none
    soil_frost: Sourced[SoilFrost] | None = None  # added 2026-11-07 (round AG)


Lat = Field(ge=-90, le=90)
Lon = Field(ge=-180, le=180)


SplatUrl = Field(default=None, max_length=500, pattern=r"^(/|https?://)")


def _clean_name(v: str | None) -> str | None:
    """Names are one line of visible text: whitespace runs (line breaks too) become one space."""
    if v is None:
        return v
    if any((ord(c) < 32 and c not in "\t\n\r") or ord(c) == 127 for c in v):
        raise ValueError("A name can't contain control characters")
    v = " ".join(v.split())
    if not v:
        raise ValueError("A name needs some visible text")
    return v


class SiteCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    lat: float = Lat
    lon: float = Lon
    splat_url: str | None = SplatUrl

    _name = field_validator("name")(_clean_name)


# A parcel boundary: [lon, lat] points, the ring closing itself (see app/parcel.py).
Boundary = list[tuple[float, float]]


def _check_boundary(v: Boundary | None) -> Boundary | None:
    return None if v is None else parcel.clean_ring(v)


class ParcelSource(Model):
    """Where a site's boundary came from, when it's a county's mapped parcel (app/parcels.py).
    Owner names are never kept."""

    parcel_id: str | None = Field(default=None, max_length=200)  # "A + B" when joined
    county: str | None = Field(default=None, max_length=80)  # or municipality, outside the US
    state: str = Field(max_length=3)  # state or province code; "" where there's none
    country: str = Field(default="US", pattern=r"^[A-Z]{2}$")  # ISO 3166-1 alpha-2
    acres_assessor: float | None = Field(default=None, ge=0)
    legal: str | None = Field(default=None, max_length=400)
    zoning: str | None = Field(default=None, max_length=120)
    land_use: str | None = Field(default=None, max_length=120)
    record_url: str | None = Field(default=None, max_length=500, pattern=r"^https?://")
    source: str = Field(min_length=1, max_length=400)
    retrieved_at: str = Field(max_length=40)

    @field_validator("legal")
    @classmethod
    def _no_names(cls, v: str | None) -> str | None:
        # Saved and read back through here: a record kept before names were cut is cut too.
        from app.parcels import without_names

        return without_names(v)

    @field_validator("retrieved_at")
    @classmethod
    def _a_timestamp(cls, v: str) -> str:
        try:
            datetime.fromisoformat(v)
        except ValueError as err:
            raise ValueError("retrieved_at must be an ISO 8601 date-time") from err
        return v


class ListingInput(Model):
    """What a land listing says about the site, as the user copied it from the listing page."""

    url: str | None = Field(default=None, max_length=500, pattern=r"^https?://")
    price_usd: float | None = Field(default=None, ge=0, le=1e10)
    acres: float | None = Field(default=None, gt=0, le=1e6)
    note: str | None = Field(default=None, max_length=300)


class Listing(ListingInput):
    entered_at: str  # when it was entered (listings change)


LISTING_MATCH = 0.03  # listing acres within 3% of the county's count as the same


class ListingCheck(Model):
    """The listing against the county's records. Every figure says what it's from."""

    price_per_acre: float | None  # listing price ÷ listing acres
    price_per_mapped_acre: float | None  # listing price ÷ the boundary's measured acres
    vs_assessor_pct: float | None  # (listing acres − assessor acres) ÷ assessor acres × 100
    vs_mapped_pct: float | None  # (listing acres − mapped acres) ÷ mapped acres × 100
    notes: list[str]


def check_listing(
    listing: Listing, mapped_acres: float | None, assessor_acres: float | None
) -> ListingCheck:
    price, acres = listing.price_usd, listing.acres

    def pct(other: float | None) -> float | None:
        return round((acres - other) / other * 100, 1) if acres and other else None

    notes = []
    va, vm = pct(assessor_acres), pct(mapped_acres)
    if va is not None:
        if abs(va) <= LISTING_MATCH * 100:
            notes.append(f"The listing's {acres:g} acres match the assessor's {assessor_acres:g}.")
        else:
            more = "more" if va > 0 else "fewer"
            hint = (
                " The listing may include another parcel: add it with + Neighbouring parcel."
                if va > 0
                else " The listing may be part of this parcel (a split)."
            )
            notes.append(
                f"The listing's {acres:g} acres are {abs(va):g}% {more} than the "
                f"assessor's {assessor_acres:g} for this parcel.{hint}"
            )
    elif vm is not None and abs(vm) > LISTING_MATCH * 100:
        notes.append(
            f"The listing's {acres:g} acres differ from the boundary's measured "
            f"{mapped_acres:.2f} by {abs(vm):g}%."
        )
    return ListingCheck(
        price_per_acre=round(price / acres) if price is not None and acres else None,
        price_per_mapped_acre=round(price / mapped_acres)
        if price is not None and mapped_acres
        else None,
        vs_assessor_pct=va,
        vs_mapped_pct=vm,
        notes=notes,
    )


class SiteUpdate(Model):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    splat_url: str | None = SplatUrl
    # Send null to clear it.
    boundary: Boundary | None = None
    # Send with a boundary taken from a county's parcel; a boundary sent without it clears it.
    parcel_source: ParcelSource | None = None
    # What the listing says (null to clear); the server stamps when it was entered.
    listing: ListingInput | None = None

    _boundary = field_validator("boundary")(_check_boundary)

    @field_validator("name")
    @classmethod
    def _name_not_null(cls, v: str | None) -> str:
        if v is None:
            raise ValueError("A site needs a name; leave the field out to keep the current one")
        return _clean_name(v)

    @model_validator(mode="after")
    def _source_with_its_boundary(self):
        # A county's record describes an outline: it comes with the outline it describes.
        if self.parcel_source is not None and self.boundary is None:
            raise ValueError("parcel_source must be sent with the boundary it describes")
        return self


class ParcelStats(Model):
    area_m2: float
    acres: float
    perimeter_m: float
    points: int
    contains_site: bool  # whether the site's pin is inside the drawn boundary


class Site(SiteCreate):
    id: str
    created_at: str
    boundary: Boundary | None = None
    parcel_source: ParcelSource | None = None
    listing: Listing | None = None

    _boundary = field_validator("boundary")(_check_boundary)

    @computed_field
    @property
    def listing_check(self) -> ListingCheck | None:
        """The listing's acres and price against the county's acres and the boundary's."""
        if not self.listing:
            return None
        mapped = parcel.area_m2(self.boundary) / parcel.SQM_PER_ACRE if self.boundary else None
        assessor = self.parcel_source.acres_assessor if self.parcel_source else None
        return check_listing(self.listing, mapped, assessor)

    @computed_field
    @property
    def parcel(self) -> ParcelStats | None:
        """Computed from the boundary on a sphere (about ±0.3%); not a surveyed figure."""
        if not self.boundary:
            return None
        area = parcel.area_m2(self.boundary)
        return ParcelStats(
            area_m2=round(area, 1),
            acres=round(area / parcel.SQM_PER_ACRE, 3),
            perimeter_m=round(parcel.perimeter_m(self.boundary), 1),
            points=len(self.boundary),
            contains_site=parcel.contains(self.boundary, self.lon, self.lat),
        )


BlockType = Literal[
    "cabin",
    "greenhouse",
    "solar_row",
    "tank",
    "workshop",
    "commons",
    "tree",
    "house",
    "well",
    "septic",
    "barn",
    "garden",
    "cistern",
    "driveway",
    "garage",
    "existing",
]


class ExistingRoof(Model):
    """A roof measured from USGS 3DEP lidar (app/lidar.py), as the person accepted it."""

    kind: Literal["flat", "shed", "gable", "hip", "complex"]
    pitch_deg: float | None = Field(default=None, ge=0, le=70)
    eave_height_m: float = Field(ge=0, le=60)
    ridge_height_m: float = Field(ge=0, le=80)
    ridge_bearing_deg: float | None = Field(default=None, ge=0, le=360)
    dataset: str = Field(max_length=120)
    year: int | None = None


class ExistingBuilding(Model):
    """A building already on the land, from a mapped footprint (FEMA USA Structures). Only
    what's known is drawn: the outline, and a plain massing once the number of storeys is set
    (by the person; the data rarely says)."""

    structure_id: str = Field(max_length=40)
    # The outline in metres around the block's position (x east, z south), as mapped.
    footprint: list[tuple[float, float]] = Field(min_length=3, max_length=500)
    storeys: int | None = Field(default=None, ge=1, le=10)
    added_storeys: int = Field(default=0, ge=0, le=5)
    storey_height: float = Field(default=3.0, ge=2.2, le=6)
    demolish: bool = False
    use: str | None = Field(default=None, max_length=80)
    area_m2: float | None = Field(default=None, ge=0)
    height_m: float | None = Field(default=None, ge=0)
    source: str = Field(max_length=200)
    roof: ExistingRoof | None = Field(default=None, exclude_if=lambda v: v is None)


class Block(Model):
    id: str
    type: BlockType
    position: tuple[float, float, float]
    rotation_y: float = 0
    scale: float = Field(default=1, gt=0)
    kw: float | None = Field(default=None, ge=0)
    # Buildings carry their own editable plan (Phase 7); other blocks don't.
    plan: BuildingPlan | None = None
    # Remodel mode: the building as it stands, kept when the remodel started (plan = proposed).
    baseline_plan: BuildingPlan | None = None
    # Existing buildings (type "existing") carry their mapped footprint.
    existing: ExistingBuilding | None = None
    # The project phase it's built in (1 first; None: the first).
    phase: int | None = Field(default=None, ge=1, le=9, exclude_if=lambda v: v is None)


class LandShape(Model):
    """A rectangle or ellipse on the real land: centre (metres east and south of the site
    point), full width and depth, and turn about y in radians (as blocks turn). Or a path (a
    driveway, a fence line): its centreline through `points`, in the shape's own axes (metres
    from x, z before turning), `w` wide."""

    kind: Literal["rect", "ellipse", "path"]
    x: float = Field(ge=-3000, le=3000)
    z: float = Field(ge=-3000, le=3000)
    w: float = Field(gt=0, le=400)
    d: float = Field(gt=0, le=400)
    rot: float = Field(ge=-10, le=10)
    # Left out of the JSON for rectangles and ellipses.
    points: list[tuple[float, float]] | None = Field(
        default=None, max_length=500, exclude_if=lambda v: v is None
    )

    @model_validator(mode="after")
    def _path_points(self):
        if self.kind == "path" and not self.points:
            raise ValueError("a path needs its points")
        if self.points and any(abs(u) > 3000 or abs(v) > 3000 for u, v in self.points):
            raise ValueError("path points must be within 3 km")
        return self


class _LandEditBase(Model):
    id: str = Field(min_length=1, max_length=40)
    name: str | None = Field(default=None, max_length=60)
    shape: LandShape
    # What covers the ground it disturbs once the work is done (erosion control).
    cover: Literal["seed", "mulch"] | None = Field(default=None, exclude_if=lambda v: v is None)
    # The project phase it's done in (1 first; None: the first).
    phase: int | None = Field(default=None, ge=1, le=9, exclude_if=lambda v: v is None)


class LevelEdit(_LandEditBase):
    """A flat pad at height y (metres, 0 = the ground at the site point), with cut and fill
    side slopes of `batter` metres across per metre up."""

    type: Literal["level"]
    y: float = Field(ge=-300, le=300)
    batter: float = Field(ge=0.25, le=10)
    # Sides held by a retaining wall instead of a slope (rectangular pads).
    walls: list[Literal["n", "s", "e", "w"]] = Field(
        default=[], max_length=4, exclude_if=lambda v: not v
    )


class DeckEdit(_LandEditBase):
    """A deck: a level platform with its surface at `y`, on posts over the ground as it is."""

    type: Literal["deck"]
    y: float = Field(ge=-300, le=300)


class ThinEdit(_LandEditBase):
    """The mapped trees in an area thinned so their crowns stand `gap_m` apart (fire safety)."""

    type: Literal["thin"]
    gap_m: float = Field(gt=0, le=30)


class EasementEdit(_LandEditBase):
    """A strip of land (a path shape, its width) for access or a utility line, often across a
    neighbour's parcel; it doesn't touch the ground."""

    type: Literal["easement"]
    purpose: Literal["access", "utility"]


class SwaleEdit(_LandEditBase):
    """A swale or ditch along a path: `depth` below the ground, the path's width across its
    bottom, sides of `side` m across per m down."""

    type: Literal["swale"]
    depth: float = Field(gt=0, le=5)
    side: float = Field(ge=0.25, le=10)


class DigEdit(_LandEditBase):
    """A pond or hole: a flat bottom, sides of `side` m across per m down, optional water."""

    type: Literal["dig"]
    bottom_y: float = Field(ge=-300, le=300)
    side: float = Field(ge=0.25, le=10)
    water_y: float | None = Field(default=None, ge=-300, le=300)

    @model_validator(mode="after")
    def _water_above_bottom(self):
        if self.water_y is not None and self.water_y <= self.bottom_y:
            raise ValueError("water_y must be above bottom_y")
        return self


class RaiseEdit(_LandEditBase):
    """A berm or mound: the ground raised by `height`, sides of `side` m across per m up."""

    type: Literal["raise"]
    height: float = Field(gt=0, le=20)
    side: float = Field(ge=0.25, le=10)


class ClearEdit(_LandEditBase):
    """The mapped trees taken out of an area; the ground stays as it is."""

    type: Literal["clear"]


class PlantEdit(_LandEditBase):
    """Trees planted across the shape (a row when it's narrow), `spacing` apart, drawn at a
    chosen mature height: a design, not mapped trees."""

    type: Literal["plant"]
    kind: Literal["fruit", "shade", "conifer"]
    spacing: float = Field(ge=1, le=50)
    height: float = Field(gt=0, le=40)


class DriveEdit(_LandEditBase):
    """A driveway graded along a path: the ground along it, smoothed and held to max_grade
    (rise over run) from its start, level across, side slopes of `batter`; `depth` of
    surfacing."""

    type: Literal["drive"]
    max_grade: float = Field(gt=0, le=1)
    batter: float = Field(ge=0.25, le=10)
    surface: Literal["gravel", "paved", "dirt"]
    depth: float = Field(ge=0, le=2)
    # A shared road serving the lots of a split: lot edges along it count as frontage.
    serves_lots: bool = False


class SurfaceEdit(_LandEditBase):
    """A surface laid on the ground as it is: lawn, garden beds, gravel, paving or mulch."""

    type: Literal["surface"]
    material: Literal["lawn", "garden", "gravel", "paving", "mulch"]
    depth: float = Field(ge=0, le=2)


class FenceEdit(_LandEditBase):
    """A fence along a path: posts every post_spacing metres, `height` tall."""

    type: Literal["fence"]
    kind: Literal["wire", "rail", "board", "deer"]
    height: float = Field(gt=0, le=5)
    post_spacing: float = Field(ge=0.5, le=10)


class LotLineEdit(_LandEditBase):
    """A line splitting the parcel into lots (a path shape); it doesn't touch the ground."""

    type: Literal["lot_line"]


class NoteEdit(_LandEditBase):
    """A note pinned on the land ("big oak, keep"); it doesn't touch the ground."""

    type: Literal["note"]
    text: str = Field(default="", max_length=500)
    # A photo of the spot, uploaded to the site (POST /sites/{id}/photos): its served path.
    photo: str | None = Field(
        default=None,
        pattern=r"^/files/photos/[A-Za-z0-9]{1,40}/[a-f0-9]{32}\.(jpg|png|webp)$",
        exclude_if=lambda v: v is None,
    )


LandEdit = Annotated[
    DeckEdit
    | ThinEdit
    | EasementEdit
    | SwaleEdit
    | NoteEdit
    | LotLineEdit
    | LevelEdit
    | DigEdit
    | RaiseEdit
    | ClearEdit
    | PlantEdit
    | DriveEdit
    | SurfaceEdit
    | FenceEdit,
    Field(discriminator="type"),
]


class ScanRemoval(Model):
    """A box taken out of a splat scan: the splats inside it are hidden (never repainted).
    Scene units (a scan's own), centre x/y/z, full sizes, turn about y. `floor` draws a plain
    "not seen" floor under it where the scan never saw the ground."""

    id: str = Field(min_length=1, max_length=40)
    name: str | None = Field(default=None, max_length=60)
    x: float = Field(ge=-1e5, le=1e5)
    y: float = Field(ge=-1e5, le=1e5)
    z: float = Field(ge=-1e5, le=1e5)
    w: float = Field(gt=0, le=1e5)
    h: float = Field(gt=0, le=1e5)
    d: float = Field(gt=0, le=1e5)
    rot: float = Field(default=0, ge=-10, le=10)
    floor: bool = True


class SceneSettings(Model):
    """Per-site viewer settings saved alongside the layout (not in the §7 schema; v0 addition)."""

    flip: bool = True
    ground_y: float | None = None  # None = estimate from the splat
    units_per_m: float = Field(default=1.0, gt=0)  # splat units per metre (scans aren't metric)


class LayoutIn(Model):
    blocks: list[Block] = []
    scene: SceneSettings = SceneSettings()
    # Reshaping of the real land (frame=land), applied in order; scan layouts leave it empty.
    land_edits: list[LandEdit] = Field(default=[], max_length=200)
    # Boxes taken out of the site's splat scan (frame=scan); land layouts leave it empty.
    scan_removals: list[ScanRemoval] = Field(default=[], max_length=200)


class Layout(LayoutIn):
    site_id: str | None = None
    sandbox_id: str | None = None
    updated_at: str


class LayoutVersionIn(Model):
    """A named copy of a layout, kept to compare against or go back to."""

    name: str = Field(min_length=1, max_length=60)
    layout: LayoutIn


class LayoutVersion(LayoutVersionIn):
    id: str
    created_at: str


class SandboxCreate(Model):
    """A build on a sample plot: "flat" ground, or the URL of a bundled sample splat."""

    name: str = Field(min_length=1, max_length=120)
    plot: str = Field(default="flat", min_length=1, max_length=500)


class SandboxUpdate(Model):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    plot: str | None = Field(default=None, min_length=1, max_length=500)


class Sandbox(SandboxCreate):
    id: str
    created_at: str
