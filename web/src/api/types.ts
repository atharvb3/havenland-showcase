import type { LandEdit } from "../terrain/edits";
import type { ScanRemoval } from "../scene/scanRemovals";
import type { BuildingPlan } from "../building/plan";

// Mirrors api/app/models.py.

export interface SplatAsset {
  name: string;
  url: string;
  size_bytes: number;
}

export interface Sourced<T> {
  value: T | null;
  unit?: string | null;
  source: string;
  retrieved_at: string;
  note?: string | null;
}

export interface Slope {
  mean_deg: number;
  max_deg: number;
  pct_under_8deg: number;
}

export interface SoilComponent {
  map_unit: string | null;
  component: string | null;
  drainage: string | null;
  farmland_class: string | null;
  hydrologic_group: string | null;
  pct_of_map_unit: number | null;
  /** NRCS "ENG - Septic Tank Absorption Fields": Not limited / Somewhat limited / Very limited. */
  septic_rating?: string | null;
  /** NRCS frost action (frost-heave potential): None, Low, Moderate, High. */
  frost_action?: string | null;
  /** Total air-dry plant production, lb/acre: unfavourable, normal and favourable years. */
  range_prod_low?: number | null;
  range_prod?: number | null;
  range_prod_high?: number | null;
  /** Nonirrigated pasture yield, animal-unit months per acre (high level of management). */
  pasture_aum_low?: number | null;
  pasture_aum?: number | null;
  pasture_aum_high?: number | null;
  pasture_crop?: string | null;
  /** NRCS ecological site, and its reference community's production (EDIT), lb/acre. */
  ecosite?: string | null;
  ecosite_prod_low?: number | null;
  ecosite_prod?: number | null;
  ecosite_prod_high?: number | null;
  /** Nonirrigated wheat, bushels per acre (high level of management). */
  wheat_bu?: number | null;
  wheat_crop?: string | null;
  /** The soil survey area's last revision (YYYY-MM-DD). */
  survey_date?: string | null;
}

export interface Solar {
  system_kw: number;
  annual_kwh: number;
  monthly_kwh: number[];
  capacity_factor: number;
}

/** PVWatts output for each hour of a typical year, per kW DC (api/app/adapters/pvwatts_hourly.py). */
export interface HourlySolar {
  /** The hours' time zone, hours from UTC (standard time). */
  tz: number;
  kwh_per_kw: number[];
}

/** One average home's electricity for each hour (api/app/adapters/loadprofile.py). */
export interface LoadProfile {
  county: string;
  gisjoin: string;
  tz: number;
  homes: number;
  models: number;
  total: number[];
  heating: number[];
  cooling: number[];
}

export interface OffGrid {
  solar: Sourced<HourlySolar>;
  load: Sourced<LoadProfile>;
}

export interface Climate {
  tmin_c: number;
  tmax_c: number;
  precip_mm_yr: number;
  frost_days_yr: number;
  years: string;
  /** Each month's average total, January first: FAO-56 reference evapotranspiration, rain, mm. */
  et0_mm_month?: number[] | null;
  precip_mm_month?: number[] | null;
  /** Air freezing index, °F-days: the full winters' average and the coldest one (and how many). */
  freezing_index_f_days?: number | null;
  freezing_index_max_f_days?: number | null;
  freezing_winters?: number | null;
}

export interface Nearby {
  water_km: number | null;
  water_name: string | null;
  /** The point is inside a mapped lake or pond. */
  on_water?: boolean | null;
  road_km: number | null;
  road_name: string | null;
  town: string | null;
  town_km: number | null;
  town_population: number | null;
}

/** FEMA flood zone + USDA Forest Service wildfire measures at the point. */
export interface Hazards {
  flood_zone: string | null;
  flood_zone_subtype: string | null;
  in_sfha: boolean | null;
  base_flood_elevation: number | null;
  base_flood_elevation_unit: string | null;
  base_flood_datum: string | null;
  wildfire_hazard_index: number | null;
  burn_probability: number | null;
  flame_over_4ft_probability: number | null;
}

/** A monitored well and its latest depth-to-water reading (USGS). */
export interface Well {
  id: string | null;
  name: string | null;
  distance_km: number;
  /** Where the well is, so a placed well can measure from it (older cached answers lack it). */
  lat?: number | null;
  lon?: number | null;
  depth_to_water_ft: number;
  measured: string | null;
  well_depth_ft: number | null;
  approved: boolean;
}

/** One month's 1991-2020 normals at the growing-season station. */
export interface MonthNormal {
  month: number;
  tavg_f: number | null;
  precip_in: number | null;
  snow_in: number | null;
  heating_degree_days: number | null;
  cooling_degree_days: number | null;
}

export interface Growing {
  station: string;
  station_id: string;
  station_km: number;
  station_elevation_m: number | null;
  /** "MM-DD", 1991-2020 median dates. */
  last_spring_frost: string | null;
  first_fall_frost: string | null;
  frost_free_days: number | null;
  last_hard_freeze: string | null;
  extreme_min_f: number | null;
  extreme_min_years: number;
  hardiness_zone: string | null;
  /** °F-days a year, base 65 °F. */
  heating_degree_days: number | null;
  cooling_degree_days: number | null;
  /** The same station's monthly normals; null when NOAA has none. */
  monthly?: MonthNormal[] | null;
}

