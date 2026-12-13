import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { WellStat, WellsNearby } from "../api/types";
import { feetFromFt } from "../report/units";

/** "most are 300–405 ft deep (median 365 ft)", or the values when there are too few. */
function range(s: WellStat | null, what: string): string | null {
  if (!s || s.n === 0) return null;
  if (s.values) return `${what}: ${s.values.map((v) => feetFromFt(v)).join(", ")}`;
  return `${what}: most ${Math.round(s.low!)}–${Math.round(s.high!)} ft (median ${feetFromFt(s.median!)}; ${Math.round(s.min!)}–${Math.round(s.max!)} ft in all)`;
}

/**
 * Wells nearby on the site card: what drillers reported for the water wells around the point,
 * from the state's registry. Never a prediction of the buyer's own well.
 */
export function WellsSection({ lat, lon }: { lat: number; lon: number }) {
  const [got, setGot] = useState<{ at: string; data: WellsNearby | "error" } | null>(null);
  const at = `${lat},${lon}`;
  useEffect(() => {
    let live = true;
    api
      .wellsNearby(lat, lon)
      .then((data) => live && setGot({ at, data }))
      .catch(() => live && setGot({ at, data: "error" }));
    return () => {
      live = false;
    };
  }, [lat, lon, at]);
  const w = got?.at === at ? got.data : null;
  return (
    <section className="space-y-2 px-5 py-4 text-sm">
      <h3 className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase">
        Wells nearby (drillers&apos; reports)
        {!w && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />}
      </h3>
      {w === "error" && <p className="text-muted">Unknown: couldn&apos;t reach the Havenland API.</p>}
      {w && w !== "error" && (
        <>
          {w.status === "unknown" && <p className="text-muted">Unknown. {w.notes[0]}</p>}
          {w.status === "none" && (
            <p className="text-muted">
              No water wells in the {w.state} registry within {w.radius_miles} miles: unknown here.
            </p>
          )}
          {w.status === "ok" && (
            <>
              <p>
                <b>{w.count}</b> water well{w.count === 1 ? "" : "s"} within {w.radius_miles} mile
                {w.radius_miles === 1 ? "" : "s"}
                {w.years && `, drilled ${w.years[0]}–${w.years[2]}`}.
              </p>
              <ul className="space-y-0.5">
                {[
                  range(w.depth_ft, "Depth"),
                  range(w.water_ft, "Water level when drilled"),
                  w.yield_gpm && w.yield_gpm.n > 0
                    ? w.yield_gpm.values
                      ? `Driller's test yield: ${w.yield_gpm.values.join(", ")} gpm`
                      : `Driller's test yield: median ${Math.round(w.yield_gpm.median!)} gpm (most ${Math.round(w.yield_gpm.low!)}–${Math.round(w.yield_gpm.high!)})`
                    : "Yield: unknown",
                ]
                  .filter(Boolean)
                  .map((t) => (
                    <li key={t}>{t}</li>
                  ))}
              </ul>
              {Object.keys(w.uses).length > 0 && (
                <p className="text-xs text-muted">
                  Uses: {Object.entries(w.uses).map(([u, n]) => `${u.toLowerCase()} ${n}`).join(", ")}
                </p>
              )}
              <details className="text-xs">
                <summary className="cursor-pointer text-muted">The nearest {w.nearest.length}</summary>
                <ul className="mt-1 space-y-0.5 font-mono tabular-nums">
                  {w.nearest.map((x, i) => (
                    <li key={i}>
                      {x.miles?.toFixed(2)} mi · {x.year ?? "year ?"} · {x.depth_ft ?? "?"} ft deep · water {x.water_ft ?? "?"} ft
                      {x.yield_gpm ? ` · ${x.yield_gpm} gpm` : ""}
                      {x.log_url ? (
                        <>
                          {" · "}
                          <a href={x.log_url} target="_blank" rel="noreferrer" className="underline">
                            {x.id ?? "log"}
                          </a>
                        </>
                      ) : (
                        x.id && ` · ${x.id}`
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          {w.status !== "unknown" &&
            w.notes.map((n) => (
              <p key={n} className="text-xs text-muted">
                {n}
              </p>
            ))}
          {w.source && (
            <p className="text-xs text-muted">
              {w.source}, read {w.retrieved_at.slice(0, 10)}. What drillers reported for other wells:
              not a forecast of yours. Depth and yield change within a few hundred feet in fractured
              rock; a level from drilling day isn&apos;t today&apos;s; a test yield isn&apos;t what a
              well sustains. Water rights are a separate question.
            </p>
          )}
        </>
      )}
    </section>
  );
} // prettier-ignore
