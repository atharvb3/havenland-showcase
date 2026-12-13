import { REASONS, type Buildable } from "../terrain/buildable";
import type { Coverage } from "../building/coverage";

const acres = (m2: number) => `${(m2 / 4046.86).toFixed(m2 < 4046.86 * 10 ? 2 : 0)} ac`;
const both = (m2: number) => `${Math.round(m2).toLocaleString()} m² (${acres(m2)})`;

export interface BuildableSettings {
  setbackM: number;
  maxSlopeDeg: number;
  wetlandBufferM: number;
}

/** The buildable-area map's key: what's left to build on, what takes the rest, the choices
 * behind it, and the layout's impervious surface. */
export function BuildableKey({
  state,
  settings,
  onSettings,
  coverage,
  parcel,
  sources,
}: {
  state: { status: "loading" } | { status: "done"; result: Buildable };
  settings: BuildableSettings;
  onSettings: (s: BuildableSettings) => void;
  coverage: Coverage;
  parcel: boolean;
  sources: string[];
}) {
  const num = (label: string, key: keyof BuildableSettings, unit: string, max: number, hint: string) => (
    <label className="flex items-center justify-between gap-2" title={hint}>
      <span className="text-white/70">{label}</span>
      <span className="flex items-center gap-1">
        <input type="number" min={0} max={max} step={key === "maxSlopeDeg" ? 1 : 5} value={settings[key]}
          onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onSettings({ ...settings, [key]: Math.min(max, Math.max(0, v)) }); }}
          className="w-14 rounded bg-white/90 px-1 py-0.5 text-right text-[#0f1512]" />
        <span className="w-5 text-white/50">{unit}</span>
      </span>
    </label>
  );
  const b = state.status === "done" ? state.result : null;
  return (
    <div className="w-72 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Buildable area</span>
        <span className="text-white/60">{parcel ? "in the parcel" : "in this square"}</span>
      </div>
      {!b ? (
        <p className="text-white/60">Reading the flood and wetland maps…</p>
      ) : (
        <>
          <p>
            <b className="text-base">{both(b.buildableM2)}</b>
            <span className="block text-white/60">of {both(b.parcelM2)}; the largest single piece {both(b.largestM2)}.</span>
          </p>
          <ul className="space-y-0.5">
            {REASONS.filter((r) => r.key !== "parcel").map((r) => (
              <li key={r.key} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: `rgba(${r.color.slice(0, 3).join(",")},0.9)` }} />
                <span className="flex-1">{r.label}</span>
                <span className="tabular-nums">
                  {(r.key === "flood" && b.unknown.includes("flood")) || (r.key === "wetland" && b.unknown.includes("wetlands")) ? "unknown" : acres(b.outM2[r.key])}
                </span>
              </li>
            ))}
          </ul>
          {b.unknown.length > 0 && (
            <p className="text-[#f2c14e]">{b.unknown.map((u) => (u === "flood" ? "The flood map" : "The wetlands map")).join(" and ")} couldn&apos;t be read here, so {b.unknown.length > 1 ? "they aren't" : "it isn't"} taken out: check before relying on this.</p>
          )}
        </>
      )}
      <div className="space-y-1 border-t border-white/10 pt-1.5">
        {num("Setback from the parcel line", "setbackM", "m", 100, "The zoning district sets the real yards; 0 for none")}
        {num("Steepest ground to build on", "maxSlopeDeg", "°", 45, "15° is a common limit for building without big retaining walls")}
        {num("Wetland buffer", "wetlandBufferM", "m", 100, "Many counties and states keep buildings back from wetlands; 0 for none")}
        <p className="text-[11px] leading-snug text-white/45">Your choices until local rules are added. Ground cells are about {b ? b.cellM.toFixed(1) : "2"} m; not a survey or a wetland delineation.</p>
      </div>
      <div className="space-y-0.5 border-t border-white/10 pt-1.5">
        <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Impervious surface</div>
        {coverage.items.length === 0 ? (
          <p className="text-white/60">Nothing laid out yet.</p>
        ) : (
          <>
            <p>
              Roofs and paving <b>{Math.round(coverage.imperviousM2).toLocaleString()} m²</b>
              {b && b.parcelM2 > 0 && ` (${((100 * coverage.imperviousM2) / b.parcelM2).toFixed(1)} % of the ${parcel ? "parcel" : "square"})`}
              {coverage.gravelM2 > 0 && `; gravel ${Math.round(coverage.gravelM2).toLocaleString()} m² more, which some counties count`}.
            </p>
            <p className="text-[11px] text-white/45">Footprints to the walls&apos; outside face; lawns, beds, ponds and solar rows aren&apos;t counted.</p>
          </>
        )}
      </div>
      <p className="text-[11px] leading-snug text-white/45">{sources.join(" · ")}</p>
    </div>
  );
} // prettier-ignore
