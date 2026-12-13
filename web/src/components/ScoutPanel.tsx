import { useState } from "react";
import type { Scout, ScoutLayerId } from "../api/types";
import { useScoutStore } from "../store/scout";
import { mapHandle } from "./mapHandle";
import { testsFor, type Criteria } from "../scout/score";

const ACRE = 4046.86;
const MAX_SIDE_KM = 40;

const area = (m2: number) =>
  m2 >= 100 * ACRE
    ? `${Math.round(m2 / ACRE).toLocaleString("en-US")} ac (${(m2 / 1e6).toFixed(1)} km²)`
    : `${(m2 / ACRE).toFixed(1)} ac`;

const LAYER_LABEL: Record<ScoutLayerId, string> = {
  slope_pct: "Slope",
  gentle_share: "Slope",
  flood_share: "Floodplain",
  wetland_share: "Wetlands",
  burn_prob: "Wildfire",
  septic_share: "Soil (septic, farmland)",
  prime_share: "Soil (septic, farmland)",
  road_m: "Roads",
  town_km: "Towns",
};

/** The map's view as a box, cut to the 40 km square at its centre when it's larger. */
function viewBox(): { box: Scout["box"]; cut: boolean } | null {
  const map = mapHandle();
  if (!map) return null;
  const b = map.getBounds();
  let [w, s, e, n] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const lat = (s + n) / 2;
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const halfKm = (MAX_SIDE_KM - 0.5) / 2;
  let cut = false;
  if ((e - w) * kx > MAX_SIDE_KM - 0.5) {
    const c = (w + e) / 2;
    [w, e] = [c - halfKm / kx, c + halfKm / kx];
    cut = true;
  }
  if ((n - s) * 111.32 > MAX_SIDE_KM - 0.5) {
    const c = (s + n) / 2;
    [s, n] = [c - halfKm / 111.32, c + halfKm / 111.32];
    cut = true;
  }
  const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
  return { box: [r5(w), r5(s), r5(e), r5(n)], cut };
}

/**
 * Land scout: scout the area on the map for land that fits, cell by cell. The layers come from
 * GET /scout once; the criteria re-score them here, so moving a control is instant. The
 * matching areas are listed largest first; "Look here" opens that spot's site card.
 */
