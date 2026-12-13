import { useState } from "react";
import { YearRoundView } from "./YearRoundView";
import type { Block, MonthNormal } from "../api/types";
import {
  ASSUMPTION_NOTES,
  computeSystems,
  COP_CURVE_SOURCE,
  DEFAULT_ASSUMPTIONS,
  envelope,
  heatingKwhYear,
  liftKwh,
  PUMP_EFFICIENCY_SOURCE,
  RECS_SOURCE,
  seasonalHeatingCop,
  type Assumptions,
} from "../building/systems";
import {
  annualRainfall,
  monthlyRain,
  placedWellAt,
  solarText,
  wellReading,
  type SolarYield,
  type WellReading,
} from "../building/siteInputs";
import { yearRound } from "../building/yearRound";
import { layoutGutters, storageNeeded } from "../building/rainwater";
import { useLayoutStore } from "../store/layout";
import { useActiveSite, useSiteStore } from "../store/site";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const pct = (x: number) => `${fmt(x * 100)}%`;

/** A thin bar: how much of a need the place covers (green at 100%+). */
function Meter({ share }: { share: number }) {
  const w = Math.min(1, share);
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
      <div
        className={`h-full rounded-full ${share >= 1 ? "bg-[#7cc2aa]" : share >= 0.5 ? "bg-[#d8b25a]" : "bg-[#d77a5f]"}`}
        style={{ width: `${w * 100}%` }}
      />
    </div>
  );
}

const LABELS: Record<keyof Assumptions, [string, string, number]> = {
  runoff: ["Roof runoff share", "", 0.05],
  peoplePerBedroom: ["People per bedroom", "", 0.5],
  litresPerPersonDay: ["Water per person", "L/day", 10],
  homeKwhYear: ["Power per average home", "kWh/yr", 500],
  wallU: ["Wall U-value", "W/m²K", 0.05],
  ceilingU: ["Ceiling U-value", "W/m²K", 0.05],
  windowU: ["Window U-value", "W/m²K", 0.1],
  airChanges: ["Air changes", "per h", 0.05],
  heatPumpCop: ["Heat pump COP, flat", "COP", 0.1],
  nonHvacShare: ["Power not for heating or cooling", "share", 0.01],
};

const done = <T,>(f: { status: string; data?: T } | undefined): T | null =>
  f?.status === "done" ? (f.data ?? null) : null;

/**
 * Water and power for the layout on this site: roofs × measured rainfall vs. what the bedrooms'
 * people need, tank storage, a placed well, and placed solar (PVWatts) vs. the homes' use.
 * Assumptions are listed and editable; site numbers carry their sources.
 */
