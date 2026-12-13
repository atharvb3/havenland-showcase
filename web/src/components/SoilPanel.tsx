import { useEffect } from "react";
import type { SoilUnit, SoilUse } from "../api/types";
import { legend, soilClass, THEMES } from "../soils/classes";
import { useSoilStore } from "../store/soils";

/**
 * The soil map's panel: what it's coloured by, the legend (with each class's share of the
 * parcel), and the map unit under the pointer: its main soil, drainage, and NRCS's rating for
 * septic fields, a house, a gravel road and ground solar, each with the reasons behind it.
 */

const USES: { id: SoilUse; label: string }[] = [
  { id: "septic", label: "Septic fields" },
  { id: "dwelling", label: "House, no basement" },
  { id: "road", label: "Gravel road" },
  { id: "solar", label: "Ground solar" },
  { id: "pond", label: "Pond floor" },
  { id: "embankment", label: "Dam fill" },
];

interface Props {
  lat: number;
  lon: number;
  siteId?: string;
  /** The site's parcel: the map (and the shares) reload when it changes. */
  boundary?: unknown;
  /** In the phone's site sheet rather than floating over the map: full width, no max height. */
  docked?: boolean;
}

export function SoilPanel({ lat, lon, siteId, boundary, docked = false }: Props) {
  const { result, theme, focus, setTheme, setFocus, toggle, loadFor } = useSoilStore();
  useEffect(() => {
    void loadFor(lat, lon, siteId, boundary);
  }, [lat, lon, siteId, boundary, loadFor]);

  const map = result?.status === "done" ? result.map : null;
  const rows = map ? legend(map.units, theme) : [];
  const unit = map?.units.find((u) => u.mukey === focus) ?? null;
  const hasParcel = map?.units.some((u) => u.parcel_pct != null) ?? false;
  const themeDef = THEMES.find((t) => t.id === theme)!;

  return (
    <div
      className={`pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-rule bg-card/95 text-sm ${docked ? "w-full" : "max-h-full w-80 shadow-md backdrop-blur"}`}
      role="region"
      aria-label="Soil map"
    >
      <div className="flex items-center justify-between border-b border-rule px-3 py-2">
        <span className="font-medium">Soil map</span>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="rounded px-1.5 text-muted hover:bg-black/5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Close the soil map"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto px-3 py-2.5">
        <div>
          <div
            className="flex flex-wrap gap-1"
            role="radiogroup"
            aria-label="Colour the soil map by"
          >
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={theme === t.id}
                onClick={() => setTheme(t.id)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] pointer-coarse:min-h-10 pointer-coarse:px-3 ${
                  theme === t.id
                    ? "bg-contour text-on-contour"
                    : "bg-black/5 text-ink hover:bg-black/10"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-muted">{themeDef.hint}</p>
        </div>

        {result?.status === "loading" && (
          <p className="text-xs text-muted">Loading the soil survey…</p>
        )}
        {result?.status === "error" && (
          <p className="text-xs text-bad">Soil map unavailable: {result.message}</p>
        )}
        {map && map.units.length === 0 && (
          <p className="text-xs text-muted">{map.note ?? "No soil survey here"}</p>
        )}

        {rows.length > 0 && (
          <ul className="space-y-1">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center gap-2 text-xs">
                <span
                  className="h-3 w-3 shrink-0 rounded-sm ring-1 ring-black/10"
                  style={{ background: r.color }}
                />
                <span className="flex-1">{r.label}</span>
                {hasParcel && (
                  <span className="tabular-nums text-muted">
                    {share(r.parcelPct, " of parcel")}
                  </span>
                )}
              </li>
            ))}
            {hasParcel && map!.parcel_unmapped_pct != null && map!.parcel_unmapped_pct >= 1 && (
              <li className="text-[11px] text-muted">
                {map!.parcel_unmapped_pct.toFixed(0)}% of the parcel has no survey polygon
              </li>
            )}
          </ul>
        )}

        {unit ? (
          <UnitCard unit={unit} />
        ) : (
          map &&
          map.units.length > 0 && (
            <div>
              <div className="mb-1 text-[11px] text-muted">
                Map units {hasParcel ? "(largest share of the parcel first)" : ""} ·{" "}
                <span className="pointer-coarse:hidden">hover or pick one</span>
                <span className="hidden pointer-coarse:inline">tap one for its ratings</span>
              </div>
              <ul className="divide-y divide-rule">
                {map.units.map((u) => (
                  <li key={u.mukey}>
                    <button
                      type="button"
                      onMouseEnter={() => setFocus(u.mukey)}
                      onFocus={() => setFocus(u.mukey)}
                      onClick={() => setFocus(u.mukey)}
                      className="flex w-full items-center gap-2 py-1 text-left text-xs hover:bg-black/[0.03] pointer-coarse:min-h-11"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ background: soilClass(u, theme).color }}
                      />
                      <span className="w-10 shrink-0 font-mono font-medium">{u.symbol ?? "?"}</span>
                      <span className="flex-1 truncate">{u.name ?? "unnamed map unit"}</span>
                      {u.parcel_pct != null && (
                        <span className="tabular-nums text-muted">{share(u.parcel_pct, "")}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
      </div>
      {map && (
        <div className="border-t border-rule px-3 py-1.5 text-[11px] leading-snug text-muted">
          {map.source}, retrieved {map.retrieved_at.slice(0, 10)}. Ratings describe each map
          unit&apos;s largest major soil; inclusions vary. Not a perc test.
        </div>
      )}
    </div>
  );
}

/** A share of the parcel: "outside" for none (a unit that only touches it), "<1%" for slivers. */
function share(pct: number | null, suffix: string): string {
  if (pct == null || pct < 0.05) return "outside";
  return pct < 1 ? `<1%${suffix}` : `${pct.toFixed(0)}%${suffix}`;
}

function UnitCard({ unit }: { unit: SoilUnit }) {
  const setFocus = useSoilStore((s) => s.setFocus);
  return (
    <div className="rounded-lg border border-rule bg-sheet px-2.5 py-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            <span className="font-mono">{unit.symbol ?? "?"}</span> ·{" "}
            {unit.name ?? "unnamed map unit"}
          </div>
          <div className="text-[11px] text-muted">
            {unit.component ?? "main soil unknown"}
            {unit.pct_of_map_unit != null && ` (${unit.pct_of_map_unit}% of the unit)`}
            {unit.parcel_pct != null &&
              (unit.parcel_pct >= 0.05
                ? ` · ${unit.parcel_pct.toFixed(1)}% of the parcel`
                : " · outside the parcel")}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setFocus(null)}
          className="text-[11px] text-muted hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Back to the list of map units"
        >
          ✕
        </button>
      </div>
      <div className="mt-1 text-[11px] text-muted">
        {unit.drainage ?? "drainage unknown"} · hydrologic group{" "}
        {unit.hydrologic_group ?? "unknown"} · {unit.farmland_class ?? "farmland class unknown"}
      </div>
      <ul className="mt-2 space-y-1.5">
        {USES.map((use) => {
          const r = unit.ratings[use.id] ?? { rating: null, reasons: [] };
          const c = soilClass(unit, use.id);
          return (
            <li key={use.id} className="text-xs">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: c.color }}
                />
                <span className="flex-1">{use.label}</span>
                <span className="font-medium">{r.rating ?? "Not rated"}</span>
              </div>
              {r.reasons.length > 0 && (
                <div className="pl-4 text-[11px] text-muted">{r.reasons.join(" · ")}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