export interface ClimateDecade {
  /** First year of the decade (2050 = the 2050s). */
  decade: number;
  tmax_f: number | null;
  tmin_f: number | null;
  days_ge95f: number | null;
  days_ge100f: number | null;
  frost_nights: number | null;
  precip_in: number | null;
  wettest_day_in: number | null;
  longest_dry_days: number | null;
}

export interface FutureClimate {
  area: string;
  area_kind: "watershed" | "county";
  area_id: string;
  /** 2010s, 2050s, 2080s. */
  ssp245: ClimateDecade[];
  ssp585: ClimateDecade[];
}

export interface Groundwater {
  radius_km: number;
  wells_with_levels: number;
  nearest: Well[];
  nearest_recent: Well | null;
}

export interface SiteFields {
  elevation_m: Sourced<number>;
  slope: Sourced<Slope>;
  soil: Sourced<SoilComponent[]>;
  solar_10kw: Sourced<Solar>;
  climate_10yr: Sourced<Climate>;
  nearby: Sourced<Nearby>;
  hazards: Sourced<Hazards>;
  groundwater: Sourced<Groundwater>;
  growing: Sourced<Growing>;
  future: Sourced<FutureClimate>;
  wind: Sourced<Wind>;
  seismic: Sourced<Seismic>;
  radon: Sourced<Radon>;
  frost: Sourced<Frost>;
  soil_frost: Sourced<SoilFrost>;
}

/** The design (100-year) air freezing index at the nearest NOAA station, 1981-2010, and the
 * footing depth for frost where a state's code sets one by county (Minnesota). */
export interface Frost {
  /** Null when no NOAA station is near but the state's code depth is known. */
  station_id: string | null;
  station: string | null;
  distance_km: number | null;
  station_elevation_m: number | null;
  /** The 100-year return period, °F-days. */
  design_afi_f_days: number | null;
  /** The 2-year return period: one winter in two. */
  typical_afi_f_days: number | null;
  record: string | null;
  /** The state rule's minimum footing depth for frost, ft (Minnesota Rules 1303.1600). */
  code_depth_ft?: number | null;
  code_zone?: string | null;
  code_county?: string | null;
  code_rule?: string | null;
  code_url?: string | null;
  code_published?: string | null;
  code_note?: string | null;
}

/** One winter (named by its spring) at an NRCS soil-temperature station: the deepest sensor
 * whose daily mean went below 32 °F (all above it too), and the next one down that didn't. */
export interface SoilFrostWinter {
  winter: number;
  /** Null: not even the shallowest sensor. */
  frozen_to_in: number | null;
  /** Null: the deepest sensor went below freezing too. */
  not_to_in: number | null;
}

export interface SoilFrostStation {
  triplet: string;
  name: string;
  network: string;
  distance_km: number;
  elevation_m: number | null;
  depths_in: number[];
  winters: SoilFrostWinter[];
}

export interface FrostReportWinter {
  winter: number;
  /** The deepest frost reported that winter and borne out by another report, inches. */
  peak_in: number;
  reports: number;
}

/** The nearest NWS NCRFC frost-depth site within 50 km (upper Midwest, 2004-2024). */
export interface FrostReportSite {
  nws_id: string;
  name: string;
  state: string;
  distance_km: number;
  winters: FrostReportWinter[];
  median_peak_in: number;
}

/** Measured soil freezing at up to three NRCS stations within 50 km, nearest first, and NWS
 * frost-depth reports where a site is near. */
export interface SoilFrost {
  stations: SoilFrostStation[];
  reports?: FrostReportSite | null;
}

/** EPA radon zone of the county under a site: 1 highest potential, 3 lowest. */
export interface Radon {
  zone: number;
  county: string;
  state: string;
}

export type FieldName = keyof SiteFields;
export const FIELD_NAMES: FieldName[] = [
  "elevation_m",
  "slope",
  "soil",
  "solar_10kw",
  "climate_10yr",
  "nearby",
  "hazards",
  "groundwater",
  "growing",
  "future",
  "wind",
  "seismic",
  "radon",
  "frost",
  "soil_frost",
];

/** ASCE 7-22 seismic design values (USGS), accelerations in g. */
export interface Seismic {
  sds: number | null;
  sd1: number | null;
  ss: number | null;
  s1: number | null;
  pgam: number | null;
  sdc: string | null;
  risk_category: string;
  site_class: string;
}

export interface WindMonth {
  month: number;
  mean_mph: number | null;
  calm_pct: number | null;
  prevailing: string | null;
}

/** Wind at the nearest NOAA station with hourly normals (1991-2020). */
export interface Wind {
  station: string;
  station_id: string;
  station_km: number;
  mean_mph: number | null;
  calm_pct: number | null;
  prevailing: string | null;
  /** Per octant (N … NW): average % of hours it was one of the two most common directions. */
  rose: Record<string, number>;
  months: WindMonth[];
}

export interface ParcelStats {
  area_m2: number;
  acres: number;
  perimeter_m: number;
  points: number;
  /** Whether the site's pin is inside the drawn boundary. */
  contains_site: boolean;
}

/** How a drawn parcel divides up by slope (API: /sites/{id}/parcel/slope). */
export interface ParcelSlope {
  area_m2: number;
  /** Shares in the gentle (<8°), moderate (8-15°), steep (15-25°), very steep classes. */
  shares: number[];
  buildable_m2: number;
  mean_deg: number;
  cell_m: number;
  source: string;
  retrieved_at: string;
}

