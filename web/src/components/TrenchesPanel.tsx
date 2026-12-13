import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Utilities } from "../api/types";
import { nearestTransmission, trenches, type PowerNear } from "../building/trenches";
import { toLandFrame } from "../parcel/geometry";
import { useLayoutStore } from "../store/layout";
import { useActiveSite } from "../store/site";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const FT = 3.28084;
const LABEL = {
  water: "Water from the well",
  sewer: "Sewer to the septic tank",
  power: "Power from the nearest line",
};

/** In the layout panel: each home's trenches, and the power lines mapped near the site. */
export function TrenchesPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  const onLand = owner?.kind === "site" && owner.frame === "land" && !!site;
  const homes = blocks.filter((b) => b.plan && !b.existing);
  const [utils, setUtils] = useState<{ at: string; u: Utilities | "error" } | null>(null);
  const at = site ? `${site.lat},${site.lon}` : "";
  useEffect(() => {
    if (!onLand || !site || !homes.length || utils?.at === at) return;
    let live = true;
    api.utilities(site.lat, site.lon)
      .then((u) => live && setUtils({ at, u }))
      .catch(() => live && setUtils({ at, u: "error" }));
    return () => { live = false; };
  }, [onLand, site, homes.length, at, utils?.at]);
  const u = utils?.at === at && utils.u !== "error" ? utils.u : null;
  const power: PowerNear | null = useMemo(() => {
    if (!u || !site) return null;
    const land = (p: [number, number]) => toLandFrame(p, site.lat, site.lon);
    return {
      local: u.local.lines.map((l) => l.points.map(land)),
      poles: u.local.points.map((p) => land([p.lon, p.lat])),
      transmission: u.transmission.lines.map((l) => ({ kv: l.voltage_kv, points: l.points.map(land) })),
    };
  }, [u, site]);
  const runs = useMemo(() => trenches(blocks, edits, power), [blocks, edits, power]);
  if (!onLand || !homes.length) return null;
  const tx = power ? homes.map((b) => ({ b, t: nearestTransmission(b, power) })).filter((x) => x.t) : [];
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Trenches and power</div>
      {runs.map((r, i) => (
        <div key={i} className="flex justify-between gap-2">
          <span className="text-white/70">{LABEL[r.kind]}{homes.length > 1 ? ` (${r.building})` : ""}</span>
          <span className="shrink-0 tabular-nums">{fmt(r.lengthM)} m ({fmt(r.lengthM * FT)} ft){r.crossesDrives ? ", under the drive" : ""}</span>
        </div>
      ))}
      {!utils ? (
        <p className="text-white/50">Looking for mapped power lines…</p>
      ) : !u ? (
        <p className="text-white/60">Power lines unknown: the map services couldn&apos;t be reached.</p>
      ) : (
        <>
          {u.local.status !== "ok" ? (
            <p className="text-white/60">Local lines and poles unknown: {u.local.note}.</p>
          ) : !u.local.lines.length && !u.local.points.length ? (
            <p className="text-white/60">No local lines or poles mapped nearby: rural lines are often missing from OpenStreetMap. Ask the electric co-op where the nearest transformer is.</p>
          ) : null}
          {tx.map(({ b, t }) => (
            <p key={b.id} className="text-white/70">Nearest transmission line{homes.length > 1 ? ` to ${b.plan!.name}` : ""}: {fmt(t!.d)} m ({fmt(t!.d * FT)} ft){t!.kv ? `, ${fmt(t!.kv)} kV` : ""}. Houses don&apos;t connect to these; they pass with a right-of-way the owner controls.</p>
          ))}
          {u.transmission.status !== "ok" && <p className="text-white/60">Transmission lines unknown: {u.transmission.note}.</p>}
        </>
      )}
      <p className="text-[11px] leading-snug text-white/45">Straight runs from the nearest wall, for planning; real trenches bend round things. Lines: {u ? [u.local.source, u.transmission.source].join("; ") : "OpenStreetMap and HIFLD"}. The utility sets where its service comes from.</p>
    </div>
  );
} // prettier-ignore
