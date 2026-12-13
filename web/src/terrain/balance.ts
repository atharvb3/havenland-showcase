import {
  allVolumes,
  editedHeightAt,
  editLabel,
  shapesGround,
  type GroundCover,
  type HeightAt,
  type LandEdit,
} from "./edits";
import { siltFenceM } from "./landwork";

/**
 * The earthworks of the whole site in one place: every edit that shapes the ground, each
 * measured against the ground the edits before it left, added up. Cut and fill are bank
 * measure (soil as it lies, before it bulks up when dug or shrinks when compacted).
 *
 * Topsoil: the ground an edit disturbs is stripped first and stockpiled, to be spread back on
 * the finished surfaces. Its depth is either one number for the site (the person's), or each
 * edit's own from the soil survey under it (SSURGO's surface horizons); an edit the survey
 * can't answer for is listed, not guessed.
 *
 * Erosion control: disturbed ground left bare, seeded or mulched once the work is done, and
 * silt fence along the edges the ground falls away from.
 */

export interface EditEarthworks {
  id: string;
  label: string;
  cutM3: number;
  fillM3: number;
  areaM2: number;
  /** The topsoil depth used here, m, and the strip, m³ (null when the depth is unknown). */
  topsoilM: number | null;
  topsoilM3: number | null;
  cover: GroundCover | null;
  /** Silt fence along its downhill edge, m. */
  siltFenceM: number;
}

export interface SiteEarthworks {
  items: EditEarthworks[];
  cutM3: number;
  fillM3: number;
  /** Cut less fill: positive is soil left over to haul away, negative is soil to bring in. */
  netM3: number;
  disturbedM2: number;
  /** Topsoil stripped from the disturbed ground, m³ (the edits whose depth is known). */
  topsoilM3: number;
  /** Edits whose topsoil depth is unknown. */
  topsoilUnknown: string[];
  /** Edits that reach off the land grid, so couldn't be measured. */
  unmeasured: string[];
  /** Disturbed ground by what covers it afterwards, m², and silt fence, m. */
  bareM2: number;
  seededM2: number;
  mulchedM2: number;
  siltFenceM: number;
}

export function siteEarthworks(
  base: HeightAt,
  edits: readonly LandEdit[],
  topsoil: number | ((e: LandEdit) => number | null) = 0.15,
): SiteEarthworks {
  const depthOf = typeof topsoil === "number" ? () => topsoil : topsoil;
  const vols = allVolumes(base, edits);
  const items: EditEarthworks[] = [];
  const unmeasured: string[] = [];
  edits.forEach((e, i) => {
    if (!shapesGround(e)) return;
    const v = vols[i];
    if (!v) {
      unmeasured.push(editLabel(e));
      return;
    }
    const depth = depthOf(e);
    const cover = e.cover ?? null;
    items.push({
      cover,
      siltFenceM: siltFenceM(e, editedHeightAt(base, edits.slice(0, i))),
      id: e.id,
      label: editLabel(e),
      cutM3: v.cutM3,
      fillM3: v.fillM3,
      areaM2: v.areaM2,
      topsoilM: depth,
      topsoilM3: depth == null ? null : v.areaM2 * depth,
    });
  });
  const cutM3 = items.reduce((s, x) => s + x.cutM3, 0);
  const fillM3 = items.reduce((s, x) => s + x.fillM3, 0);
  const disturbedM2 = items.reduce((s, x) => s + x.areaM2, 0);
  return {
    items,
    cutM3,
    fillM3,
    netM3: cutM3 - fillM3,
    disturbedM2,
    topsoilM3: items.reduce((s, x) => s + (x.topsoilM3 ?? 0), 0),
    topsoilUnknown: items.filter((x) => x.topsoilM3 == null).map((x) => x.label),
    unmeasured,
    bareM2: items.reduce((s, x) => s + (x.cover ? 0 : x.areaM2), 0),
    seededM2: items.reduce((s, x) => s + (x.cover === "seed" ? x.areaM2 : 0), 0),
    mulchedM2: items.reduce((s, x) => s + (x.cover === "mulch" ? x.areaM2 : 0), 0),
    siltFenceM: items.reduce((s, x) => s + x.siltFenceM, 0),
  };
}
