import { useState } from "react";
import type { Site, SoilMap, SoilUse } from "../api/types";
import { toLandFrame } from "../parcel/geometry";
import { legend, soilClass, THEMES, type SoilTheme } from "../soils/classes";
import { labelSpots, type Pt } from "../soils/labels";

/**
 * The land report's soils: the survey's map units drawn over the parcel (north up), and a
 * table of each unit with its share of the parcel and NRCS's ratings for the four uses, with
 * the reasons behind each. Everything is the survey's own data; nothing is interpolated.
 */

const USES: { id: SoilUse; label: string }[] = [
  { id: "septic", label: "Septic fields" },
  { id: "dwelling", label: "House" },
  { id: "road", label: "Gravel road" },
  { id: "solar", label: "Ground solar" },
  { id: "pond", label: "Pond floor" },
  { id: "embankment", label: "Dam fill" },
];

export function SoilSection({ site, map }: { site: Site; map: SoilMap }) {
  const [theme, setTheme] = useState<SoilTheme>("septic");
  const frame = (p: number[]): Pt => toLandFrame([p[0], p[1]], site.lat, site.lon);
  const units = new Map(map.units.map((u) => [u.mukey, u]));
  const parcel = site.boundary?.map((p) => frame(p)) ?? null;
  const shown = map.units.filter((u) => !parcel || (u.parcel_pct ?? 0) >= 0.05);

  // North-up view: the parcel and a margin, or the whole soil box without one.
  const pts = parcel ?? [frame([map.box[0], map.box[3]]), frame([map.box[2], map.box[1]])];
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const pad = parcel
    ? 0.25 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
    : 0;
  const view = [
    Math.min(...xs) - pad,
    Math.min(...zs) - pad,
    Math.max(...xs) + pad,
    Math.max(...zs) + pad,
  ];
  const size = Math.max(view[2] - view[0], view[3] - view[1]);

  const shapes = map.features.features.flatMap((f) => {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    return polys.map((poly) => ({
      mukey: f.properties.mukey,
      rings: poly.map((r) => r.map(frame)),
    }));
  });
  const labels = labelSpots(shapes, view, parcel);

  return (
    <section className="mt-10 print:break-before-page">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-serif text-xl">Soils {parcel ? "on the parcel" : "around the site"}</h2>
        <div className="flex flex-wrap gap-1 print:hidden">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              aria-pressed={theme === t.id}
              className={`rounded-full px-2.5 py-0.5 text-[11px] ${
                theme === t.id ? "bg-contour text-on-contour" : "bg-black/5 hover:bg-black/10"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {map.units.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{map.note ?? "No soil survey here."}</p>
      ) : (
        <div className="mt-3 grid gap-8 sm:grid-cols-[1fr_1.4fr] print:grid-cols-[1fr_1.4fr]">
          <figure className="print:break-inside-avoid">
            <svg
              viewBox={`${view[0]} ${view[1]} ${size} ${size}`}
              className="aspect-square w-full bg-tint"
              aria-label="Soil map units"
            >
              {shapes.map((s, i) => {
                const unit = units.get(s.mukey);
                return (
                  <path
                    key={i}
                    d={s.rings.map((r) => `M${r.map((p) => p.join(",")).join("L")}Z`).join("")}
                    fill={unit ? soilClass(unit, theme).color : "#a3a3a3"}
                    fillOpacity={0.75}
                    fillRule="evenodd"
                    stroke="#fdfbf5"
                    strokeWidth={1.2}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
              {parcel && (
                <polygon
                  points={parcel.map((p) => p.join(",")).join(" ")}
                  fill="none"
                  stroke="#1b2a23"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {[...labels].map(([mukey, [x, z]]) => (
                <text
                  key={mukey}
                  x={x}
                  y={z}
                  fontSize={size / 32}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="fill-ink font-mono font-semibold"
                  stroke="#fdfbf5"
                  strokeWidth={size / 220}
                  paintOrder="stroke"
                >
                  {units.get(mukey)?.symbol ?? ""}
                </text>
              ))}
            </svg>
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              {legend(shown, theme).map((r) => (
                <li key={r.label} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} />
                  {r.label}
                  {r.parcelPct != null && (
                    <span className="text-muted tabular-nums">
                      {r.parcelPct < 1 ? "<1%" : `${r.parcelPct.toFixed(0)}%`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <figcaption className="mt-1.5 text-[11px] leading-snug text-muted">
              North up, coloured by {THEMES.find((t) => t.id === theme)!.label.toLowerCase()}
              {parcel ? ", with the drawn boundary" : ""}. {map.source}, retrieved{" "}
              {map.retrieved_at.slice(0, 10)}.
            </figcaption>
          </figure>
          <div className="min-w-0 overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[30rem] border-collapse text-xs sm:min-w-0">
              <thead>
                <tr className="border-b border-rule text-left text-[11px] tracking-wide text-muted uppercase">
                  <th className="py-1 pr-2 font-normal">Unit</th>
                  {parcel && <th className="py-1 pr-2 text-right font-normal">Parcel</th>}
                  {USES.map((u) => (
                    <th key={u.id} className="py-1 pr-1 font-normal">
                      {u.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr
                    key={u.mukey}
                    className="border-b border-rule align-top print:break-inside-avoid"
                  >
                    <td className="py-1.5 pr-2">
                      <span className="font-mono font-semibold">{u.symbol ?? "?"}</span>{" "}
                      {u.component ?? "unknown"}
                      {u.pct_of_map_unit != null && (
                        <span className="text-muted"> ({u.pct_of_map_unit}%)</span>
                      )}
                      <span className="block text-[11px] leading-snug text-muted">
                        {u.name ?? "unnamed"} · {u.drainage ?? "drainage unknown"}
                      </span>
                    </td>
                    {parcel && (
                      <td className="py-1.5 pr-2 text-right tabular-nums">
                        {(u.parcel_pct ?? 0) < 1 ? "<1%" : `${u.parcel_pct!.toFixed(0)}%`}
                      </td>
                    )}
                    {USES.map((use) => {
                      const r = u.ratings[use.id] ?? { rating: null, reasons: [] };
                      const c = soilClass(u, use.id);
                      return (
                        <td key={use.id} className="py-1.5 pr-1">
                          <span className="flex items-center gap-1">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: c.color }}
                            />
                            {r.rating ?? "Not rated"}
                          </span>
                          {r.reasons.length > 0 && (
                            <span className="block text-[11px] leading-snug text-muted">
                              {r.reasons.join(", ")}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[11px] leading-snug text-muted">
              Ratings are NRCS&apos;s for each unit&apos;s largest major soil; smaller inclusions in
              a unit can rate differently. A septic rating isn&apos;t a percolation test, and a very
              limited soil may still take an engineered system.
              {parcel && map.parcel_unmapped_pct != null && map.parcel_unmapped_pct >= 1
                ? ` ${map.parcel_unmapped_pct.toFixed(0)}% of the parcel has no survey polygon.`
                : ""}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
