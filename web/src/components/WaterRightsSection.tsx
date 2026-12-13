import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { WaterRight, WaterRights } from "../api/types";
import { rightLine } from "../report/waterRights";

function Right({ r, far }: { r: WaterRight; far?: boolean }) {
  return (
    <li>
      <span className="font-mono">{r.number ?? "no number"}</span>
      {r.name && ` ${r.name}`}
      {far && r.miles != null && <span className="text-muted"> · {r.miles.toFixed(2)} mi</span>}
      <span className="block text-xs text-muted">
        {rightLine(r)}
        {r.link && (
          <>
            {" · "}
            <a className="underline" href={r.link} target="_blank" rel="noreferrer">
              record
            </a>
          </>
        )}
      </span>
    </li>
  );
}

/**
 * Water rights on the site card: rights the state records as used on this land (places of use
 * over the point) and diversions within a mile, from the state water agency. No owners.
 */
export function WaterRightsSection({ lat, lon }: { lat: number; lon: number }) {
  const [got, setGot] = useState<{ at: string; data: WaterRights | "error" } | null>(null);
  const at = `${lat},${lon}`;
  useEffect(() => {
    let live = true;
    api
      .waterRightsAt(lat, lon)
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
        Water rights (state records)
        {!w && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />}
      </h3>
      {w === "error" && (
        <p className="text-muted">Unknown: couldn&apos;t reach the Havenland API.</p>
      )}
      {w && w !== "error" && (
        <>
          {w.status === "unknown" && <p className="text-muted">Unknown. {w.notes[0]}</p>}
          {w.status !== "unknown" && (
            <>
              {w.places_of_use ? (
                w.here.length ? (
                  <div>
                    <p>
                      <b>{w.here.length}</b> right{w.here.length === 1 ? " is" : "s are"} recorded
                      as used on this land (oldest first):
                    </p>
                    <ul className="mt-1 space-y-1">
                      {w.here.map((r) => (
                        <Right key={`${r.number}-${r.priority}`} r={r} />
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p>No right is recorded as used on this land in the {w.state} records.</p>
                )
              ) : (
                <p className="text-muted">
                  {w.state} publishes no map of where rights are used: ask the seller for the decree
                  or ditch shares.
                </p>
              )}
              {w.nearby.length > 0 ? (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted">
                    {w.nearby.length} point{w.nearby.length === 1 ? "" : "s"} of diversion within{" "}
                    {w.radius_miles} mile{w.radius_miles === 1 ? "" : "s"} (wells, ditches, pumps)
                  </summary>
                  <ul className="mt-1 space-y-1">
                    {w.nearby.map((r) => (
                      <Right key={`${r.number}-${r.priority}-${r.miles}`} r={r} far />
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="text-xs text-muted">
                  No point of diversion within {w.radius_miles} mile in the {w.state} records.
                </p>
              )}
              {w.notes.map((n) => (
                <p key={n} className="text-xs text-muted">
                  {n}
                </p>
              ))}
              <p className="text-xs text-muted">
                {w.source}, read {w.retrieved_at.slice(0, 10)}.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
