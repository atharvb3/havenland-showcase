import { useMemo, useState } from "react";
import { coverage } from "../building/coverage";
import { useLayoutStore } from "../store/layout";
import { useActiveSite } from "../store/site";
import { stormDepthMm, stormwater } from "../terrain/stormwater";
import { DESIGN_STORMS, useRainfall, useRainfallStore } from "../store/rainfall";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const GAL = 264.172;

/** In the layout panel: rain off the roofs and paving in a design storm, and where it goes. */
export function StormwaterPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  const onLand = owner?.kind === "site" && owner.frame === "land" && !!site;
  const lat = site?.lat;
  const lon = site?.lon;
  const ari = useRainfallStore((s) => s.ari);
  const setAri = useRainfallStore((s) => s.setAri);
  const [ponding, setPonding] = useState(0.15);
  const [gravel, setGravel] = useState(false);
  const cov = useMemo(() => coverage(blocks, edits), [blocks, edits]);
  const hard = cov.imperviousM2 + (gravel ? cov.gravelM2 : 0);
  const r = useRainfall(lat, lon, onLand && hard > 0);
  if (!onLand || hard <= 0) return null;
  const known = r && r !== "error" ? r : null;
  const depth = stormDepthMm(known, ari);
  const w = depth != null ? stormwater(hard, depth, ponding) : null;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Stormwater
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-white/60">Design storm, 24 hours</span>
        <select
          value={ari}
          onChange={(e) => setAri(Number(e.target.value))}
          className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
          aria-label="Design storm"
        >
          {DESIGN_STORMS.map((y) => (
            <option key={y} value={y}>
              {y}-year
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-between">
        <span className="text-white/60">Roofs and paving{gravel ? ", gravel" : ""}</span>
        <span className="tabular-nums">{fmt(hard)} m²</span>
      </div>
      {cov.gravelM2 > 0 && (
        <label className="flex items-center gap-1.5 text-white/60">
          <input
            type="checkbox"
            checked={gravel}
            onChange={(e) => setGravel(e.target.checked)}
            className="accent-[#7cc2aa]"
          />
          Count the gravel ({fmt(cov.gravelM2)} m²) as hard
        </label>
      )}
      {!r ? (
        <p className="text-white/50">Reading NOAA&apos;s rainfall atlas…</p>
      ) : !w ? (
        <p className="text-white/60">
          Storm depth unknown:{" "}
          {r === "error"
            ? "the rainfall service couldn't be reached"
            : (r.note ?? "not in the atlas")}
          .
        </p>
      ) : (
        <>
          <div className="flex justify-between">
            <span className="text-white/60">Rain in the storm</span>
            <span className="tabular-nums">
              {fmt(w.depthMm)} mm ({fmt(w.depthMm / 25.4, 2)} in)
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/60">Runoff, at most</span>
            <span className="font-medium tabular-nums">
              {fmt(w.runoffM3, 1)} m³ ({fmt(w.runoffM3 * GAL)} gal)
            </span>
          </div>
          <label className="flex items-center justify-between gap-2">
            <span className="text-white/60">Rain garden ponding depth</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                min={0.05}
                max={0.6}
                step={0.05}
                value={ponding}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setPonding(Math.min(0.6, Math.max(0.05, v)));
                }}
                className="w-16 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
              />
              <span className="text-white/50">m</span>
            </span>
          </label>
          <div className="flex justify-between">
            <span className="text-white/60">Rain garden to hold it all</span>
            <span className="tabular-nums">
              {fmt(w.gardenM2)} m² ({fmt(w.gardenM2 * 10.7639)} ft²)
            </span>
          </div>
          <p className="text-[11px] leading-snug text-white/45">
            {known!.source}
            {known!.volume ? `, ${known!.volume}` : ""}. All the rain on hard surfaces counted as
            runoff (the most it can be). The county says which storm to plan for and how much to
            hold; the ponding depth is yours. A rain garden also soaks some away as it fills, so
            this is on the safe side.
          </p>
        </>
      )}
    </div>
  );
}
