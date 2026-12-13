import type { Emergency, EmergencyPlace } from "../api/types";
import { miles } from "./units";

/** "Bozeman Deaconess Hospital: 19 min, 13.2 mi by road", or the straight line when unrouted. */
export function driveText(p: EmergencyPlace): string {
  const name = p.name ?? (p.kind === "hospital" ? "An unnamed hospital" : "An unnamed station");
  if (p.drive_min == null || p.drive_km == null) {
    return `${name}: drive unknown; ${miles(p.straight_km)} in a straight line`;
  }
  return `${name}: ${Math.round(p.drive_min)} min, ${miles(p.drive_km)} by road`;
}

/** The fire-protection line: within ISO's 5 road miles of a station, or not, or unknown. */
export function isoText(e: Emergency): string {
  if (e.iso_unprotected == null)
    return "Fire protection: unknown (no drive distance to a station).";
  if (e.iso_unprotected) {
    return e.fire
      ? "More than 5 road miles from the nearest mapped fire station: insurers' ISO rating usually treats that as unprotected (Class 10), with higher premiums or fewer insurers. Ask the county which district covers the parcel and where its nearest station is."
      : "No fire station mapped within 25 miles: insurers' ISO rating usually treats a home more than 5 road miles from a station as unprotected (Class 10). Ask the county which district covers the parcel.";
  }
  return "Within 5 road miles of a mapped fire station (ISO counts road miles from the responding station; confirm it covers the parcel).";
}
