import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Climate, Growing, PlantList, Sourced } from "../api/types";
import { useSiteStore } from "../store/site";

const HABITS: [string, string][] = [
  ["Tree", "Trees"],
  ["Shrub", "Shrubs"],
  ["Forb/herb", "Flowers and herbs"],
  ["Graminoid", "Grasses"],
  ["Vine", "Vines"],
];
const MM_PER_IN = 25.4;

/**
 * In the layout panel: plants for this site's climate, from USDA PLANTS. Matched against the
 * site's coldest night and frost-free season (NOAA normals) and its yearly rain (the 10-year
 * climate record), natives first.
 */
export function PlantingPanel() {
  const growingField = useSiteStore((s) => s.fields.growing);
  const climateField = useSiteStore((s) => s.fields.climate_10yr);
  const [habit, setHabit] = useState("Tree");
  const [native, setNative] = useState(true);
  const [res, setRes] = useState<{ key: string; list: PlantList | null; error?: string } | null>(
    null,
  );
  const g =
    growingField?.status === "done"
      ? (growingField.data as Sourced<Growing | null> | undefined)?.value
      : null;
  const c =
    climateField?.status === "done"
      ? (climateField.data as Sourced<Climate | null> | undefined)?.value
      : null;
  const cold = g?.extreme_min_f ?? null;
  const ffd = g?.frost_free_days ?? null;
  const rainIn = c ? c.precip_mm_yr / MM_PER_IN : null;
  const key = cold == null ? "" : JSON.stringify([cold, ffd, rainIn, habit, native]);
  useEffect(() => {
    if (!key || res?.key === key) return;
    let live = true;
    api
      .plants({ minTempF: cold!, frostFreeDays: ffd, precipIn: rainIn, habit, nativeOnly: native })
      .then((list) => live && setRes({ key, list }))
      .catch((e: unknown) => live && setRes({ key, list: null, error: String(e) }));
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = res?.key === key ? res.list : null;
  return (
    <details className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Plants for this climate
      </summary>
      {cold == null ? (
        <p className="text-white/60">
          {growingField?.status === "loading"
            ? "Reading the site's climate normals…"
            : "Unknown: no coldest-night normal for this site, so no plant can be matched to it."}
        </p>
      ) : (
        <div className="mt-1.5 space-y-1.5">
          <p className="text-white/70">
            Coldest night {Math.round(cold)} °F
            {g?.hardiness_zone ? ` (zone ${g.hardiness_zone})` : ""}
            {ffd != null ? `, ${ffd} frost-free days` : ""}
            {rainIn != null ? `, ${rainIn.toFixed(1)} in of rain a year` : ", rain unknown"}.
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <select
              value={habit}
              onChange={(e) => setHabit(e.target.value)}
              aria-label="Kind of plant"
              className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
            >
              {HABITS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={native}
                onChange={(e) => setNative(e.target.checked)}
              />{" "}
              Native to the lower 48
            </label>
          </div>
          {!res || res.key !== key ? (
            <p className="text-white/50">Matching plants…</p>
          ) : res.error ? (
            <p className="text-red-300">Couldn&apos;t read the plant list: {res.error}</p>
          ) : list?.status !== "ok" ? (
            <p className="text-white/60">Unknown: {list?.note}</p>
          ) : (
            <>
              <p className="text-white/60">
                {list.suited} of {list.total} plants suit
                {list.plants.length < list.suited ? ` (the first ${list.plants.length} shown)` : ""}
                .
              </p>
              <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
                {list.plants.map((p) => (
                  <li key={p.symbol} className="rounded bg-white/5 px-1.5 py-1">
                    <div className="flex justify-between gap-2">
                      <span>
                        <b className="capitalize">{p.name ?? p.scientific}</b>{" "}
                        <i className="text-white/50">{p.scientific}</i>
                      </span>
                      {p.height_ft != null && (
                        <span className="shrink-0 text-white/60">{Math.round(p.height_ft)} ft</span>
                      )}
                    </div>
                    <div className="text-[11px] text-white/55">
                      {[
                        p.on_rain === true
                          ? "lives on the rain here"
                          : p.on_rain === false
                            ? `needs watering (wants ${p.precip_min_in} in)`
                            : null,
                        p.drought && `drought tolerance ${p.drought.toLowerCase()}`,
                        p.shade && `shade tolerance ${p.shade.toLowerCase()}`,
                        p.fire_resistant === "Yes" ? "fire resistant" : null,
                        p.toxicity && p.toxicity !== "None"
                          ? `toxicity ${p.toxicity.toLowerCase()}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-white/45">
                {list.source}
                {list.retrieved_at ? `, read ${list.retrieved_at.slice(0, 10)}` : ""}. Each plant
                takes the site&apos;s coldest night and fits its season; plants the rain here would
                drown are left out, and those with no recorded cold tolerance aren&apos;t guessed
                at. The list covers conservation and landscape plants with recorded traits, not
                vegetables.
              </p>
            </>
          )}
        </div>
      )}
    </details>
  );
}
