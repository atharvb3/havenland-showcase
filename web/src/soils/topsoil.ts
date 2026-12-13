import type { SoilMap } from "../api/types";
import { fromLandFrame } from "../parcel/geometry";
import { pathLand, type LandEdit } from "../terrain/edits";
import { unitAt } from "./lookup";

/**
 * Each edit's topsoil depth from the soil survey: the map unit under its middle (a line's
 * middle point), that unit's surface horizons or first layer, in metres. Null where the survey
 * has no unit there or gives no depth.
 */
export function surveyTopsoil(map: SoilMap, lat: number, lon: number) {
  return (e: LandEdit): number | null => {
    const pts = e.shape.kind === "path" ? pathLand(e.shape) : [[e.shape.x, e.shape.z] as const];
    const [x, z] = pts[Math.floor(pts.length / 2)];
    const unit = unitAt(map, fromLandFrame(x, z, lat, lon));
    return unit?.topsoil_cm != null ? unit.topsoil_cm / 100 : null;
  };
}
