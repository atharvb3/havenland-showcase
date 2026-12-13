import type { Block, MonthNormal } from "../api/types";
import { BARN, CISTERN_LITRES, GARDEN_BED_M2, TANK_LITRES } from "./sizes";
import { allRooms, eaveHeight, levelPlans, storeys } from "./plan";
import { isDwelling } from "./takeoff";

/**
 * Systems for a layout: does the place make the water and power its buildings need?
 *
 * Inputs are the layout's own geometry (roof areas from each building's plan, tanks placed,
 * solar kW placed), the site's measured rainfall (Open-Meteo/ERA5) and solar yield (NREL
 * PVWatts for the placed kW). Everything else is an assumption, listed with its value and why,
 * and editable in the panel. Nothing here is a forecast: it's a first sizing.
 */

export interface Assumptions {
  /** Share of rain on a roof that reaches the tank (losses to splash, first flush, evaporation). */
  runoff: number;
  peoplePerBedroom: number;
  /** Litres per person per day. */
  litresPerPersonDay: number;
  /**
   * kWh a year for an average US home (all household sizes). Each home is scaled from it by
   * its occupants, with EIA RECS's averages by household size (see RECS_KWH_BY_MEMBERS).
   */
  homeKwhYear: number;
  /** Envelope heat loss: W per m² per kelvin for walls, ceiling and windows. */
  wallU: number;
  ceilingU: number;
  windowU: number;
  /** Air changes per hour (leakage plus ventilation). */
  airChanges: number;
  /**
   * Heat delivered per unit of electricity, flat: used for cooling, and for heating only when
   * the station's monthly temperatures are unknown (otherwise heatPumpCopAt's curve applies).
   */
  heatPumpCop: number;
  /** Share of a home's electricity that isn't space heating or air conditioning. */
  nonHvacShare: number;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  runoff: 0.8,
  peoplePerBedroom: 2,
  litresPerPersonDay: 150,
  homeKwhYear: 10_566,
  wallU: 0.35,
  ceilingU: 0.2,
  windowU: 2.0,
  airChanges: 0.35,
  heatPumpCop: 3,
  nonHvacShare: 0.69,
};

/** Why each default is what it is (shown beside the inputs). */
export const ASSUMPTION_NOTES: Record<keyof Assumptions, string> = {
  runoff: "Typical for metal or tile roofs (0.75-0.95); lower for gravel or green roofs.",
  peoplePerBedroom: "Occupancy guess; set it to your household.",
  litresPerPersonDay:
    "A water-conscious household. US EPA puts average home use near 82 gallons (~310 L) per person a day.",
  homeKwhYear:
    "US EIA RECS 2020 (table CE2.1): the average US home used 10,566 kWh. Each home here is scaled by its occupants with the same table: 1 person 7,184, 2 people 10,648, 4 people 13,072, 6 or more 14,730 kWh. Efficient off-grid homes use far less.",
  wallU: "A well-insulated new wood-frame wall (about R-16 whole-wall). Older walls run 0.5-1.",
  ceilingU: "An attic insulated to about R-28. Uninsulated ceilings run near 2.",
  windowU:
    "Double-glazed windows and glass doors. Triple glazing is near 1; single glazing near 5.",
  airChanges: "Tight new homes 0.2-0.35; older, draughty homes 0.5-1.",
  heatPumpCop:
    "Used for cooling, and for heating only where the station's monthly temperatures are unknown. With them, heating follows a curve that falls in the cold (Staffell et al. 2012's air-source fit to field data). 1 for electric resistance heat.",
  nonHvacShare:
    "US EIA: in 2020 air conditioning was 19% and space heating 12% of household electricity, so 69% went to everything else. The year-round balance adds heating and cooling from this layout's own envelope instead.",
};

/**
 * Average electricity a US household used in 2020, kWh, by household members (1-5, then 6 or
 * more). Source: US EIA, Residential Energy Consumption Survey 2020, table CE2.1 "Annual
 * household site fuel consumption ... totals and averages" (released March 2023, revised
 * March 2024), electricity kWh per household using the fuel. All homes: 10,566 kWh.
 * https://www.eia.gov/consumption/residential/data/2020/c&e/pdf/ce2.1.pdf
 */