export function ScoutPanel({ onLook }: { onLook: (lat: number, lon: number) => void }) {
  const { criteria, result, scored, setCriteria, run, toggle } = useScoutStore();
  const scout = result?.status === "done" ? result.scout : null;
  const tests = testsFor(criteria);
  const total = scored
    ? scored.areaM2.match + scored.areaM2.near + scored.areaM2.no + scored.areaM2.unknown
    : 0;

  const [cut, setCut] = useState(false);
  const start = () => {
    const v = viewBox();
    if (!v) return;
    setCut(v.cut);
    void run(v.box);
  };

  const select = <K extends keyof Criteria>(
    key: K,
    label: string,
    options: [Criteria[K], string][],
  ) => (
    <label className="flex items-center justify-between gap-2">
      <span className="text-muted">{label}</span>
      <select
        value={String(criteria[key])}
        onChange={(e) => {
          const opt = options.find(([v]) => String(v) === e.target.value);
          if (opt) setCriteria({ [key]: opt[0] } as Partial<Criteria>);
        }}
        className="rounded border border-rule bg-card px-1 py-0.5"
      >
        {options.map(([v, text]) => (
          <option key={String(v)} value={String(v)}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const check = (key: "avoidFlood" | "avoidWetland" | "septic" | "prime", label: string) => (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        checked={criteria[key]}
        onChange={(e) => setCriteria({ [key]: e.target.checked })}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="flex max-h-full w-80 flex-col overflow-hidden rounded-xl border border-rule bg-card/95 text-sm shadow-md backdrop-blur">
      <div className="flex items-center justify-between border-b border-rule px-3 py-2">
        <span className="font-serif text-base">Land scout</span>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="text-muted"
          aria-label="Close the land scout"
        >
          ✕
        </button>
      </div>
      <div className="space-y-3 overflow-y-auto px-3 py-2">
        <p className="text-xs text-muted">
          Find where land that suits you lies, before looking at listings: the area on the map (up
          to {MAX_SIDE_KM} km across) is read cell by cell from public maps, then matched to what
          you need.
        </p>
        <div className="space-y-1.5 text-xs">
          <label className="flex items-center justify-between gap-2">
            <span className="text-muted">Slope at most</span>
            <span className="flex items-center gap-1">
              <input
                type="range"
                min={5}
                max={30}
                step={1}
                value={criteria.maxSlopePct}
                onChange={(e) => setCriteria({ maxSlopePct: Number(e.target.value) })}
                aria-label="Steepest median slope"
              />
              <span className="w-8 text-right tabular-nums">{criteria.maxSlopePct}%</span>
            </span>
          </label>
          {check("avoidFlood", "Out of FEMA's 100-year floodplain")}
          {check("avoidWetland", "Out of mapped wetlands")}
          {check("septic", "Soil that takes a septic field")}
          {check("prime", "Prime farmland")}
          {select("maxBurnPct", "Wildfire chance a year", [
            [null, "any"],
            [0.1, "under 0.1%"],
            [0.5, "under 0.5%"],
            [1, "under 1%"],
            [2, "under 2%"],
          ])}
          {select("maxRoadM", "Road within", [
            [null, "any"],
            [200, "200 m (650 ft)"],
            [400, "400 m (¼ mi)"],
            [800, "800 m (½ mi)"],
            [1600, "1.6 km (1 mi)"],
          ])}
          {select("maxTownKm", "Town within", [
            [null, "any"],
            [10, "10 km (6 mi)"],
            [20, "20 km (12 mi)"],
            [40, "40 km (25 mi)"],
            [80, "80 km (50 mi)"],
          ])}
        </div>
        <button
          type="button"
          onClick={start}
          disabled={result?.status === "loading"}
          className="w-full rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60"
        >
          {result?.status === "loading"
            ? "Reading the maps… (a minute or two for a big area)"
            : scout
              ? "Scout the map's view again"
              : "Scout the map's view"}
        </button>
        {cut && result && (
          <p className="text-xs text-muted">
            The map&apos;s view is wider than {MAX_SIDE_KM} km, so the {MAX_SIDE_KM} km square at
            its centre was scouted. Zoom in, or move the map, to scout somewhere else.
          </p>
        )}
        {result?.status === "error" && (
          <p className="text-xs text-[#b5442f]">Couldn&apos;t scout here: {result.message}</p>
        )}
        {scout && scored && (
          <>
            <div className="rounded border border-rule p-2 text-xs">
              <p>
                <b className="text-base">{area(scored.areaM2.match)}</b> fits
                {total > 0 && (
                  <span className="text-muted">
                    {" "}
                    ({Math.round((100 * scored.areaM2.match) / total)}% of {area(total)})
                  </span>
                )}
                .
              </p>
              <ul className="mt-1 space-y-0.5">
                <li className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "#2f8f5b" }} />
                  Fits everything that&apos;s on
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "#e2a93b" }} />
                  Misses one: {area(scored.areaM2.near)}
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "#9a9a9a" }} />
                  Can&apos;t tell (no data): {area(scored.areaM2.unknown)}
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "#3a3f3c" }} />
                  Misses two or more: {area(scored.areaM2.no)}
                </li>
              </ul>
              {scored.areaM2.near > 0 && (
                <p className="mt-1 text-muted">
                  Kept out by one thing only:{" "}
                  {tests
                    .filter((t) => scored.onlyReason[t.id] > 0)
                    .sort((a, b) => scored.onlyReason[b.id] - scored.onlyReason[a.id])
                    .map(
                      (t) =>
                        `${t.label} ${area(scored.onlyReason[t.id] * scout.cell_m * scout.cell_m)}`,
                    )
                    .join("; ")}
                  .
                </p>
              )}
            </div>
            {scored.unknownLayers.length > 0 && (
              <p className="text-xs text-[#9a6a10]">
                Couldn&apos;t read{" "}
                {[...new Set(scored.unknownLayers.map((l) => LAYER_LABEL[l]))].join(", ")} (
                {scored.unknownLayers
                  .map((l) => scout.layers[l]?.note)
                  .filter(Boolean)
                  .slice(0, 1)
                  .join("")}
                ): those cells show as can&apos;t tell. Try again, or turn that criterion off.
              </p>
            )}
            {scored.clusters.length > 0 && (
              <div className="text-xs">
                <div className="mb-1 font-mono text-[11px] tracking-widest text-muted uppercase">
                  Largest fits
                </div>
                <ol className="space-y-1">
                  {scored.clusters.slice(0, 6).map((c, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span>
                        {i + 1}. {area(c.areaM2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          mapHandle()?.flyTo({ center: [c.lon, c.lat], zoom: 15, duration: 1200 });
                          onLook(c.lat, c.lon);
                        }}
                        className="rounded border border-rule px-2 py-0.5 hover:bg-sheet"
                      >
                        Look here
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <p className="text-[11px] leading-snug text-muted">
              Cells of {Math.round(scout.cell_m)} m; a cell is in a floodplain or wetland when over
              a tenth of it is, and its soil counts when half of it qualifies. Not checked here:
              zoning, water rights, access easements, or whether land is for sale. Sources:{" "}
              {[...new Set(Object.values(scout.layers).map((l) => l?.source))].join("; ")}. Read{" "}
              {scout.retrieved_at.slice(0, 10)}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