/** NRCS's rating of a soil for one use, with the soil properties that limit it. */
export interface SoilRating {
  rating: string | null;
  reasons: string[];
}

export type SoilUse = "septic" | "dwelling" | "road" | "solar" | "pond" | "embankment";

/** One SSURGO map unit; the ratings describe its largest major component. */
export interface SoilUnit {
  mukey: string;
  symbol: string | null;
  name: string | null;
  farmland_class: string | null;
  component: string | null;
  pct_of_map_unit: number | null;
  drainage: string | null;
  hydrologic_group: string | null;
  /** Topsoil depth, cm: the O and A horizons where named, else the first layer (older surveys). */
  topsoil_cm?: number | null;
  topsoil_basis?: "horizons" | "surface layer" | null;
  /** NRCS ratings by use (the pond floor and dam fill ratings came later: maps cached before
   * them lack those two). */
  ratings: Record<"septic" | "dwelling" | "road" | "solar", SoilRating> &
    Partial<Record<"pond" | "embankment", SoilRating>>;
  /** Share of the drawn parcel, from the survey's polygons; null with no parcel. */
  parcel_pct: number | null;
}

export interface SoilMap {
  box: [number, number, number, number];
  units: SoilUnit[];
  features: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { mukey: string }>;
  parcel_unmapped_pct: number | null;
  source: string;
  retrieved_at: string;
  note: string | null;
}

export interface Site {
  id: string;
  name: string;
  lat: number;
  lon: number;
  splat_url?: string | null;
  created_at: string;
  /** The parcel's outline as [lon, lat] points (the ring closes itself), if drawn. */
  boundary?: [number, number][] | null;
  /** Area and perimeter computed from the boundary (on a sphere; not a surveyed figure). */
  parcel?: ParcelStats | null;
  /** When the boundary is a county's mapped parcel: which one, and what the county says. */
  parcel_source?: ParcelSource | null;
  /** What the land listing says, as entered (with when). */
  listing?: Listing | null;
  /** The listing against the county's records (computed by the API). */
  listing_check?: ListingCheck | null;
}

export interface ListingInput {
  url?: string | null;
  price_usd?: number | null;
  acres?: number | null;
  note?: string | null;
}

export interface Listing extends ListingInput {
  entered_at: string;
}

export interface ListingCheck {
  /** Listing price ÷ listing acres. */
  price_per_acre: number | null;
  /** Listing price ÷ the boundary's measured acres. */
  price_per_mapped_acre: number | null;
  /** (listing − assessor) ÷ assessor, in %. */
  vs_assessor_pct: number | null;
  vs_mapped_pct: number | null;
  notes: string[];
}

/** PATCH /sites/<id>: send only what changes; null clears. */
export interface SiteUpdate {
  name?: string;
  splat_url?: string | null;
  boundary?: [number, number][] | null;
  parcel_source?: ParcelSource | null;
  listing?: ListingInput | null;
}

/** A county's (or abroad, a cadastre's) mapped parcel, as the public parcel services describe
 * it (no owner names). */
export interface ParcelSource {
  parcel_id: string | null;
  /** Outside the US, the municipality or district. */
  county: string | null;
  /** The state or province code; "" where the country's record has none. */
  state: string;
  /** ISO 3166-1 alpha-2; absent on records saved before international parcels (all US). */
  country?: string;
  acres_assessor: number | null;
  legal: string | null;
  zoning: string | null;
  /** The assessor's land-use class, where the service gives it in words. */
  land_use?: string | null;
  /** The county's own page for the parcel, where the service links one. */
  record_url?: string | null;
  source: string;
  retrieved_at: string;
}

/** GET /parcels/at: the parcel under a point, with its outline and notes. */
export interface ParcelRecord extends ParcelSource {
  ring: [number, number][];
  acres_mapped: number;
  note: string | null;
}

export type BlockType =
  | "cabin"
  | "greenhouse"
  | "solar_row"
  | "tank"
  | "workshop"
  | "commons"
  | "tree"
  | "house"
  | "well"
  | "septic"
  | "barn"
  | "garden"
  | "cistern"
  | "driveway"
  | "garage"
  | "existing";

/** A building already on the land, from a mapped footprint (FEMA USA Structures). */
export interface ExistingBuilding {
  structure_id: string;
  /** The outline in metres around the block's position (x east, z south). */
  footprint: [number, number][];
  /** As the person sets it; null = unknown (only the outline is drawn). */
  storeys: number | null;
  added_storeys: number;
  storey_height: number;
  demolish: boolean;
  use?: string | null;
  area_m2?: number | null;
  /** Measured by FEMA's source, where it was; often unknown. */
  height_m?: number | null;
  source: string;
  /** The roof measured from USGS lidar, once accepted (see LidarRoof). */
  roof?: ExistingRoof | null;
}

export interface ExistingRoof {
  kind: "flat" | "shed" | "gable" | "hip" | "complex";
  pitch_deg: number | null;
  eave_height_m: number;
  ridge_height_m: number;
  ridge_bearing_deg: number | null;
  dataset: string;
  year: number | null;
}

