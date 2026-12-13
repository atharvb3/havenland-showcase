import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { useActiveSite } from "../store/site";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { useZoningStore } from "../store/zoning";
import { toLandFrame } from "../parcel/geometry";
import { allVolumes } from "../terrain/edits";
import { eaveHeight, grossFloorArea, outsideSize, storeys, allRooms } from "../building/plan";
import { boxFootprint } from "../building/houseSiting";
import { zoningChecks, type ZBuilding } from "../building/zoningCheck";

const ACRE_M2 = 4046.8564224;

/** The zoning at the open site and the layout's checks against it (shared with Improve this
 * place): lot, coverage, height, spacing, ADUs, setbacks line by line, grading permits. */
export function useZoningChecks() {
  const site = useActiveSite();
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const base = useGroundStore((s) => s.base);
  const { result, load } = useZoningStore();
  const [roads, setRoads] = useState<{ at: string; lines: [number, number][][] | null } | null>(
    null,
  );
  const at = site ? `${site.lat},${site.lon}` : "";
  useEffect(() => {
    if (site) void load(site.lat, site.lon);
  }, [site, load]);
  useEffect(() => {
    if (!site || roads?.at === at) return;
    let live = true;
    api
      .roads(site.lat, site.lon, 1500)
      .then(
        (r) =>
          live &&
          setRoads({
            at,
            lines: r.roads.map((rd) => rd.points.map((p) => toLandFrame(p, site.lat, site.lon))),
          }),
      )
      .catch(() => live && setRoads({ at, lines: null }));
    return () => {
      live = false;
    };
  }, [site, at, roads]);

  const zoning = result?.status === "done" ? result.zoning : null;
  const checks = useMemo(() => {
    if (!site || !zoning) return null;
    const parcel = site.boundary?.map((p) => toLandFrame(p, site.lat, site.lon)) ?? null;
    const assessor = site.parcel_source?.acres_assessor ?? null;
    const lotM2 = assessor != null ? assessor * ACRE_M2 : (site.parcel?.area_m2 ?? null);
    const buildings: ZBuilding[] = blocks.flatMap((b): ZBuilding[] => {
      if (b.existing) {
        if (b.existing.demolish) return [];
        const f = boxFootprint(b.existing.footprint);
        return [
          {
            name: `Existing ${(b.existing.use ?? "building").toLowerCase()}`,
            footprint: { ...f, x: f.x + b.position[0], z: f.z + b.position[2] },
            dwelling: false,
            floorM2: b.existing.area_m2 ?? null,
            heightM: b.existing.height_m ?? null,
            storeys: b.existing.storeys,
          },
        ];
      }
      const p = b.plan;
      if (!p) return [];
      const size = outsideSize(p);
      const pitch = (p.roof.pitch_deg * Math.PI) / 180;
      const span = p.roof.ridge === "x" ? p.depth : p.width;
      const rise =
        p.roof.type === "flat"
          ? 0.3
          : p.roof.type === "shed"
            ? span * Math.tan(pitch)
            : (span / 2) * Math.tan(pitch);
      return [
        {
          name: p.name,
          footprint: {
            x: b.position[0],
            z: b.position[2],
            halfW: size.w / 2,
            halfD: size.d / 2,
            rotY: b.rotation_y,
          },
          dwelling:
            b.type === "house" ||
            b.type === "cabin" ||
            allRooms(p).some((r) => r.type === "bedroom"),
          floorM2: grossFloorArea(p),
          house: b.type === "house",
          heightM: eaveHeight(p) + rise,
          storeys: storeys(p),
        },
      ];
    });
    const disturbedM2 = base
      ? allVolumes(base, edits).reduce((s, v) => s + (v?.areaM2 ?? 0), 0)
      : 0;
    return zoningChecks({
      zoning,
      parcel,
      lotM2,
      lotSource: assessor != null ? "the assessor's" : "mapped",
      roads: roads?.at === at ? roads.lines : null,
      buildings,
      disturbedM2,
    });
  }, [site, zoning, blocks, edits, base, roads, at]);
  return { site, result, zoning, checks };
}
