import { ZONES } from "../building/defensible";
import type { FireBuilding, FireStatus } from "../building/fireCheck";

const DOT: Record<FireStatus, string> = {
  pass: "#7cc2aa",
  watch: "#f0c27a",
  fail: "#f0806f",
  check: "#9a9a9a",
};

/** The defensible-space zones, with the mapped trees standing in each. */
export function DefensibleKey({
  counts,
  buildings,
  treeSource,
  burnProbability,
  fire = null,
  onThin,
}: {
  counts: number[] | null;
  buildings: number;
  treeSource: string | null;
  burnProbability: number | null;
  /** Fire readiness, building by building. */
  fire?: FireBuilding[] | null;
  /** Thin the trees round building i to its crown gap (absent when the layout can't be edited). */
  onThin?: (i: number) => void;
}) {
  return (
    <div className="w-72 max-h-[70vh] space-y-2 overflow-y-auto rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
          Defensible space
        </span>
        <span className="text-white/55">
          {buildings} building{buildings === 1 ? "" : "s"}
        </span>
      </div>
      {buildings === 0 ? (
        <p className="text-white/70">Place a building to see the zones around it.</p>
      ) : (
        <ul className="space-y-1.5">
          {ZONES.map((z, i) => (
            <li key={z.id} className="flex items-start gap-2">
              <span className="mt-1.5 h-0.5 w-4 shrink-0" style={{ background: z.color }} />
              <span className="flex-1">
                {z.label} <span className="text-white/55">· {z.range}</span>
                <span className="block text-[11px] text-white/45">{z.advice}</span>
              </span>
              <span className="tabular-nums">
                {counts ? `${counts[i]} tree${counts[i] === 1 ? "" : "s"}` : "trees unknown"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {fire && fire.length > 0 && (
        <div className="space-y-1.5 border-t border-white/10 pt-2">
          <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
            Fire readiness
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-white/60">
            {(["fail", "watch", "pass", "check"] as const).map((k) => (
              <span key={k} className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: DOT[k] }} />
                {k === "check" ? "check on site" : k}
              </span>
            ))}
          </div>
          {fire.map((b, i) => (
            <details key={i} open={fire.length === 1} className="rounded bg-white/5 px-2 py-1">
              <summary className="flex cursor-pointer items-baseline gap-2">
                <span className="flex-1 truncate">{b.name}</span>
                {(["fail", "watch", "pass", "check"] as const).map((k) =>
                  b.counts[k] ? (
                    <span key={k} className="flex items-center gap-1 tabular-nums text-white/75">
                      <span className="h-2 w-2 rounded-full" style={{ background: DOT[k] }} />
                      {b.counts[k]}
                    </span>
                  ) : null,
                )}
              </summary>
              <ul className="mt-1 space-y-1">
                {b.items.map((it) => (
                  <li key={it.id} className="flex items-start gap-2 leading-snug">
                    <span
                      className="mt-1 h-2 w-2 shrink-0 rounded-full"
                      style={{ background: DOT[it.status] }}
                      title={it.status}
                    />
                    <span className="flex-1">
                      {it.label}
                      <span className="text-white/45"> · {it.source}</span>
                      <span className="block text-[11px] text-white/60">{it.found}</span>
                      {it.fix && it.status !== "pass" && (
                        <span className="block text-[11px] text-[#cfe6dc]">{it.fix}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {onThin && b.items.some((it) => it.id === "spacing" && it.status !== "pass") && (
                <button
                  type="button"
                  onClick={() => onThin(i)}
                  className="mt-1.5 rounded bg-[#7cc2aa] px-2 py-0.5 text-[11px] text-[#0f1512] hover:bg-[#9ad6c1]"
                >
                  Thin to {b.gapFt} ft out to 100 ft
                </button>
              )}
            </details>
          ))}
          <p className="text-[11px] leading-snug text-white/45">
            Grey items can&apos;t be seen from the map or the plan: check them on site. Roof classes
            are for the usual assembly; confirm the product&apos;s listing.
          </p>
        </div>
      )}
      <p className="text-[11px] leading-snug text-white/50">
        Zones as CAL FIRE and NFPA Firewise define them, measured from the walls.{" "}
        {counts
          ? `Trees: crowns from ${treeSource}, counted in the innermost zone they reach; shrubs under 1.5 m aren't mapped.`
          : "No tree map here (it comes with the free USGS land)."}
        {burnProbability != null &&
          ` This site's yearly wildfire likelihood: ${(burnProbability * 100).toFixed(2)}% (USDA Forest Service).`}
      </p>
    </div>
  );
}