export const RECS_KWH_BY_MEMBERS = [7_184, 10_648, 12_120, 13_072, 14_336, 14_730] as const;
export const RECS_KWH_ALL_HOMES = 10_566;
export const RECS_SOURCE = "US EIA RECS 2020, table CE2.1";

/**
 * A home's electricity a year for this many occupants: the RECS average for that household
 * size (straight line between sizes, 1 to 6+), scaled by the assumed average home's kWh over
 * RECS's all-homes average, so editing "power per home" scales every home alike.
 */
export function homeKwh(people: number, a: Assumptions = DEFAULT_ASSUMPTIONS): number {
  const t = RECS_KWH_BY_MEMBERS;
  const p = Math.max(1, Math.min(t.length, people));
  const i = Math.min(t.length - 2, Math.floor(p) - 1);
  const kwh = t[i] + (t[i + 1] - t[i]) * (p - (i + 1));
  return (kwh * a.homeKwhYear) / RECS_KWH_ALL_HOMES;
}

/**
 * An air-source heat pump's COP at an outdoor temperature (°C): Staffell, Brett, Brandon and
 * Hawkes (2012), "A review of domestic heat pumps", Energy & Environmental Science 5, 9291-9306
 * (doi:10.1039/C2EE22653G), regression of air-source COP on the sink-source temperature
 * difference ΔT from field trials: COP = 6.81 - 0.121 ΔT + 0.000630 ΔT² (the coefficients as
 * PyPSA-Eur implements them). The sink is a low-temperature (floor or warm-air) supply that
 * rises as it gets colder, 30 - 0.5 × outdoor °C, and ΔT is held at 15 K or more, both as in
 * Ruhnau, Hirth and Praktiknjo (2019), "Time series of heat demand and heat pump efficiency
 * for energy system modeling", Scientific Data 6, 189. Never below 1 (resistance backup).
 */
export function heatPumpCopAt(outdoorC: number): number {
  const sink = 30 - 0.5 * outdoorC;
  // Past ΔT ≈ 96 K the quadratic turns back up (it reaches COP ≈ 1 there): hold it at its
  // minimum. The coldest months are an extrapolation of the field data toward resistance heat.
  const dt = Math.min(0.121 / (2 * 0.00063), Math.max(15, sink - outdoorC));
  return Math.max(1, 6.81 - 0.121 * dt + 0.00063 * dt * dt);
}

export const COP_CURVE_SOURCE =
  "Staffell et al. 2012 (Energy & Environmental Science), air-source COP from field trials, with a floor-heating supply temperature (Ruhnau et al. 2019)";

const fToC = (f: number) => ((f - 32) * 5) / 9;

/**
 * Each month's heating COP from the station's mean temperature, or null for a month whose
 * temperature is unknown. A month's mean hides its cold snaps, so the real COP on the coldest
 * nights is lower than this.
 */
export function monthlyHeatingCop(monthly: MonthNormal[]): (number | null)[] {
  return monthly.map((m) => (m.tavg_f == null ? null : heatPumpCopAt(fToC(m.tavg_f))));
}

/**
 * The season's heating COP: heat over power across the months with heating degree days,
 * weighted by those degree days. Null when any heating month's temperature is unknown.
 */
export function seasonalHeatingCop(monthly: MonthNormal[] | null | undefined): number | null {
  if (!monthly?.length) return null;
  const cops = monthlyHeatingCop(monthly);
  let heat = 0;
  let power = 0;
  for (let i = 0; i < monthly.length; i++) {
    const hdd = monthly[i].heating_degree_days ?? 0;
    if (hdd <= 0) continue;
    const cop = cops[i];
    if (cop == null) return null;
    heat += hdd;
    power += hdd / cop;
  }
  return power > 0 ? heat / power : null;
}

