import { useMemo, useState } from "react";
import type { Climate, Sourced } from "../api/types";
import { useLayoutStore } from "../store/layout";
import { useSiteStore } from "../store/site";
import { gardenWater, KC, plantedAreas, type LawnKind } from "../terrain/irrigation";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const GAL = 0.264172;
const MONTHS = "JFMAMJJASOND";
const NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** In the layout panel: water the lawns and garden beds need on top of the rain, by month. */
export function GardenWaterPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const field = useSiteStore((s) => s.fields.climate_10yr);
  const [lawn, setLawn] = useState<LawnKind>("cool");
  const planted = useMemo(() => plantedAreas(blocks, edits), [blocks, edits]);
  const climate = field?.status === "done" ? (field.data as Sourced<Climate | null> | undefined) : undefined;
  const w = useMemo(() => gardenWater(climate?.value ?? null, planted, lawn), [climate, planted, lawn]);
  if (planted.lawnM2 + planted.bedsM2 < 1) return null;
  const top = w ? Math.max(...w.monthlyL, 1) : 1;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Garden water</div>
      <div className="flex justify-between text-white/70">
        <span>{[planted.lawnM2 >= 1 && `${fmt(planted.lawnM2)} m² lawn`, planted.bedsM2 >= 1 && `${fmt(planted.bedsM2)} m² beds`].filter(Boolean).join(", ")}</span>
        {planted.lawnM2 >= 1 && (
          <select value={lawn} onChange={(e) => setLawn(e.target.value as LawnKind)} aria-label="Lawn grass" className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]">
            <option value="cool">cool-season grass</option>
            <option value="warm">warm-season grass</option>
          </select>
        )}
      </div>
      {!field || field.status === "loading" ? (
        <p className="text-white/50">Reading the site&apos;s climate…</p>
      ) : !w ? (
        <p className="text-white/60">Unknown: the climate record here has no monthly evapotranspiration.</p>
      ) : (
        <>
          <div className="grid grid-cols-12 gap-0.5 text-center text-[10px] text-white/50">
            {w.monthlyL.map((l, m) => (
              <div key={m} title={`${NAMES[m]}: ${fmt(l)} L`}>
                <div className="flex h-8 flex-col justify-end rounded-sm bg-white/10"><div className="rounded-sm bg-[#7fb8d8]" style={{ height: `${Math.round((l / top) * 100)}%` }} /></div>
                {MONTHS[m]}
              </div>
            ))}
          </div>
          <div className="flex justify-between"><span className="text-white/60">A year</span><span className="tabular-nums">{fmt(w.yearL / 1000, 1)} m³ ({fmt(w.yearL * GAL)} gal)</span></div>
          <div className="flex justify-between"><span className="text-white/60">Busiest week ({NAMES[w.peakMonth]})</span><span className="tabular-nums">{fmt(w.peakWeekL)} L ({fmt(w.peakWeekL * GAL)} gal)</span></div>
          <p className="text-[11px] leading-snug text-white/45">
            FAO-56: reference evapotranspiration × crop coefficient (lawn {lawn === "cool" ? KC.lawnCool : KC.lawnWarm}, vegetable beds {KC.vegetables}) less the month&apos;s rain, from {climate?.source ?? "the climate record"}. All the rain counted as reaching the roots, so it&apos;s the least to add; sprinklers and drip lose some.
          </p>
        </>
      )}
    </div>
  );
} // prettier-ignore