/** Street-level photos round a point (Mapillary, CC BY-SA 4.0). */
export interface StreetPhotos {
  status: "ok" | "unknown";
  source: string;
  note: string | null;
  photos: {
    id: string;
    lon: number;
    lat: number;
    captured_at: string | null;
    compass_deg: number | null;
    facing: boolean;
    distance_m: number;
    thumb_url: string;
    page_url: string;
    creator: string | null;
  }[];
  retrieved_at: string;
}

/** A roof measured from the lidar over a footprint (api/app/lidar.py). */
export interface LidarRoof {
  status: "ok" | "unknown";
  source: string;
  note: string | null;
  dataset: string | null;
  year: number | null;
  points: number;
  density_m2: number | null;
  ground_m: number | null;
  eave_height_m: number | null;
  ridge_height_m: number | null;
  kind: ExistingRoof["kind"] | null;
  pitch_deg: number | null;
  ridge_bearing_deg: number | null;
  fit_rms_m: number | null;
  classified: boolean;
  retrieved_at: string;
}

export interface Block {
  id: string;
  type: BlockType;
  position: [number, number, number];
  rotation_y: number;
  scale: number;
  kw?: number | null;
  /** Buildings carry their own editable plan (Phase 7). */
  plan?: BuildingPlan | null;
  /** Remodel mode: the building as it stands, kept when the remodel started (plan = proposed). */
  baseline_plan?: BuildingPlan | null;
  /** Existing buildings (type "existing") carry their mapped footprint. */
  existing?: ExistingBuilding | null;
  /** Which phase of the project it's built in (1 first); none means the first. */
  phase?: number | null;
}

/** Per-site viewer settings saved with the layout (a v0 addition to the §7 schema). */
export interface SceneSettings {
  flip: boolean;
  /** null = use the estimate from the splat. */
  ground_y: number | null;
  /** Splat units per metre; phone scans are roughly metric, trained splats usually aren't. */
  units_per_m: number;
}

export type { LandEdit, LandShape } from "../terrain/edits";

export interface Layout {
  site_id?: string | null;
  sandbox_id?: string | null;
  blocks: Block[];
  /** Reshaping of the real land, in order (frame=land only; absent in older layouts). */
  land_edits?: LandEdit[];
  /** Boxes taken out of the site's splat scan (frame=scan only). */
  scan_removals?: ScanRemoval[];
  scene: SceneSettings;
  updated_at: string;
}

/** A named copy of a layout, to compare against or go back to. */
export interface LayoutVersion {
  id: string;
  name: string;
  created_at: string;
  layout: Omit<Layout, "updated_at" | "site_id" | "sandbox_id">;
}

/** A build on a sample plot (Sandbox mode): no location, no data calls. */
export interface Sandbox {
  id: string;
  name: string;
  /** "flat" for a flat ground plane, or a splat URL. */
  plot: string;
  created_at: string;
}

/** Whose layout is open: a site's (on its scan, or on the real land) or a sandbox build's. */
export type LayoutOwner =
  { kind: "site"; id: string; frame: "scan" | "land" } | { kind: "sandbox"; id: string };

/** Phase 5: plain-English site brief from a local model, every number checked against facts. */
export interface Brief {
  site_id: string;
  model: string;
  markdown: string;
  generated_at: string;
  facts: string[];
  numbers_checked: number;
  removed_numbers: string[];
  attempts: number;
}

/** Phase 6: real land around a point (free USGS path). */
export interface Land {
  lat: number;
  lon: number;
  radius_m: number;
  retrieved_at: string;
  dem: { url: string; n: number; min_m: number; max_m: number; center_m: number; source: string };
  imagery: { url: string; size_px: number; source: string } | null;
  note: string | null;
}

/** Trees on the parcel from the canopy height map: [east m, south m, height m, crown radius m]. */
export interface LandTrees {
  lat: number;
  lon: number;
  radius_m: number;
  retrieved_at: string;
  source: string;
  trees: [number, number, number, number][];
  note: string | null;
}

export interface ClientConfig {
  /** Google Photorealistic 3D Tiles: set up or not, and this month's sessions against the cap. */
  google_3d: { enabled: boolean; used_this_month: number; monthly_cap: number };
  /** Which optional keys the server has set (never the keys). */
  keys?: { nrel: boolean; opentopo: boolean; google_maps: boolean; mapillary: boolean };
  ollama_model?: string | null;
  /** Whether the server can send alert emails (SMTP set in its .env). */
  email_alerts?: boolean;
}

/** One counted Google 3D Tiles session: the key to stream tiles with. */
export interface Google3dSession {
  key: string;
  used_this_month: number;
  monthly_cap: number;
}

/** How a site suits each intended use: pass / watch / fail checks on its own data. */
export type FitStatus = "pass" | "watch" | "fail" | "unknown";
export interface FitCheck {
  id: string;
  label: string;
  status: FitStatus;
  value: string;
  rule: string;
  source: string | null;
  /** What to ask or do about a watch, fail or unknown (rule-based plain words); null on a pass. */
  next_step?: string | null;
}
export interface UseFit {
  use: "homestead" | "food" | "solar" | "community";
  title: string;
  checks: FitCheck[];
  passes: number;
  watches: number;
  fails: number;
  unknowns: number;
}
export interface FitReport {
  uses: UseFit[];
  note: string;
}