/**
 * Wire-to-water efficiency assumed for a well pump: the Nebraska Pumping Plant Performance
 * Criteria for an electric pumping plant, 0.885 water horsepower-hours per kWh (a 75%
 * efficient pump on an 88% efficient motor), i.e. 0.885 × 0.7457 ≈ 0.66. It's a target for
 * well-kept irrigation plants (University of Nebraska; see UGA Extension circular C965,
 * "Irrigation Pumping Plant Performance"); small domestic pumps often do worse, so the energy
 * here is a low estimate.
 */
export const PUMP_WIRE_TO_WATER = 0.885 * 0.7457;
export const PUMP_EFFICIENCY_SOURCE =
  "Nebraska Pumping Plant Performance Criteria for electric plants (0.885 whp-h/kWh, ≈66% wire to water)";

/**
 * kWh to lift a volume of water (litres) by a height (metres): ρ g h V over the pump's
 * wire-to-water efficiency. Lift only: drawdown while pumping and the pressure tank add more.
 */
export function liftKwh(litres: number, liftM: number, efficiency = PUMP_WIRE_TO_WATER): number {
  // 1 L of water weighs 1 kg; 9.80665 J per kg per metre; 3.6 MJ per kWh.
  return (litres * 9.80665 * liftM) / 3.6e6 / efficiency;
}

/** The heated buildings' heat-loss rate (W per kelvin) and what it's made of. */
export interface Envelope {
  wallM2: number;
  windowM2: number;
  ceilingM2: number;
  volumeM3: number;
  /** W/K: conduction through walls, ceiling and glass, plus air leakage. */
  ua: number;
}

/** Buildings counted as heated: dwellings (whatever their siding), and everything else but
 * greenhouses, garages and glass-walled buildings. */
const heated = (b: Block) =>
  !!b.plan &&
  (isDwelling(b.plan) || b.plan.materials.exterior !== "glass") &&
  !b.plan.rooms.every((r) => r.type === "greenhouse") &&
  !b.plan.rooms.every((r) => r.type === "garage");

export function envelope(blocks: Block[], a: Assumptions): Envelope {
  let wall = 0;
  let win = 0;
  let ceiling = 0;
  let volume = 0;
  for (const b of blocks.filter(heated)) {
    const p = b.plan!;
    // Every storey's glass; walls from the ground floor to the top floor's ceiling; the top
    // floor's ceiling; the heated rooms' volume (not the floor structures between them).
    const glass = levelPlans(p)
      .flatMap((v) => v.openings)
      .filter((o) => o.type === "window" || o.type === "glass_door")
      // A garage door in a heated building loses heat like a wall (an insulated door's
      // U is near a wall's), so it stays in the wall area.
      .reduce((sum, o) => sum + o.width * o.height, 0);
    const walls = 2 * (p.width + p.depth) * eaveHeight(p);
    // Glass siding (a sunroom-walled home): the whole wall loses heat as glass.
    if (p.materials.exterior === "glass") {
      win += walls;
    } else {
      wall += walls - glass;
      win += glass;
    }
    ceiling += p.width * p.depth;
    volume += p.width * p.depth * p.wall_height * storeys(p);
  }
  // 0.33 Wh per m³ per kelvin: the heat air carries out as it's replaced.
  const ua = a.wallU * wall + a.ceilingU * ceiling + a.windowU * win + 0.33 * a.airChanges * volume;
  return { wallM2: wall, windowM2: win, ceilingM2: ceiling, volumeM3: volume, ua };
}

/**
 * Heat the heated buildings need in a year, kWh, from heating degree days (°F-days, base
 * 65 °F): UA × degree days × 5/9 (to kelvin-days) × 24 h. Floor losses, sunshine through the
 * windows and heat from people and appliances are left out; the 65 °F base already assumes
 * some of those gains, so this is a first sizing, not an energy model.
 */
export function heatingKwhYear(env: Envelope, hddF: number): number {
  return (env.ua * hddF * (5 / 9) * 24) / 1000;
}

export interface SystemsInput {
  blocks: Block[];
  /** mm a year at the site, or null when unknown. */
  precipMmYear: number | null;
  /** PVWatts annual kWh for the placed solar, or null when there's none or it's unknown. */
  solarKwhYear: number | null;
  assumptions?: Assumptions;
}