export function SystemsPanel({ blocks, solar }: { blocks: Block[]; solar: SolarYield }) {
  const fields = useSiteStore((s) => s.fields);
  const site = useActiveSite();
  const owner = useLayoutStore((s) => s.owner);
  const climate = done(fields.climate_10yr);
  const growing = done(fields.growing);
  const groundwater = done(fields.groundwater);
  const hdd = growing?.value?.heating_degree_days ?? null;
  const [a, setA] = useState<Assumptions>(DEFAULT_ASSUMPTIONS);
  const [open, setOpen] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);
  const monthly = growing?.value?.monthly ?? null;
  const rain = annualRainfall(growing, climate);
  const s = computeSystems({
    blocks,
    precipMmYear: rain.mmYear,
    solarKwhYear: solar.state === "known" ? solar.annualKwh : null,
    assumptions: a,
  });
  const hasWell = blocks.some((b) => b.type === "well");
  const onLand = owner?.kind === "site" && owner.frame === "land";
  const well = hasWell ? wellReading(groundwater, placedWellAt(blocks, site, onLand)) : null;
  if (!s.roofM2 && !s.storageL && !s.solarKw && !hasWell) return null;

  return (
    <div className="space-y-2.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Systems</div>

      <div>
        <div className="flex justify-between">
          <span>Rain off the roofs</span>
          <span>
            {s.harvestLYear == null ? "unknown" : `${fmt(s.harvestLYear / 1000, 1)} m³/yr`}
          </span>
        </div>
        <div className="text-[11px] text-white/50">
          {fmt(s.roofM2)} m² of roof ×{" "}
          {rain.mmYear == null ? "unknown rainfall" : `${fmt(rain.mmYear)} mm/yr`} × {a.runoff}{" "}
          runoff. Rainfall: {rain.label}
          {rain.retrieved ? `, ${rain.retrieved}` : ""}.
        </div>
        {s.people > 0 && (
          <>
            <div className="mt-1 flex justify-between">
              <span>
                Need for {fmt(s.people)} {s.people === 1 ? "person" : "people"}
              </span>
              <span>{fmt(s.needLYear / 1000, 1)} m³/yr</span>
            </div>
            {s.waterCoverage != null && (
              <>
                <Meter share={s.waterCoverage} />
                <div className="mt-0.5 text-[11px] text-white/60">
                  Roofs cover {pct(s.waterCoverage)} of the water need
                  {s.waterCoverage < 1 &&
                    (hasWell
                      ? "; the well supplies the rest"
                      : "; the rest from a well, more roof, or less use")}
                  .
                </div>
              </>
            )}
          </>
        )}
        {s.tanks + s.cisterns > 0 && (
          <div className="mt-1 flex justify-between">
            <span>
              {[
                s.tanks && (s.tanks === 1 ? "1 tank" : `${s.tanks} tanks`),
                s.cisterns && (s.cisterns === 1 ? "1 cistern" : `${s.cisterns} cisterns`),
              ]
                .filter(Boolean)
                .join(" + ")}{" "}
              hold{s.tanks + s.cisterns === 1 ? "s" : ""}
            </span>
            <span>
              {fmt(s.storageL / 1000, 1)} m³
              {s.storageDays != null && ` · ${fmt(s.storageDays)} days`}
            </span>
          </div>
        )}
      </div>

      <RainToTank
        blocks={blocks}
        months={monthlyRain(growing, climate)}
        runoff={a.runoff}
        needLYear={s.needLYear}
        haveL={s.storageL}
      />

      {well && (
        <WellSupply
          well={well}
          shortfallL={wellShortfall(blocks, monthly, a, s.needLYear, s.harvestLYear)}
        />
      )}

      {s.solarKw > 0 && (
        <div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0">Solar ({fmt(s.solarKw, s.solarKw % 1 ? 1 : 0)} kW)</span>
            <span className={`text-right ${solar.state === "known" ? "" : "text-white/70"}`}>
              {solarText(solar, (n) => fmt(n))}
            </span>
          </div>
          {solar.state === "unknown" && (
            <div className="text-[11px] text-white/50">
              {solar.source} gave no estimate, so how much of the use solar covers is unknown.
            </div>
          )}
          {s.homes > 0 && (
            <>
              <div className="flex justify-between text-white/70">
                <span>
                  Use of {s.homes} home{s.homes > 1 ? "s" : ""}
                </span>
                <span>{fmt(s.demandKwhYear)} kWh/yr</span>
              </div>
              <div className="text-[11px] text-white/50">
                {s.homeLoads
                  .map(
                    (h) =>
                      `${h.name}: ${fmt(h.people, h.people % 1 ? 1 : 0)} people, ${fmt(h.kwhYear)}`,
                  )
                  .join(" · ")}{" "}
                kWh/yr. Assumed: the average US home of that size ({RECS_SOURCE}).
              </div>
              {s.solarCoverage != null && (
                <>
                  <Meter share={s.solarCoverage} />
                  <div className="mt-0.5 text-[11px] text-white/60">
                    Solar covers {pct(s.solarCoverage)} of a year's use (before storage losses).
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      <Heating
        blocks={blocks}
        a={a}
        hdd={hdd}
        seasonalCop={seasonalHeatingCop(monthly)}
        extremeMinF={growing?.value?.extreme_min_f ?? null}
        station={growing?.value?.station ?? null}
      />

      {s.growingM2 > 0 && (
        <div className="flex justify-between">
          <span>Greenhouse growing area</span>
          <span>{fmt(s.growingM2)} m²</span>
        </div>
      )}

      {monthly && (s.people > 0 || s.solarKw > 0) && (
        <div className="rounded bg-white/5 p-2">
          <button
            type="button"
            onClick={() => setYearOpen(!yearOpen)}
            aria-expanded={yearOpen}
            className="flex w-full items-center justify-between text-left"
          >
            <span>Year round, month by month</span>
            <span className="text-white/50">{yearOpen ? "▴" : "▾"}</span>
          </button>
          {yearOpen && (
            <div className="mt-2">
              <YearRoundView
                siteId={site?.id ?? null}
                blocks={blocks}
                monthly={monthly}
                solar={solar}
                assumptions={a}
                theme="dark"
                wellLiftM={well?.known ? well.depthM : null}
                source={
                  growing?.value ? `${growing.value.station} (${growing.source})` : "NOAA NCEI"
                }
              />
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="text-[11px] text-white/60 underline decoration-white/30 hover:text-white"
      >
        {open ? "Hide assumptions" : "Assumptions (editable)"}
      </button>
      {open && (
        <div className="space-y-2">
          {(Object.keys(LABELS) as (keyof Assumptions)[]).map((k) => (
            <label key={k} className="block">
              <span className="flex items-center justify-between gap-2">
                <span>{LABELS[k][0]}</span>
                <span className="flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    step={LABELS[k][2]}
                    value={a[k]}
                    onChange={(e) => setA({ ...a, [k]: Math.max(0, Number(e.target.value)) })}
                    className="w-20 rounded bg-white/10 px-1.5 py-0.5 text-right"
                  />
                  <span className="w-10 text-white/50">{LABELS[k][1]}</span>
                </span>
              </span>
              <span className="block text-[11px] leading-snug text-white/50">
                {ASSUMPTION_NOTES[k]}
              </span>
            </label>
          ))}
          <div className="text-[11px] leading-snug text-white/50">
            Rainfall: {rain.label}
            {rain.source ? ` (${rain.source})` : ""}. Solar:{" "}
            {solar.state === "known" ? solar.source : "NREL PVWatts v8"} for the placed kW. Degree
            days and monthly temperatures: {growing ? growing.source : "loading…"}. Heat pump
            heating COP: {COP_CURVE_SOURCE}. Well pump: {PUMP_EFFICIENCY_SOURCE}. A first sizing,
            not an engineering design.
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * What the tanks can't supply in a year, litres: the year-round balance's shortfall when the
 * monthly normals have every month's rain, else the year's need less the roofs' harvest.
 */
function wellShortfall(
  blocks: Block[],
  monthly: MonthNormal[] | null,
  a: Assumptions,
  needL: number,
  harvestL: number | null,
): number | null {
  if (needL <= 0) return 0;
  if (monthly) {
    const y = yearRound({ blocks, monthly, solarMonthlyKwh: null, assumptions: a });
    if (y.rainKnown) return y.totals.shortfallL;
  }
  return harvestL == null ? null : Math.max(0, needL - harvestL);
}

/** The placed well: depth to water nearby, what it must supply, and the lift's energy. */
function WellSupply({ well, shortfallL }: { well: WellReading; shortfallL: number | null }) {
  return (
    <div>
      <div className="flex justify-between gap-2">
        <span className="shrink-0">Well, water level</span>
        <span className="text-right">
          {well.known
            ? `≈ ${fmt(well.depthFt)} ft (${fmt(well.depthM)} m) down`
            : `unknown (${well.why})`}
        </span>
      </div>
      {well.known && (
        <div className="text-[11px] text-white/50">
          A nearby well&apos;s reading, not a test of this site: {well.name ?? "a monitored well"},{" "}
          {fmt(well.distanceKm, 1)} km from the {well.from}, measured{" "}
          {well.measured ?? "date unknown"} ({well.source}). Only a well log or drilling tells the
          depth here.
        </div>
      )}
      {shortfallL != null && shortfallL > 0 && (
        <>
          <div className="mt-1 flex justify-between text-white/70">
            <span>From the well</span>
            <span>
              {fmt(shortfallL / 1000, 1)} m³/yr · ≈ {fmt(shortfallL / 3.785411784 / 525_600, 2)}{" "}
              gal/min average
            </span>
          </div>
          {well.known && (
            <div className="flex justify-between text-white/70">
              <span>Pumping it up (estimate)</span>
              <span>≈ {fmt(liftKwh(shortfallL, well.depthM))} kWh/yr</span>
            </div>
          )}
          {well.known && (
            <div className="text-[11px] text-white/50">
              Lift from that water level only, at {PUMP_EFFICIENCY_SOURCE}; drawdown, the pressure
              tank and a less efficient pump add more.
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Heat the heated buildings need in a year, from the nearest station's degree days. */
function Heating({
  blocks,
  a,
  hdd,
  seasonalCop,
  extremeMinF,
  station,
}: {
  blocks: Block[];
  a: Assumptions;
  hdd: number | null;
  /** From the station's monthly temperatures (null: unknown, so the flat COP is used). */
  seasonalCop: number | null;
  extremeMinF: number | null;
  station: string | null;
}) {
  const env = envelope(blocks, a);
  if (env.volumeM3 === 0) return null;
  const heat = hdd == null ? null : heatingKwhYear(env, hdd);
  const cop = seasonalCop ?? a.heatPumpCop;
  return (
    <div>
      <div className="flex justify-between">
        <span>Heat needed</span>
        <span>{heat == null ? "unknown" : `${fmt(heat)} kWh/yr`}</span>
      </div>
      <div className="text-[11px] text-white/50">
        {fmt(env.ua)} W/K of heat loss ({fmt(env.wallM2)} m² wall, {fmt(env.windowM2, 1)} m² glass,{" "}
        {fmt(env.ceilingM2)} m² ceiling, air) ×{" "}
        {hdd == null ? "unknown degree days" : `${fmt(hdd)} heating degree days`}
        {station && ` at ${station}`}
      </div>
      {heat != null && (
        <div className="mt-0.5 flex justify-between gap-2 text-white/70">
          <span>
            With a heat pump ({seasonalCop != null ? "seasonal " : "flat "}COP {fmt(cop, 1)})
          </span>
          <span className="text-right">{fmt(heat / Math.max(0.1, cop))} kWh/yr of power</span>
        </div>
      )}
      {heat != null && (
        <div className="text-[11px] text-white/50">
          {seasonalCop != null
            ? `COP from each month's mean temperature at the station (${COP_CURVE_SOURCE}). Cold nights do worse than the month's mean.`
            : `A flat COP is assumed: the station has no monthly temperatures. Air-source heat pumps lose efficiency in the cold, so this is optimistic in a cold climate.`}
          {extremeMinF != null &&
            extremeMinF < 5 &&
            ` The station's coldest night of the year averages ${fmt(extremeMinF)} °F (NOAA): check the heat pump's output there, or plan backup heat.`}
        </div>
      )}
      <div className="mt-0.5 text-[11px] text-white/45">
        Floor losses, sun through the glass and heat from people and appliances aren&apos;t counted:
        a first sizing, not an energy model.
      </div>
    </div>
  );
}

/** Gutters and downspouts on the roofs, and the tank that carries the dry months. */
function RainToTank({ blocks, months, runoff, needLYear, haveL }: { blocks: Block[]; months: number[] | null; runoff: number; needLYear: number; haveL: number }) {
  const g = layoutGutters(blocks);
  const st = storageNeeded(blocks, months, runoff, needLYear);
  if (!g.runs && !st) return null;
  const m3 = (l: number) => `${fmt(l / 1000, 1)} m³ (${fmt(l * 0.264172)} gal)`;
  return (
    <div className="space-y-0.5">
      {g.runs > 0 && (
        <div className="flex justify-between">
          <span>Gutters</span>
          <span>{fmt(g.lengthM)} m ({fmt(g.lengthM * 3.28084)} ft), {g.downspouts} downspout{g.downspouts === 1 ? "" : "s"}</span>
        </div>
      )}
      {st && (
        <>
          <div className="flex justify-between">
            <span>{st.meetsUseL != null ? "Tank to carry the dry months" : "Tank to keep every drop"}</span>
            <span>{m3(st.meetsUseL ?? st.allRainL)}</span>
          </div>
          <div className="text-[11px] text-white/50">
            {st.meetsUseL != null
              ? `Monthly roof rain against an even use of ${m3(needLYear / 12)} a month (sequent peak, two years).`
              : `The roofs catch ${pct(st.share)} of the use in a year, so no tank meets it all; this one stores every drop for the rest to come from a well.`}
            {haveL > 0 && ` Placed: ${m3(haveL)}${haveL >= (st.meetsUseL ?? st.allRainL) ? ", enough" : ", short of it"}.`}{" "}
            Downspouts: one per 40 ft of gutter, a rule of thumb.
          </div>
        </>
      )}
    </div>
  );
} // prettier-ignore