/** Place search results (OpenStreetMap Nominatim, or typed coordinates read locally). */
export interface Place {
  name: string;
  label: string;
  lat: number;
  lon: number;
  bbox: number[] | null;
  kind: string | null;
  /**
   * For a typed US street address: "exact" when the place carries the house number and street,
   * "approximate" when it's somewhere else (another street, or the town). null otherwise.
   */
  match?: "exact" | "approximate" | null;
}
export interface GeocodeResult {
  query: string;
  places: Place[];
  source: string;
  attribution: string | null;
}

/** Mapped limits on building (api/app/constraints.py): rings of [lon, lat], read even-odd. */
export interface ConstraintLayer {
  status: "ok" | "unknown";
  areas: { kind: "flood" | "wetland"; label: string; rings: [number, number][][] }[];
  source: string;
  note: string | null;
}

export interface PowerLayer {
  status: "ok" | "unknown";
  source: string;
  note: string | null;
  lines: { kind: string; voltage_kv: number | null; points: [number, number][] }[];
  points: { kind: string; lon: number; lat: number }[];
}

/** Power lines round a point: HIFLD transmission lines, OpenStreetMap local lines and poles. */
/** A plant from USDA PLANTS that suits a site's climate (see api/app/plants.py). */
export interface Plant {
  symbol: string;
  name: string | null;
  scientific: string;
  habits: string[];
  native_l48: boolean;
  min_temp_f: number;
  frost_free_days_min: number | null;
  precip_min_in: number | null;
  precip_max_in: number | null;
  height_ft: number | null;
  drought: string | null;
  water_use: string | null;
  shade: string | null;
  growth_rate: string | null;
  fire_resistant: string | null;
  toxicity: string | null;
  bloom: string | null;
  /** Whether the site's yearly rain meets the plant's minimum; null when unknown. */
  on_rain: boolean | null;
}

export interface PlantList {
  status: "ok" | "unknown";
  source: string;
  retrieved_at: string | null;
  note: string | null;
  min_temp_f: number;
  frost_free_days: number | null;
  precip_in: number | null;
  total: number;
  suited: number;
  plants: Plant[];
}

/** GET /garden/guide: MU Extension's planting guide (G6201 Table 1), see api/app/garden_guide.py. */
export interface GuideAmount {
  lo: number;
  hi: number;
  unit: "feet" | "plants" | "hills" | "crowns" | "slips";
}

export interface GuideCrop {
  crop: string;
  season: "cool" | "warm" | "perennial";
  /** A person's amount for fresh use, and for processing (canning, freezing, storing). */
  fresh: GuideAmount | null;
  processing: GuideAmount | null;
  /** Inches between rows (hand-cultivated) and between plants or hills in the row. */
  row_in: number | null;
  plant_in: number | null;
  days_lo: number | null;
  days_hi: number | null;
  /** Perennials: years to the first harvest. */
  years: number | null;
}

/** Staple foods (api/app/staples.py): per person per year (USDA ERS) and published yields. */
export interface Staples {
  per_person: {
    food: string;
    amount: number | null;
    unit: string;
    year: number | null;
    source: string;
    url: string;
  }[];
  yields: {
    key: string;
    amount: number;
    unit: string;
    basis: string;
    source: string;
    url: string;
  }[];
  retrieved_at: string;
  note: string;
}

export interface GardenGuide {
  status: "ok" | "unknown";
  source: string;
  url: string;
  retrieved_at: string | null;
  note: string | null;
  crops: GuideCrop[];
}

export interface Utilities {
  lat: number;
  lon: number;
  radius_m: number;
  transmission: PowerLayer;
  local: PowerLayer;
  retrieved_at: string;
}

/** NOAA Atlas 14 design storm depths at a point: depths_mm[i] is for aris[i] years. */
export interface Rainfall {
  status: "ok" | "unknown";
  source: string;
  note: string | null;
  volume: string | null;
  project_area: string | null;
  aris: number[];
  durations: { label: string; minutes: number; depths_mm: number[] }[];
  retrieved_at: string;
}

export interface WellLog {
  id: string | null;
  year: number | null;
  depth_ft: number | null;
  water_ft: number | null;
  yield_gpm: number | null;
  use: string | null;
  log_url: string | null;
  miles: number | null;
  located: string | null;
}

export interface WellStat {
  n: number;
  median: number | null;
  low: number | null;
  high: number | null;
  min: number | null;
  max: number | null;
  values: number[] | null;
}

/** Drillers' reports for the water wells around a point (GET /wells/nearby). */
export interface ProtectedArea {
  name: string | null;
  designation: string | null;
  owner_type: string | null;
  manager: string | null;
  manager_type: string | null;
  access: string | null;
  gap_status: string | null;
  category: string | null;
}

/** Public or protected land at a point (USGS PAD-US). */
export interface Protected {
  status: "public" | "easement" | "none" | "unknown";
  areas: ProtectedArea[];
  warning: string | null;
  source: string;
  retrieved_at: string;
  note: string | null;
}

/** A hospital or fire station near the site, with its drive by road (OSM + OSRM). */
export interface EmergencyPlace {
  kind: "hospital" | "fire_station";
  name: string | null;
  lat: number;
  lon: number;
  er: boolean | null;
  straight_km: number;
  drive_km: number | null;
  drive_min: number | null;
  osm: string;
}

