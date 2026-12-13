import type { PondSite } from "../terrain/ponds";

const GAL_PER_M3 = 264.172;
const AF_PER_M3 = 1 / 1233.48;
const ACRE = 4046.86;
const YD3 = 0.764555;

const storage = (m3: number) =>
  m3 >= 1233.48
    ? `${(m3 * AF_PER_M3).toFixed(1)} acre-ft (${Math.round(m3).toLocaleString("en-US")} m³)`
    : `${Math.round(m3 * GAL_PER_M3).toLocaleString("en-US")} gal (${Math.round(m3)} m³)`;

export interface PondSoil {
  floor: string | null;
  fill: string | null;
}

/** The pond sites map's key: the best dam sites and natural basins, each measured. */
export function PondKey({
  state,
  damHeight,
  onDamHeight,
  soils,
  source,
}: {
  state: { status: "computing" } | { status: "done"; basins: PondSite[]; dams: PondSite[] };
  damHeight: number;
  onDamHeight: (m: number) => void;
  /** The NRCS ratings at each site's middle, dams then basins; null without a soil survey. */
  soils: { dams: PondSoil[]; basins: PondSoil[] } | null;
  source: string;
}) {
  const site = (p: PondSite, i: number, soil: PondSoil | undefined) => (
    <li key={i} className="rounded bg-white/5 p-1.5 leading-snug">
      <div className="flex items-baseline justify-between gap-2">
        <b>{p.kind === "dam" ? `Dam site ${i + 1}` : `Basin ${i + 1}`}</b>
        <span className="tabular-nums">{storage(p.storageM3)}</span>
      </div>
      <div className="text-white/70">
        {(p.areaM2 / ACRE).toFixed(2)} ac of water, up to {(p.maxDepthM / 0.3048).toFixed(0)} ft deep;{" "}
        {(p.catchmentM2 / ACRE).toFixed(1)} ac drain to it
      </div>
      {p.dam && (
        <div className="text-white/70">
          Dam {Math.round(p.dam.lengthM / 0.3048)} ft long, {Math.round(p.dam.heightM / 0.3048)} ft high:{" "}
          {Math.round(p.dam.fillM3 / YD3).toLocaleString("en-US")} yd³ of fill;{" "}
          {p.efficiency!.toFixed(1)} m³ of water per m³ of fill
        </div>
      )}
      {soil && (soil.floor || soil.fill) && (
        <div className="text-white/55">
          NRCS: pond floor {soil.floor?.toLowerCase() ?? "not rated"}
          {p.dam && `, dam fill ${soil.fill?.toLowerCase() ?? "not rated"}`}
        </div>
      )}
    </li>
  );
  return (
    <div className="max-h-[70vh] w-80 space-y-2 overflow-y-auto rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Pond sites</span>
        <label className="flex items-center gap-1 text-white/70">
          Dam
          <select value={damHeight} onChange={(e) => onDamHeight(Number(e.target.value))} className="rounded bg-white/90 px-1 text-[#0f1512]">
            {[2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>
                {Math.round(h / 0.3048)} ft
              </option>
            ))}
          </select>
        </label>
      </div>
      {state.status === "computing" && <p className="text-white/70">Trying dams along every drainage…</p>}
      {state.status === "done" && (
        <>
          {state.dams.length === 0 && state.basins.length === 0 && (
            <p className="text-white/70">No drainage here makes a pond with a dam of this height, and no natural hollows hold water.</p>
          )}
          {state.dams.length > 0 && <ol className="space-y-1.5">{state.dams.map((p, i) => site(p, i, soils?.dams[i]))}</ol>}
          {state.basins.length > 0 && <ol className="space-y-1.5">{state.basins.map((p, i) => site(p, i, soils?.basins[i]))}</ol>}
          <p className="text-[11px] leading-snug text-white/50">
            From the elevation ({source}): pools filled to the dam&apos;s crest (deep blue, dam sites; light blue, natural hollows). A 12 ft top and 3:1 slopes (NRCS&apos;s usual small-pond embankment). Whether the catchment fills it in a dry year, and whether the floor holds water, need a site visit; most states need a permit for a dam.
          </p>
        </>
      )}
    </div>
  );
} // prettier-ignore
