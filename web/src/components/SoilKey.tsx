import type { SoilMap } from "../api/types";
import { legend, THEMES, type SoilTheme } from "../soils/classes";

/** The 3D soil map's key: what it's coloured by, each class, and its share of the parcel. */
export function SoilKey({
  state,
  theme,
  onTheme,
}: {
  state:
    { status: "loading" } | { status: "error"; message: string } | { status: "done"; map: SoilMap };
  theme: SoilTheme;
  onTheme: (theme: SoilTheme) => void;
}) {
  const map = state.status === "done" ? state.map : null;
  const rows = map ? legend(map.units, theme) : [];
  const parcel = map?.units.some((u) => u.parcel_pct != null) ?? false;
  return (
    <div className="w-64 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Soils</span>
        <select
          value={theme}
          onChange={(e) => onTheme(e.target.value as SoilTheme)}
          aria-label="Colour the soil map by"
          className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-white outline-none hover:bg-white/15 [&>option]:text-black"
        >
          {THEMES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      {state.status === "loading" && <p className="text-white/60">Loading the soil survey…</p>}
      {state.status === "error" && <p className="text-[#f0a08f]">Unavailable: {state.message}</p>}
      {map && map.units.length === 0 && (
        <p className="text-white/60">{map.note ?? "No soil survey here"}</p>
      )}
      {rows.length > 0 && (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: r.color }} />
              <span className="flex-1">{r.label}</span>
              {parcel && (
                <span className="tabular-nums text-white/70">
                  {r.parcelPct == null || r.parcelPct < 0.05
                    ? "outside"
                    : r.parcelPct < 1
                      ? "<1%"
                      : `${r.parcelPct.toFixed(0)}%`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {map && (
        <p className="text-[11px] leading-snug text-white/50">
          {THEMES.find((t) => t.id === theme)?.hint}{" "}
          {parcel ? "Shares are of the drawn parcel. " : ""}
          USDA NRCS SSURGO, retrieved {map.retrieved_at.slice(0, 10)}. Hover units on the Map
          tab&apos;s soil map for the reasons behind each rating.
        </p>
      )}
    </div>
  );
}