/** How far help is: the nearest ER and fire station by road. */
export interface Emergency {
  hospitals: EmergencyPlace[];
  fire_stations: EmergencyPlace[];
  er: EmergencyPlace | null;
  fire: EmergencyPlace | null;
  iso_unprotected: boolean | null;
  routed: boolean;
  source: string;
  retrieved_at: string;
  note: string | null;
}

/** One water right from a state's records (no owner). */
export interface WaterRight {
  number: string | null;
  name: string | null;
  status: string | null;
  kind: string | null;
  priority: string | null;
  uses: string | null;
  source: string | null;
  flow_cfs: number | null;
  volume_af: number | null;
  acres: number | null;
  link: string | null;
  miles: number | null;
}

/** Water rights used on the land at a point, and diverted within a mile. */
export interface WaterRights {
  status: "ok" | "none" | "unknown";
  state: string | null;
  source: string | null;
  places_of_use: boolean;
  here: WaterRight[];
  nearby: WaterRight[];
  radius_miles: number;
  large_here: number;
  notes: string[];
  retrieved_at: string;
}

export interface WellsNearby {
  status: "ok" | "none" | "unknown";
  state: string | null;
  source: string | null;
  radius_miles: number | null;
  count: number;
  depth_ft: WellStat | null;
  water_ft: WellStat | null;
  yield_gpm: WellStat | null;
  years: [number, number, number] | null;
  uses: Record<string, number>;
  nearest: WellLog[];
  notes: string[];
  retrieved_at: string;
}

export interface AccountSettings {
  units: "us" | "metric";
  theme: "auto" | "light" | "dark";
  /** Where the map opens: lat, lon, zoom. */
  home: [number, number, number] | null;
  default_state: string | null;
  household: number | null;
  scout: Record<string, unknown> | null;
  email_updates: boolean;
  /** Show the made-up example people and listings (always badged). */
  show_examples: boolean;
}

/** A licence number checked against the state's open record (api/app/licences.py). */
export interface LicenceCheck {
  status: "verified" | "inactive" | "not_found" | "no_source" | "unknown";
  state: string | null;
  kind: "builder" | "agent" | "designer" | "architect" | "engineer";
  number: string;
  source: string | null;
  source_url: string | null;
  record_status: string | null;
  expires: string | null;
  name_matches: boolean | null;
  checked_at: string;
  note: string | null;
}

export interface BuilderProfile {
  trades: string[];
  area: string | null;
  licence: string | null;
  licence_state?: string | null;
  /** The builder says their state doesn't license their trade. */
  no_state_licence?: boolean;
  about: string | null;
  licence_check?: LicenceCheck | null;
}

/** A plain-English zoning question answered from the ordinance's words (api/app/zoning_qa.py). */
export interface ZoningAnswer {
  status: "answered" | "not_in_text" | "unverified" | "no_ordinance" | "unknown";
  question: string;
  answer: string | null;
  quotes: { page: number; text: string; url: string | null }[];
  pages: number[];
  doc: string | null;
  edition: string | null;
  url: string | null;
  district: string | null;
  jurisdiction: string | null;
  model: string | null;
  removed_numbers: string[];
  note: string | null;
  answered_at: string;
}

/** A listing description drafted from the land report (api/app/listing_ai.py). */
export interface ListingDraft {
  text: string;
  model: string;
  attempts: number;
  removed_numbers: string[];
  removed_sentences: string[];
  facts: string[];
  generated_at: string;
}

/** A listings search kept to be told about new matches. */
export interface SearchIn {
  kind?: ListingKind | null;
  state?: string | null;
  q?: string | null;
  min_price?: number | null;
  max_price?: number | null;
}

export interface SavedSearch extends SearchIn {
  id: string;
  created_at: string;
  /** Listings matching it posted since it was last looked at. */
  new: number;
}

export type ProfileType = "regular" | "builder" | "agent" | "designer" | "supplier";

export interface ProjectIn {
  title: string;
  description: string;
  site_id: string | null;
  lat: number;
  lon: number;
  place: string | null;
  state: string | null;
  budget_low: number | null;
  budget_high: number | null;
  bids_due: string | null;
  trades: string[];
  /** What the owner wants bids for (build alone if not given). */
  wants?: BidKind[];
}

/** A build bid (builders), a design bid (designers) or a materials quote (suppliers). */
export type BidKind = "build" | "design" | "supply";

export interface BidIn {
  amount_usd: number;
  weeks: number | null;
  includes: string;
  note: string;
  /** How long the price holds (quotes, mostly). */
  valid_until?: string | null;
}

export interface Bid extends BidIn {
  id: string;
  project_id: string;
  kind?: BidKind;
  /** Whoever bid: a builder, designer or supplier. */
  builder: { id: string; name: string; type: ProfileType; listed?: boolean };
  status: "pending" | "accepted" | "declined" | "withdrawn";
  created_at: string;
  updated_at: string;
  licence: string | null;
  licence_state: string | null;
  licence_status: string | null;
  licence_source: string | null;
  no_state_licence: boolean;
  discipline?: Discipline | null;
  firm?: string | null;
  scam_flags: { id: string; reason: string }[];
}

