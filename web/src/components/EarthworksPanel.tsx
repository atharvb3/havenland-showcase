import { useEffect, useMemo, useState } from "react";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { useActiveSite } from "../store/site";
import { useSoilMap, useSoilStore } from "../store/soils";
import { surveyTopsoil } from "../soils/topsoil";
import { siteEarthworks } from "../terrain/balance";
import { shapesGround } from "../terrain/edits";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const YD3 = 1.30795;
const m3 = (n: number) => `${fmt(n, n < 10 ? 1 : 0)} m³ (${fmt(n * YD3, n < 10 ? 1 : 0)} yd³)`;
/** 10 yd³ dump-truck loads, bank measure. */
const trucks = (n: number) => Math.ceil((Math.abs(n) * YD3) / 10);

/** In the layout panel: the earth every land edit moves, added up, and the topsoil to strip. */
export function EarthworksPanel() {
  const edits = useLayoutStore((s) => s.landEdits);
  const base = useGroundStore((s) => s.base);
  const site = useActiveSite();
  const map = useSoilMap();
  // The topsoil depth: each edit's from the soil survey under it, or one number of your own.
  const [fromSurvey, setFromSurvey] = useState(true);
  const [topsoil, setTopsoil] = useState(0.15);
  const moving = edits.some(shapesGround);
  useEffect(() => {
    if (moving && fromSurvey && site)
      void useSoilStore.getState().loadFor(site.lat, site.lon, site.id, site.boundary);
  }, [moving, fromSurvey, site]);
  const survey = fromSurvey && map && site ? surveyTopsoil(map, site.lat, site.lon) : null;
  const w = useMemo(
    () =>
      base && moving
        ? siteEarthworks(base, edits, fromSurvey ? (survey ?? (() => null)) : topsoil)
        : null,
    [base, edits, moving, topsoil, fromSurvey, survey],
  );
  if (!w) return null;
  const depths = [...new Set(w.items.flatMap((x) => (x.topsoilM == null ? [] : [x.topsoilM])))];
  const surplus = w.netM3 >= 0;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Earthworks, whole site
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
        <dt className="text-white/60">Cut</dt>
        <dd className="text-right tabular-nums">{m3(w.cutM3)}</dd>
        <dt className="text-white/60">Fill</dt>
        <dd className="text-right tabular-nums">{m3(w.fillM3)}</dd>
        <dt className="text-white/60">{surplus ? "Left over" : "To bring in"}</dt>
        <dd className="text-right font-medium tabular-nums">
          {m3(Math.abs(w.netM3))}
          {Math.abs(w.netM3) >= 1 && (
            <span className="block text-[11px] font-normal text-white/50">
              ≈ {trucks(w.netM3)} truckloads (10 yd³) {surplus ? "to haul away or spread" : "in"}
            </span>
          )}
        </dd>
        <dt className="text-white/60">Ground disturbed</dt>
        <dd className="text-right tabular-nums">
          {fmt(w.disturbedM2)} m² ({fmt(w.disturbedM2 * 10.7639)} ft²)
        </dd>
        <dt className="text-white/60" title="Set on each edit: After the work">
          Afterwards
        </dt>
        <dd className={`text-right tabular-nums ${w.bareM2 > 1 ? "text-[#f2c14e]" : ""}`}>
          {[
            w.bareM2 > 0.5 && `${fmt(w.bareM2)} m² bare`,
            w.seededM2 > 0.5 && `${fmt(w.seededM2)} m² seeded`,
            w.mulchedM2 > 0.5 && `${fmt(w.mulchedM2)} m² mulched`,
          ]
            .filter(Boolean)
            .join(", ") || "–"}
        </dd>
        <dt className="text-white/60" title="Along the edges the ground falls away from">
          Silt fence
        </dt>
        <dd className="text-right tabular-nums">
          {fmt(w.siltFenceM)} m ({fmt(w.siltFenceM * 3.28084)} ft)
        </dd>
      </dl>
      <div className="flex items-center justify-between gap-2">
        <span className="text-white/60">Topsoil depth</span>
        <select
          value={fromSurvey ? "survey" : "mine"}
          onChange={(e) => setFromSurvey(e.target.value === "survey")}
          aria-label="Topsoil depth from"
          className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
        >
          <option value="survey">From the soil survey</option>
          <option value="mine">My own number</option>
        </select>
      </div>
      {fromSurvey ? (
        <p className="text-[11px] text-white/60">
          {!map
            ? "Reading the soil survey…"
            : depths.length
              ? `${depths.map((d) => `${fmt(d * 100)} cm`).join(", ")} under the edits (USDA SSURGO: the surface horizons, or the first layer in older surveys).`
              : "The survey gives no depth under these edits."}
        </p>
      ) : (
        <label className="flex items-center justify-between gap-2">
          <span className="text-white/60">Topsoil depth to strip</span>
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={topsoil}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setTopsoil(Math.min(1, Math.max(0, v)));
              }}
              className="w-16 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
            />
            <span className="text-white/50">m</span>
          </span>
        </label>
      )}
      <div className="flex justify-between">
        <span className="text-white/60">Topsoil to stockpile</span>
        <span className="tabular-nums">
          {w.topsoilUnknown.length === w.items.length ? "unknown" : m3(w.topsoilM3)}
        </span>
      </div>
      {w.topsoilUnknown.length > 0 && w.topsoilUnknown.length < w.items.length && (
        <p className="text-[11px] text-[#f2c14e]">
          Topsoil not counted under {w.topsoilUnknown.join(", ")}: no depth in the survey there.
        </p>
      )}
      {w.items.length > 1 && (
        <details>
          <summary className="cursor-pointer text-white/60">Edit by edit</summary>
          <table className="mt-1 w-full text-[11px]">
            <thead className="text-white/45">
              <tr>
                <th className="text-left font-normal" />
                <th className="text-right font-normal">Cut m³</th>
                <th className="text-right font-normal">Fill m³</th>
              </tr>
            </thead>
            <tbody>
              {w.items.map((x) => (
                <tr key={x.id}>
                  <td className="truncate pr-1">{x.label}</td>
                  <td className="text-right tabular-nums">{fmt(x.cutM3)}</td>
                  <td className="text-right tabular-nums">{fmt(x.fillM3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {w.unmeasured.length > 0 && (
        <p className="text-[#f2c14e]">
          Not counted (they reach off the land data): {w.unmeasured.join(", ")}.
        </p>
      )}
      <p className="text-[11px] leading-snug text-white/45">
        Bank measure: dug soil bulks up, so it fills more trucks than this. Each edit is measured on
        the ground the earlier ones left. The survey&apos;s depth is for its map unit, not a dig on
        your land: a test pit settles it. Building pads drawn as blocks aren&apos;t here until
        they&apos;re levelled with a pad edit.
      </p>
    </div>
  );
}
