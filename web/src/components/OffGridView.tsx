import { useMemo, useState } from "react";
import { api } from "../api/client";
import type { OffGrid } from "../api/types";
import { ROUND_TRIP, ROUND_TRIP_SOURCE, sizeOffGrid } from "../building/battery";
import { MONTHS, type Month } from "../building/yearRound";

/** A source note without its closing full stop, for use inside a sentence. */
const trim = (note: string | null | undefined) => (note ?? "").replace(/\.\s*$/, "");

const fmt = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Battery and generator sizing for the layout, hour by hour (building/battery.ts): fetched on
 * request, since a county's first load profile is a ~28 MB download from NREL.
 */
export function OffGridView({
  siteId,
  months,
  kw,
  theme,
}: {
  siteId: string;
  /** The year-round months (already under the chosen what-if). */
  months: Month[];
  /** Placed solar, kW DC. */
  kw: number;
  theme: "light" | "dark";
}) {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; data: OffGrid } | { s: "error"; why: string }
  >({ s: "idle" });
  const muted = theme === "dark" ? "text-white/55" : "text-muted";
  const warn = theme === "dark" ? "text-[#f0c27a]" : "text-warn";
  const good = theme === "dark" ? "text-[#9ad6c1]" : "text-good";
  const rule = theme === "dark" ? "border-white/10" : "border-rule";
  const data = state.s === "done" ? state.data : null;
  const solar = data?.solar.value ?? null;
  const load = data?.load.value ?? null;
  const sizing = useMemo(
    () => (solar && load ? sizeOffGrid(months, solar, kw, load, ROUND_TRIP) : null),
    [months, solar, load, kw],
  );

  const load_ = async () => {
    setState({ s: "loading" });
    try {
      setState({ s: "done", data: await api.offgrid(siteId) });
    } catch (err) {
      setState({ s: "error", why: err instanceof Error ? err.message : String(err) });
    }
  };

  if (state.s === "idle" || state.s === "error") {
    return (
      <div className="text-[11px] leading-snug">
        <button
          type="button"
          onClick={load_}
          className={`rounded px-2 py-1 pointer-coarse:py-2 ${theme === "dark" ? "bg-white/10 hover:bg-white/15" : "border border-rule bg-card hover:bg-tint"}`}
        >
          Size a battery and generator
        </button>
        <p className={`mt-1 ${muted}`}>
          Hour by hour over a typical year, from NREL data (the first time in a county downloads
          about 28 MB).
        </p>
        {state.s === "error" && <p className={`mt-1 ${warn}`}>Couldn&apos;t load: {state.why}</p>}
      </div>
    );
  }
  if (state.s === "loading") {
    return <p className={`text-[11px] ${muted}`}>Loading hourly solar and load data…</p>;
  }
  if (!sizing || !data) {
    return (
      <p className={`text-[11px] leading-snug ${warn}`}>
        Battery sizing unknown:{" "}
        {[!solar && `hourly solar (${data?.solar.note ?? "no answer"})`, !load && `household hours (${data?.load.note ?? "no answer"})`]
          .filter(Boolean)
          .join("; ")}
        .
      </p>
    );
  } // prettier-ignore

  const best = sizing.noGenerator;
  const biggest = sizing.runs[sizing.runs.length - 1];
  return (
    <div className="space-y-1.5 text-[11px] leading-snug">
      <div className="font-mono text-[11px] tracking-widest uppercase opacity-80">
        Off-grid: battery and generator
      </div>
      <p>
        {best ? (
          <span className={good}>
            About {fmt(best.batteryKwh)} kWh of usable battery carries the year with no generator.
          </span>
        ) : (
          <span className={warn}>
            {sizing.plateau ? (
              <>
                Past {fmt(sizing.plateau.batteryKwh)} kWh, more battery barely helps: each
                day&apos;s solar surplus is already stored and used by morning. The rest,{" "}
                {fmt(sizing.plateau.generatorKwh)} kWh a year ({fmt(sizing.plateau.generatorHours)}{" "}
                hours), needs more solar or a generator.
              </>
            ) : (
              <>
                Even {fmt(biggest.batteryKwh)} kWh of battery leaves {fmt(biggest.generatorKwh)} kWh
                a year ({fmt(biggest.generatorHours)} hours) for a generator.
              </>
            )}
          </span>
        )}{" "}
        <span className={muted}>
          {fmt(kw, kw % 1 ? 1 : 0)} kW of solar makes {fmt(sizing.solarKwh)} kWh a year against{" "}
          {fmt(sizing.useKwh)} kWh of use; the busiest hour uses {fmt(sizing.peakLoadKw, 1)} kW (an
          hour&apos;s average: motors and kettles peak higher), so the inverter and any generator
          need at least that.
        </span>
      </p>
      <table className="w-full">
        <thead>
          <tr className={`border-b ${rule} text-left ${muted}`}>
            <th className="py-0.5 font-normal">Battery</th>
            <th className="py-0.5 text-right font-normal">Generator</th>
            <th className="py-0.5 text-right font-normal">Hours</th>
            <th className="py-0.5 text-right font-normal">Peak</th>
            <th className="py-0.5 text-right font-normal">Solar + battery</th>
          </tr>
        </thead>
        <tbody>
          {sizing.runs.map((r) => (
            <tr key={r.batteryKwh} className={`border-b ${rule} ${r === best ? good : ""}`}>
              <td className="py-0.5">{fmt(r.batteryKwh)} kWh</td>
              <td className="py-0.5 text-right">{fmt(r.generatorKwh)} kWh/yr</td>
              <td className="py-0.5 text-right">{fmt(r.generatorHours)}</td>
              <td className="py-0.5 text-right">{r.generatorHours ? `${fmt(r.generatorPeakKw, 1)} kW` : "—"}</td>
              <td className="py-0.5 text-right">{fmt(r.solarShare * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`text-[11px] ${muted}`}>
        Usable battery capacity; {fmt(ROUND_TRIP * 100)}% round trip ({ROUND_TRIP_SOURCE}). The
        battery starts the year full; the generator covers each hour the battery can&apos;t and
        isn&apos;t used to charge it. Solar: {data.solar.source} ({trim(data.solar.note)}). The
        household&apos;s hours: {data.load.source} ({trim(data.load.note)}); appliances and lighting
        follow that home&apos;s hours scaled to this household&apos;s yearly use, and each
        month&apos;s heat-pump heating and cooling follows its heating and cooling hours.
        {sizing.evenMonths.length > 0 &&
          ` ${sizing.evenMonths.map((m) => MONTHS[m - 1]).join(", ")}: the county homes don't heat or cool then, so this layout's heating or cooling is spread evenly over the month.`}{" "}
        A typical year: a run of cloudy days worse than it needs more.
      </p>
    </div>
  );
} // prettier-ignore