/** A project builders bid on (api/app/projects.py). */
export interface Project extends ProjectIn {
  id: string;
  owner: { id: string; name: string; type: ProfileType };
  status: "open" | "awarded" | "closed";
  created_at: string;
  updated_at: string;
  bid_count: number;
  counts?: Partial<Record<BidKind, number>>;
  /** The kinds of bid it takes now. */
  taking?: BidKind[];
  bids: Bid[];
  mine: boolean;
  /** The owner's "bids due" date has passed: no new bids. */
  past_due?: boolean;
  /** Whether the viewer can message the owner now (null for the owner or signed out). */
  owner_reachable?: boolean | null;
}

/** A stage of the build on a project's build board. */
export interface BuildStage {
  id: string;
  title: string;
  status: "not_started" | "under_way" | "done";
  done_on: string | null;
  updated_at: string;
}

export interface BuildUpdate {
  id: string;
  author: { id: string; name: string; type: ProfileType };
  body: string;
  stage_id: string | null;
  photos: string[];
  created_at: string;
  /** Payment warning signs, for the reader only. */
  scam_flags: { id: string; reason: string }[];
  mine: boolean;
  /** Shown on the public record (the owner's choice). */
  on_record: boolean;
}

/** The shared board of an awarded project (owner and builder; anyone once it's public). */
export interface BuildBoard {
  project_id: string;
  title: string;
  owner: { id: string; name: string; type: ProfileType };
  /** null once the builder's account is deleted. */
  builder: { id: string; name: string; type: ProfileType } | null;
  site_id: string | null;
  place: string | null;
  stages: BuildStage[];
  updates: BuildUpdate[];
  public: boolean;
  finished_on: string | null;
  role: "owner" | "builder" | "viewer";
  /** The crew's only: change orders (newest first) and the sums. */
  changes?: ChangeOrder[];
  contract?: Contract | null;
}

/** A proposed change to the work: price and days added (negative: taken off), as entered. */
export interface ChangeIn {
  title: string;
  detail: string;
  cost_usd: number;
  days: number;
}

export interface ChangeOrder extends ChangeIn {
  id: string;
  author: { id: string; name: string; type: ProfileType };
  status: "proposed" | "accepted" | "declined" | "withdrawn";
  created_at: string;
  decided_at: string | null;
  decided_by: { id: string; name: string; type: ProfileType } | null;
  mine: boolean;
  scam_flags: { id: string; reason: string }[];
}

/** The accepted bid plus the accepted change orders. */
export interface Contract {
  bid_usd: number;
  bid_weeks: number | null;
  changes_usd: number;
  changes_days: number;
  total_usd: number;
  proposed: number;
}

export interface AgentProfile {
  brokerage: string | null;
  licence: string | null;
  licence_state: string | null;
  area: string | null;
  about: string | null;
  licence_check?: LicenceCheck | null;
}

export type Discipline = "architect" | "designer" | "engineer";

/** Architects and engineers (licensed titles) and building designers. */
export interface DesignerProfile {
  discipline: Discipline;
  firm: string | null;
  services: string[];
  area: string | null;
  licence: string | null;
  licence_state: string | null;
  about: string | null;
  licence_check?: LicenceCheck | null;
}

/** Materials, kits and equipment. */
export interface SupplierProfile {
  business: string | null;
  supplies: string[];
  area: string | null;
  delivers: boolean;
  about: string | null;
}

/** What the directory shows, once the person turns it on. */
export interface PublicProfile {
  listed: boolean;
  /** Whether signed-in people can message them. */
  messages: boolean;
  state: string | null;
  area: string | null;
  about: string | null;
  interests: ("buying" | "selling" | "building")[];
  show_email: boolean;
  phone: string | null;
  website: string | null;
}

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  role: ProfileType;
  created_at: string;
  settings: AccountSettings;
  builder: BuilderProfile | null;
  agent: AgentProfile | null;
  designer?: DesignerProfile | null;
  supplier?: SupplierProfile | null;
  public: PublicProfile;
  /** Reviews reports (HAVENLAND_ADMINS on the server). */
  admin?: boolean;
}

export type ReportKind = "message" | "conversation" | "listing" | "person";
export type ReportReason =
  "scam" | "harassment" | "spam" | "discrimination" | "inappropriate" | "other";

/** A report, as an admin sees it: with a copy of what was reported. */
export interface Report {
  id: string;
  kind: ReportKind;
  target_id: string;
  about: string | null;
  about_name: string | null;
  reporter: string | null;
  reason: ReportReason;
  note: string | null;
  copy: Record<string, unknown>;
  status: "open" | "resolved";
  created_at: string;
  resolved_at: string | null;
  resolution: string | null;
}

/** Someone in the directory (api/app/market.py); example=true for the made-up ones. */
export interface Person {
  id: string;
  name: string;
  type: ProfileType;
  state: string | null;
  area: string | null;
  about: string | null;
  interests: string[];
  trades: string[];
  brokerage: string | null;
  licence: string | null;
  licence_state: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  joined: string;
  licence_status: LicenceCheck["status"] | null;
  licence_source: string | null;
  licence_source_url: string | null;
  licence_checked: string | null;
  licence_expires: string | null;
  licence_name_matches: boolean | null;
  no_state_licence: boolean;
  /** Designers: architect, designer or engineer. */
  discipline?: Discipline | null;
  /** A designer's firm or a supplier's business. */
  firm?: string | null;
  /** Suppliers: whether they deliver. */
  delivers?: boolean | null;
  listings: number;
  /** Whether they take messages. */
  messages: boolean;
  example: boolean;
}

