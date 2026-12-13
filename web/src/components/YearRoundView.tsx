import { useMemo, useState } from "react";
import type { Block, MonthNormal } from "../api/types";
import { COP_CURVE_SOURCE, PUMP_EFFICIENCY_SOURCE, type Assumptions } from "../building/systems";
import { MONTHS, SCENARIOS, yearRound } from "../building/yearRound";
import { freezingMonths, type SolarYield } from "../building/siteInputs";
import { MonthlyChart } from "./MonthlyChart";
import { OffGridView } from "./OffGridView";
import { SERIES_COLORS } from "./chartPalette";

/**
 * The layout's year, month by month (see building/yearRound.ts): rain into the tanks against
 * water use, and solar against the homes' electricity, under a chosen what-if. Used in the 3D
 * view's systems panel (dark) and the land report (light).
 */

const fmt = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const list = (months: number[]) =>
  months.length === 12 ? "every month" : months.map((m) => MONTHS[m - 1]).join(", ");

export function YearRoundView({
  blocks,
  monthly,
  solar,
  assumptions,
  theme,
  source,
  wellLiftM = null,
  siteId = null,
}: {
  /** The site, for the hourly battery and generator sizing (none in a sandbox). */
  siteId?: string | null;
  blocks: Block[];
  monthly: MonthNormal[];
  /** The placed solar's PVWatts yield, or why it's unknown. */
  solar: SolarYield;
  assumptions: Assumptions;
  theme: "light" | "dark";
  /** Where the monthly normals come from (station and dataset), for the caption. */
  source: string;
  /** Depth to water at the nearest monitored well, metres, when a well is placed. */
  wellLiftM?: number | null;
}) {
  const [scenarioId, setScenarioId] = useState("normal");
  const scenario = SCENARIOS.find((s) => s.id === scenarioId)!;
  const solarMonthlyKwh = solar.state === "known" ? solar.monthlyKwh : null;
  const y = useMemo(
    () => yearRound({ blocks, monthly, solarMonthlyKwh, assumptions, scenario, wellLiftM }),
    [blocks, monthly, solarMonthlyKwh, assumptions, scenario, wellLiftM],
  );
  const hasWell = blocks.some((b) => b.type === "well");
  const freezing = freezingMonths(monthly);
  const tanks = blocks.some((b) => b.type === "tank");
  const solarWhy =
    solar.state === "unknown"
      ? solar.why
      : solar.state === "loading"
        ? "still estimating"
        : solar.state === "no-site"
          ? "no location"
          : solar.state === "known" && !solar.monthlyKwh
            ? "no monthly output"
            : null;
  const copMonths = y.months.filter((m) => m.heatKwh > 0);
  const copLo = copMonths.length ? Math.min(...copMonths.map((m) => m.heatCop)) : null;
  const copHi = copMonths.length ? Math.max(...copMonths.map((m) => m.heatCop)) : null;
  const curve = copMonths.some((m) => m.copFromTemp);
  const muted = theme === "dark" ? "text-white/55" : "text-muted";
  const warn = theme === "dark" ? "text-[#f0c27a]" : "text-warn";
  const good = theme === "dark" ? "text-[#9ad6c1]" : "text-good";
  const m3 = (l: number) => fmt(l / 1000, l < 10_000 ? 1 : 0);

  return (
    <div className="space-y-3">
      <label className="flex items-center justify-between gap-2 text-[11px]">
        <span className={muted}>What if</span>
        <select
          value={scenarioId}
          onChange={(e) => setScenarioId(e.target.value)}
          className={`rounded px-1.5 py-0.5 text-[11px] outline-none ${
            theme === "dark"
              ? "bg-white/10 text-white [&>option]:text-black"
              : "border border-rule bg-card"
          }`}
        >
          {SCENARIOS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      {y.people > 0 && !y.rainKnown && (
        <p className={`text-[11px] leading-snug ${muted}`}>
          Water: unknown (the station&apos;s normals are missing some months&apos; rainfall).
        </p>
      )}

      {y.people > 0 && y.rainKnown && (
        <div>
          <MonthlyChart
            title="Water"
            unit="m³"
            format={(v) => fmt(v, v > 0 && v < 10 ? 1 : 0)}
            theme={theme}
            series={[
              {
                id: "rain",
                label: "Rain into tanks",
                color: SERIES_COLORS[0],
                values: y.months.map((m) => m.harvestL / 1000),
                group: 0,
              },
              {
                id: "use",
                label: "Water used",
                color: SERIES_COLORS[1],
                values: y.months.map((m) => m.useL / 1000),
                group: 1,
              },
            ]}
          />
          <p className="mt-1 text-[11px] leading-snug">
            {y.dryMonths.length === 0 ? (
              <span className={good}>The tanks carry the household through every month.</span>
            ) : (
              <span className={warn}>
                {y.dryMonths.length === 12 ? "Every month" : list(y.dryMonths)}: the tanks run dry,
                about {m3(y.totals.shortfallL)} m³ a year{" "}
                {hasWell
                  ? `from the well (≈ ${fmt(y.totals.shortfallL / 3.785411784 / 525_600, 2)} gal/min averaged over the year)`
                  : "from a well or hauled"}
                .
              </span>
            )}{" "}
            <span className={muted}>
              {y.storageL > 0
                ? Math.max(...y.months.map((m) => m.storedL)) < 500
                  ? `${m3(y.storageL)} m³ of tanks, but use outpaces the rain: they never fill.`
                  : `${m3(y.storageL)} m³ of tanks; fullest ${m3(Math.max(...y.months.map((m) => m.storedL)))} m³.`
                : "No tanks placed: rain only counts in the month it falls."}
            </span>
          </p>
          {tanks && freezing.length > 0 && (
            <p className={`mt-1 text-[11px] leading-snug ${warn}`}>
              Winter: {list(freezing)} average at or below freezing at the station. Rain then falls
              as snow and an above-ground tank can freeze: bury or insulate it, or count on it from
              spring only.
            </p>
          )}
        </div>
      )}

      {y.solarKw > 0 && (
        <div>
          <MonthlyChart
            title="Electricity"
            unit="kWh"
            format={(v) => fmt(v)}
            theme={theme}
            series={[
              {
                id: "solar",
                label: "Solar",
                color: SERIES_COLORS[3],
                values: y.months.map((m) => m.solarKwh ?? 0),
                group: 0,
              },
              {
                id: "base",
                label: "Household",
                color: SERIES_COLORS[0],
                values: y.months.map((m) => m.baseKwh),
                group: 1,
              },
              {
                id: "heat",
                label: "Heating",
                color: SERIES_COLORS[1],
                values: y.months.map((m) => m.heatKwh),
                group: 1,
              },
              {
                id: "cool",
                label: "Cooling",
                color: SERIES_COLORS[2],
                values: y.months.map((m) => m.coolKwh),
                group: 1,
              },
              ...(y.pumping
                ? [
                    {
                      id: "pump",
                      label: "Well pump",
                      color: SERIES_COLORS[4],
                      values: y.months.map((m) => m.pumpKwh),
                      group: 1,
                    },
                  ]
                : []),
            ].filter((x) => x.id !== "solar" || y.totals.solarKwh != null)}
          />
          <p className="mt-1 text-[11px] leading-snug">
            {y.totals.solarKwh == null ? (
              <span className={warn}>
                Solar yield unknown ({solarWhy ?? "no estimate"}), so the balance can&apos;t be
                worked out. The buildings use about {fmt(y.totals.useKwh)} kWh a year.
              </span>
            ) : y.shortMonths.length === 0 ? (
              <span className={good}>Solar covers every month&apos;s use.</span>
            ) : (
              <span className={warn}>
                Short {y.shortMonths.length === 12 ? "" : "in "}
                {list(y.shortMonths)}: {fmt(y.totals.deficitKwh ?? 0)} kWh a year from the grid or a
                generator.
              </span>
            )}{" "}
            {y.batteryKwhPerDay != null && (
              <span className={muted}>
                The worst month is {fmt(y.batteryKwhPerDay, 1)} kWh a day short; a battery only
                moves energy within days, so that gap needs more panels or another source.
              </span>
            )}
          </p>
          {siteId && y.totals.solarKwh != null && (
            <div className="mt-2">
              <OffGridView siteId={siteId} months={y.months} kw={y.solarKw} theme={theme} />
            </div>
          )}
        </div>
      )}

      <p className={`text-[11px] leading-snug ${muted}`}>
        {source}: monthly 1991–2020 normals (rain, temperature, degree days).{" "}
        {y.solarKw > 0 &&
          (solar.state === "known"
            ? `Solar: ${solar.source} monthly output${solar.retrieved ? `, ${solar.retrieved}` : ""}. `
            : `Solar: unknown (${solarWhy ?? "no estimate"}). `)}
        Household use: each home&apos;s occupants (EIA RECS 2020), less heating and cooling. Heating
        and cooling: the buildings&apos; heat loss × the month&apos;s degree days ÷ the heat
        pump&apos;s COP
        {copLo != null &&
          (curve
            ? ` (heating COP ${fmt(copLo, 1)}–${fmt(copHi!, 1)} from each month's mean temperature: ${COP_CURVE_SOURCE}; colder nights do worse; cooling at a flat COP ${assumptions.heatPumpCop})`
            : ` (a flat COP ${assumptions.heatPumpCop}: the station has no monthly temperatures, and cold climates do worse)`)}
        ; sun through windows and heat from people aren&apos;t counted.
        {y.pumping &&
          ` Well pump: lifting the tanks' shortfall from the nearest monitored well's water level, at the ${PUMP_EFFICIENCY_SOURCE}; an estimate, lift only.`}{" "}
        The tanks run from empty until they settle into a steady year.{" "}
        {scenario.id !== "normal" && "The what-if scales the normals; it isn't a forecast."}
      </p>
    </div>
  );
}
