import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { useLayoutStore } from "../store/layout";
import { useActiveSite } from "../store/site";
import { useBuildableStore } from "../store/buildable";
import { toLandFrame } from "../parcel/geometry";
import {
  lotChecks,
  lotYield,
  measureLots,
  ringArea,
  ROAD_NEAR,
  splitParcel,
  type Pt,
} from "../parcel/lots";
import { pathLand } from "../terrain/edits";

const acres = (m2: number) => (m2 / 4046.86).toFixed(2);
const FT = 3.28084;

/** Right: the lots the drawn lot lines cut the parcel into, each measured. */
export function LotsPanel() {
  const edits = useLayoutStore((s) => s.landEdits);
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  const buildable = useBuildableStore((s) => s.result);
  const lines = edits.filter((e) => e.type === "lot_line");
  // Drives marked as the lots' shared road give frontage like a mapped road.
  const shared = useMemo(
    () => edits.flatMap((e) => (e.type === "drive" && e.serves_lots ? [pathLand(e.shape)] : [])),
    [edits],
  );
  const [roads, setRoads] = useState<{ lines: Pt[][]; source: string } | "error" | null>(null);
  // The person's minimums until the rules layer brings the district's (blank: no check).
  const [minAcres, setMinAcres] = useState("");
  const [minFrontFt, setMinFrontFt] = useState("");
  const lat = site?.lat;
  const lon = site?.lon;
  const active = lines.length > 0 && owner?.kind === "site" && owner.frame === "land";
  useEffect(() => {
    if (!active || lat === undefined || lon === undefined || roads) return;
    let live = true;
    api
      .roads(lat, lon, 800)
      .then((r) => live && setRoads({ lines: r.roads.map((rd) => rd.points.map((p) => toLandFrame(p, lat, lon!))), source: r.source }))
      .catch(() => live && setRoads("error"));
    return () => {
      live = false;
    };
  }, [active, lat, lon, roads]);
  // Frontage is known once the mapped roads are read; with a shared road, at least along it.
  const mapped = roads && roads !== "error" ? roads.lines : null;
  const lots = useMemo(() => {
    if (!active || !site?.boundary) return null;
    const parcel = site.boundary.map((p) => toLandFrame(p, site.lat, site.lon));
    const pieces = splitParcel(parcel, lines.map((e) => pathLand(e.shape)));
    return measureLots(pieces, [...(mapped ?? []), ...shared], buildable);
  }, [active, site, lines, mapped, shared, buildable]);
  if (!active) return null;
  const known = mapped != null;
  // The most lots there can be, for the smallest lot (and least frontage) set.
  const parcelRing = site?.boundary ? site.boundary.map((p) => toLandFrame(p, site.lat, site.lon)) : null;
  const whole = parcelRing && known ? measureLots([parcelRing], [...mapped!, ...shared], buildable)[0] : null;
  const yieldOf =
    parcelRing && Number(minAcres) > 0
      ? lotYield({
          areaM2: whole?.buildableM2 ?? ringArea(parcelRing),
          frontageM: whole ? whole.frontageM : null,
          minAreaM2: Number(minAcres) * 4046.86,
          minFrontageM: Number(minFrontFt) > 0 ? Number(minFrontFt) / FT : null,
        })
      : null;
  const checks = lots
    ? lotChecks(lots, {
        minAreaM2: Number(minAcres) > 0 ? Number(minAcres) * 4046.86 : null,
        minFrontageM: Number(minFrontFt) > 0 ? Number(minFrontFt) / FT : null,
      })
    : [];
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs text-white">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Lots</div>
      {!lots ? (
        <p className="text-white/60">Draw or find the parcel boundary first (Map view): lots are cut from it.</p>
      ) : (
        <>
          <table className="w-full">
            <thead className="text-white/50">
              <tr><th className="text-left font-normal">Lot</th><th className="text-right font-normal">Acres</th><th className="text-right font-normal">Road frontage</th><th className="text-right font-normal">Buildable</th></tr>
            </thead>
            <tbody>
              {lots.map((l, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td className={`text-right tabular-nums ${checks[i].small ? "text-[#f2a65e]" : ""}`}>{acres(l.areaM2)}</td>
                  <td className={`text-right tabular-nums ${(known && l.frontageM < 1) || checks[i].narrow ? "text-[#f2a65e]" : ""}`}>
                    {known || l.frontageM >= 1 ? `${Math.round(l.frontageM * FT)} ft${known ? "" : "+"}` : roads === "error" ? "unknown" : "…"}
                  </td>
                  <td className="text-right tabular-nums">{l.buildableM2 == null ? "–" : `${acres(l.buildableM2)} ac`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {lots.length === 1 && <p className="text-white/60">No lot line crosses the parcel from edge to edge yet.</p>}
          {known && lots.some((l) => l.frontageM < 1) && (
            <p className="text-[#f2a65e]">A lot with no road frontage needs an access easement or a shared road (mark a drive as the lots&apos; shared road).</p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-white/60">
            <label className="flex items-center gap-1">
              Smallest lot
              <input value={minAcres} onChange={(e) => setMinAcres(e.target.value)} inputMode="decimal" placeholder="–" aria-label="Smallest lot, acres" className="w-12 rounded bg-white/90 px-1 py-0.5 text-right text-[#0f1512]" />
              ac
            </label>
            <label className="flex items-center gap-1">
              Least frontage
              <input value={minFrontFt} onChange={(e) => setMinFrontFt(e.target.value)} inputMode="decimal" placeholder="–" aria-label="Least frontage, feet" className="w-12 rounded bg-white/90 px-1 py-0.5 text-right text-[#0f1512]" />
              ft
            </label>
          </div>
          {yieldOf && (
            <p className="text-white/70">
              At most <b>{yieldOf.most} lot{yieldOf.most === 1 ? "" : "s"}</b>: {yieldOf.byArea} by {whole?.buildableM2 != null ? "buildable ground" : "area"}
              {yieldOf.byFrontage != null ? `, ${yieldOf.byFrontage} by road frontage` : Number(minFrontFt) > 0 ? ", frontage unknown until the roads are read" : ""}. Lines rarely fall so neatly, and a shared road takes ground.
            </p>
          )}
          {checks.some((c) => c.small || c.narrow) && (
            <p className="text-[#f2a65e]">
              {checks.flatMap((c, i) => [c.small ? `lot ${i + 1} is under ${minAcres} ac` : null, c.narrow ? `lot ${i + 1} has under ${minFrontFt} ft of frontage` : null]).filter(Boolean).join("; ")}.
            </p>
          )}
          <p className="text-[11px] leading-snug text-white/45">
            Areas are exact for the lines drawn on the parcel boundary you have (not a survey). Frontage: lot edges within {ROAD_NEAR} m of a road centreline, running along it
            {mapped ? ` (${roads !== "error" && roads ? roads.source : ""}${shared.length ? ", and the shared road" : ""})` : shared.length ? " (the shared road so far: “+” until the mapped roads are read)" : ""}.
            {buildable ? " Buildable from the Buildable area map." : " Turn on Analyze → Buildable area to count each lot's buildable ground."} The smallest lot and least frontage are your numbers until the rules layer brings the district&apos;s.
          </p>
        </>
      )}
    </div>
  );
} // prettier-ignore