/** The other person in a conversation. */
export interface MessageOther {
  id: string;
  name: string;
  type: ProfileType;
}

/** A conversation in my inbox (api/app/messages.py). */
export interface Conversation {
  id: string;
  other: MessageOther;
  /** request_in: someone wrote and I haven't answered; request_out: I wrote, no reply yet. */
  state: "request_in" | "request_out" | "open";
  listing_id: string | null;
  listing_title: string | null;
  last: string | null;
  last_at: string;
  unread: number;
}

export interface ChatMessage {
  id: string;
  sender: string;
  body: string;
  sent_at: string;
  /** Scam warning signs in a message to me (api/app/scam.py). */
  flags: { id: string; reason: string }[];
}

export interface Thread extends Conversation {
  messages: ChatMessage[];
  can_send: boolean;
  why_not: string | null;
  /** What to do, when a message to me shows warning signs. */
  scam_advice: string | null;
}

export type ListingKind = "land" | "home" | "land_with_plans";
export type ListingStatus = "active" | "pending" | "sold" | "withdrawn";

export interface MarketListingIn {
  title: string;
  kind: ListingKind;
  status: ListingStatus;
  price_usd: number | null;
  acres: number | null;
  lat: number;
  lon: number;
  place: string | null;
  state: string | null;
  site_id: string | null;
  description: string;
}

/** A place for sale on Havenland; example=true for the made-up ones. */
export interface MarketListing extends MarketListingIn {
  id: string;
  lister: {
    id: string;
    name: string;
    type: ProfileType;
    brokerage: string | null;
    /** In the directory (a link to their profile opens). */
    listed?: boolean;
    /** Takes messages. */
    messages?: boolean;
  };
  created_at: string;
  updated_at: string;
  example: boolean;
  /** Photo ids, cover first (see api.photoUrl). */
  photos: string[];
  /** The saved site it came from has a 3D scan to walk through. */
  scan?: boolean;
}

/** One piece of land for sale, as its public source publishes it (api/app/land_sales.py). */
export interface ForSale {
  source: string;
  state: string;
  county: string | null;
  parcel_number: string | null;
  acres: number | null;
  price: number | null;
  current_bid: number | null;
  bids: number | null;
  ends: string | null;
  plss: string | null;
  title: string | null;
  url: string;
  note: string | null;
}

export interface LandSales {
  items: ForSale[];
  source: string;
  retrieved_at: string;
  note: string | null;
}

export interface SalePage {
  name: string;
  covers: string;
  what: string;
  format: string;
  url: string;
  checked: string;
}

/** One fact read from a listing or document, with the words around it. */
export interface IntakeFound {
  value: string;
  context: string;
}

/** Facts read from pasted text or a PDF (POST /intake/text, /intake/pdf). */
export interface Intake {
  parcel_numbers: IntakeFound[];
  acres: IntakeFound[];
  prices: IntakeFound[];
  addresses: IntakeFound[];
  county: string | null;
  state: string | null;
  legal_description: string | null;
  calls: number;
  plss: IntakeFound[];
  chars: number;
  pages: number | null;
  note: string | null;
  /** Pages read from a scan by the local vision model, and what it read. */
  scanned_pages?: number[];
  scan_model?: string | null;
  scan_text?: string | null;
}

/** A parcel found by its number (GET /parcels/by-number). */
export interface ParcelSearch {
  record: ParcelRecord | null;
  lat: number | null;
  lon: number | null;
  searched: string[];
  not_searched: string[];
  /** Other counties with a parcel of this number (a named county's search shows only its own). */
  elsewhere?: string[];
}

export interface ZoningCitation {
  doc: string;
  edition: string;
  url: string;
  section: string;
  page: string;
}

export interface ZoningRule {
  id: string;
  label: string;
  value: number | null;
  unit: string | null;
  text: string;
  cite: ZoningCitation;
}

/** Zoning at a point (GET /zoning): the district and its cited rules, or why it's unknown. */
export interface Zoning {
  status: "zoned" | "unzoned" | "no_county_zoning" | "unknown";
  county: string | null;
  jurisdiction: string | null;
  district: string | null;
  district_name: string | null;
  source: string | null;
  rules: ZoningRule[];
  other_rules: ZoningRule[];
  notes: string[];
  licence: string | null;
  retrieved_at: string;
}

/** One layer of a land scout: a value per cell (row-major from the north-west), or unknown. */
export interface ScoutLayer {
  status: "ok" | "unknown";
  source: string;
  note: string | null;
  values: (number | null)[];
}

export type ScoutLayerId =
  | "slope_pct"
  | "gentle_share"
  | "flood_share"
  | "wetland_share"
  | "burn_prob"
  | "septic_share"
  | "prime_share"
  | "road_m"
  | "town_km";

/** What the land is like across an area, cell by cell (GET /scout). */
export interface Scout {
  box: [number, number, number, number];
  cols: number;
  rows: number;
  cell_m: number;
  layers: Partial<Record<ScoutLayerId, ScoutLayer>>;
  retrieved_at: string;
}

export interface Constraints {
  lat: number;
  lon: number;
  radius_m: number;
  flood: ConstraintLayer;
  wetlands: ConstraintLayer;
  retrieved_at: string;
}