export interface Systems {
  roofM2: number;
  harvestLYear: number | null;
  bedrooms: number;
  people: number;
  needLYear: number;
  /** Harvest ÷ need, or null when either side is unknown or zero. */
  waterCoverage: number | null;
  tanks: number;
  /** Buried cisterns (CISTERN_LITRES each), counted in the storage with the tanks. */
  cisterns: number;
  storageL: number;
  /** Days the full tanks last with no rain. */
  storageDays: number | null;
  homes: number;
  /** Each home's occupants and electricity (RECS by household size). */
  homeLoads: { name: string; people: number; kwhYear: number }[];
  solarKw: number;
  solarKwhYear: number | null;
  demandKwhYear: number;
  solarCoverage: number | null;
  /** Greenhouse floor area plus the garden blocks' raised beds. */
  growingM2: number;
}

/**
 * Plan-view roof area of a building: its footprint grown by the roof overhang on every side.
 * A barn's roof (BARN) sheds rain into the tanks too.
 */
export function roofArea(block: Block): number {
  if (block.type === "barn")
    return (BARN.width + 2 * BARN.overhang) * (BARN.depth + 2 * BARN.overhang);
  const p = block.plan;
  if (!p) return 0;
  const o = p.roof.overhang;
  return (p.width + 2 * o) * (p.depth + 2 * o);
}

export function computeSystems({
  blocks,
  precipMmYear,
  solarKwhYear,
  assumptions = DEFAULT_ASSUMPTIONS,
}: SystemsInput): Systems {
  const a = assumptions;
  const buildings = blocks.filter((b) => b.plan);
  const roofM2 = blocks.reduce((sum, b) => sum + roofArea(b), 0);
  // 1 mm of rain on 1 m² is 1 litre.
  const harvestLYear = precipMmYear == null ? null : roofM2 * precipMmYear * a.runoff;
  const bedrooms = buildings.reduce(
    (sum, b) => sum + allRooms(b.plan!).filter((r) => r.type === "bedroom").length,
    0,
  );
  const homeLoads = buildings
    .filter((b) => allRooms(b.plan!).some((r) => r.type === "bedroom"))
    .map((b) => {
      const people =
        allRooms(b.plan!).filter((r) => r.type === "bedroom").length * a.peoplePerBedroom;
      return { name: b.plan!.name, people, kwhYear: people > 0 ? homeKwh(people, a) : 0 };
    });
  const homes = homeLoads.length;
  const people = bedrooms * a.peoplePerBedroom;
  const needLDay = people * a.litresPerPersonDay;
  const needLYear = needLDay * 365;
  const tanks = blocks.filter((b) => b.type === "tank").length;
  const cisterns = blocks.filter((b) => b.type === "cistern").length;
  const storageL = tanks * TANK_LITRES + cisterns * CISTERN_LITRES;
  const solarKw = blocks
    .filter((b) => b.type === "solar_row")
    .reduce((sum, b) => sum + (b.kw ?? 0), 0);
  const demandKwhYear = homeLoads.reduce((sum, h) => sum + h.kwhYear, 0);
  const growingM2 =
    buildings.reduce(
      (sum, b) =>
        sum +
        b.plan!.rooms.filter((r) => r.type === "greenhouse").reduce((s, r) => s + r.w * r.d, 0),
      0,
    ) +
    blocks.filter((b) => b.type === "garden").length * GARDEN_BED_M2;
  return {
    roofM2,
    harvestLYear,
    bedrooms,
    people,
    needLYear,
    waterCoverage: harvestLYear != null && needLYear > 0 ? harvestLYear / needLYear : null,
    tanks,
    cisterns,
    storageL,
    storageDays: needLDay > 0 && storageL > 0 ? storageL / needLDay : null,
    homes,
    homeLoads,
    solarKw,
    solarKwhYear: solarKw > 0 ? solarKwhYear : null,
    demandKwhYear,
    solarCoverage:
      solarKw > 0 && solarKwhYear != null && demandKwhYear > 0
        ? solarKwhYear / demandKwhYear
        : null,
    growingM2,
  };
}
