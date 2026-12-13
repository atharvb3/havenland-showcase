import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Emergency } from "../api/types";
import { driveText, isoText } from "../report/emergency";

/**
 * How far help is, on the site card: the nearest hospital with an ER and the nearest fire
 * station by road (OpenStreetMap, routed by OSRM), and what the station distance means for
 * insurance. Untagged hospitals are listed as not confirmed, never counted as an ER.
 */
export function EmergencySection({ lat, lon }: { lat: number; lon: number }) {
  const [got, setGot] = useState<{ at: string; data: Emergency | "error" } | null>(null);
  const at = `${lat},${lon}`;
  useEffect(() => {
    let live = true;
    api
      .emergencyAt(lat, lon)
      .then((data) => live && setGot({ at, data }))
      .catch(() => live && setGot({ at, data: "error" }));
    return () => {
      live = false;
    };
  }, [lat, lon, at]);
  const e = got?.at === at ? got.data : null;
  const unconfirmed =
    e && e !== "error" ? e.hospitals.filter((h) => !h.er && h.name !== e.er?.name) : [];
  return (
    <section className="space-y-2 px-5 py-4 text-sm">
      <h3 className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase">
        Emergency help
        {!e && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />}
      </h3>
      {e === "error" && (
        <p className="text-muted">Unknown: couldn&apos;t reach the Havenland API.</p>
      )}
      {e && e !== "error" && (
        <>
          <p>
            <span className="text-muted">Nearest ER: </span>
            {e.er ? driveText(e.er) : "unknown (none confirmed nearby)"}
          </p>
          <p>
            <span className="text-muted">Nearest fire station: </span>
            {e.fire
              ? driveText(e.fire)
              : e.fire_stations[0]
                ? driveText(e.fire_stations[0])
                : "none mapped nearby"}
          </p>
          <p
            className={
              e.iso_unprotected
                ? "text-[#9a6a10]"
                : e.iso_unprotected === false
                  ? "text-[#1C8A64]"
                  : "text-muted"
            }
          >
            {isoText(e)}
          </p>
          {unconfirmed.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted">
                {unconfirmed.length} hospital{unconfirmed.length === 1 ? "" : "s"} nearby without an
                ER confirmed
              </summary>
              <ul className="mt-1 space-y-0.5">
                {unconfirmed.map((h) => (
                  <li key={h.osm}>
                    {driveText(h)} ·{" "}
                    <a
                      className="underline"
                      href={`https://www.openstreetmap.org/${h.osm}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      map
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="text-xs text-muted">
            {e.note} {e.source}, read {e.retrieved_at.slice(0, 10)}.
          </p>
        </>
      )}
    </section>
  );
}
