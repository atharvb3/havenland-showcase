import type { ReactNode } from "react";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { useSiteStore } from "../store/site";
import { grazing } from "../soils/grazing";
import type { SoilComponent, Sourced } from "../api/types";
import {
  FENCES,
  inside,
  newEdit,
  outline,
  pathLand,
  SURFACES,
  type DeckEdit,
  type DriveEdit,
  type EasementEdit,
  type FenceEdit,
  type NoteEdit,
  type ThinEdit,
  type DigEdit,
  type GroundCover,
  type HeightAt,
  type LandEdit,
  type LandShape,
  type LevelEdit,
  type PadSide,
  type SwaleEdit,
} from "../terrain/edits";
import {
  easementReport,
  enclosedM2,
  padWalls,
  pathThrough,
  swaleReport,
} from "../terrain/landwork";
import { useActiveSite } from "../store/site";
import { useEffect, useState } from "react";
import { api, apiUrl } from "../api/client";
import type { LandTrees } from "../api/types";
import { CROWN_GAP_FT, thinTrees } from "../terrain/thinning";
import { driveWinterSun, SHADY_H } from "../terrain/winterSun";
import { deckReport } from "../terrain/deck";
import { useMemo } from "react";
import { toLandFrame } from "../parcel/geometry";
import { insideRing } from "../building/setbacks";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const FT = 3.28084;
const SIDES: [PadSide, string][] = [
  ["n", "N"],
  ["s", "S"],
  ["e", "E"],
  ["w", "W"],
];

const chip = (on: boolean) =>
  `rounded px-2 py-0.5 text-xs ${on ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"}`;

/** Earth-moving edits: what covers the disturbed ground once the work is done. */
export function CoverField({ edit, set }: { edit: LandEdit; set: (p: Partial<LandEdit>) => void }) {
  const options: [GroundCover | null, string][] = [
    [null, "Left bare"],
    ["seed", "Seeded"],
    ["mulch", "Mulched"],
  ];
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-white/70" title="Erosion control: bare disturbed ground washes away">
        After the work
      </span>
      <span className="flex gap-1">
        {options.map(([c, label]) => (
          <button key={label} type="button" onClick={() => set({ cover: c })} className={chip((edit.cover ?? null) === c)}>
            {label}
          </button>
        ))}
      </span>
    </div>
  );
} // prettier-ignore

/** A rectangular pad's retaining walls: which sides, and how tall and long each is. */
export function PadWalls({
  edit,
  before,
  set,
}: {
  edit: LevelEdit;
  before: HeightAt;
  set: (p: Partial<LevelEdit>) => void;
}) {
  if (edit.shape.kind !== "rect")
    return <p className="text-[11px] text-white/50">Retaining walls go on a rectangular pad.</p>;
  const walls = edit.walls ?? [];
  const report = padWalls(edit, before);
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-white/70" title="A wall holds the pad's edge instead of a slope">
          Retaining walls
        </span>
        <span className="flex gap-1">
          {SIDES.map(([side, label]) => {
            const on = walls.includes(side);
            return (
              <button
                key={side}
                type="button"
                aria-pressed={on}
                aria-label={`Retaining wall on the ${label} side`}
                onClick={() => set({ walls: on ? walls.filter((x) => x !== side) : [...walls, side] })}
                className={chip(on)}
              >
                {label}
              </button>
            );
          })}
        </span>
      </div>
      {report.map((w) => (
        <p key={w.side} className="text-[11px] text-white/70">
          {w.side.toUpperCase()} wall: {fmt(w.lengthM, 1)} m long, up to <b>{fmt(w.maxHeightM, 1)} m</b>{" "}
          ({fmt(w.maxHeightM * FT, 1)} ft) tall, {fmt(w.faceM2)} m² of face.
          {w.maxHeightM > 1.2 && " Over about 4 ft, a wall usually needs an engineer's design."}
        </p>
      ))}
      {report.length > 0 && (
        <p className="text-[11px] leading-snug text-white/45">
          The wall stands where the slope would have: the pad keeps its size and the slope&apos;s
          ground is saved. Footings, drainage behind it and the wall type are the builder&apos;s.
        </p>
      )}
    </div>
  );
} // prettier-ignore

/** A swale or ditch: its depth and sides, its fall, and where water would sit. */
export function SwaleFields({
  edit,
  before,
  set,
  NumberField,
}: {
  edit: SwaleEdit;
  before: HeightAt;
  set: (p: Partial<SwaleEdit>) => void;
  NumberField: (p: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; hint?: string }) => ReactNode;
}) {
  const r = swaleReport(edit, before);
  return (
    <div className="space-y-1">
      <NumberField label="Depth" value={edit.depth} step={0.05} min={0.1} max={3} onChange={(depth) => set({ depth })} />
      <NumberField label="Side slopes" unit=":1" step={0.5} min={0.5} max={10} value={edit.side} hint="3:1 or gentler mows and grows grass; steeper is a ditch" onChange={(side) => set({ side })} />
      {r && (
        <p className="text-[11px] text-white/70">
          Falls {fmt(Math.abs(r.fallM), 2)} m ({fmt(r.gradePct, 1)} %) toward its {r.fallM >= 0 ? "end" : "start"}.
          {r.pondsAt.length
            ? ` Water would sit behind higher ground ${r.pondsAt.map((s) => `${fmt(s)} m`).join(", ")} along: deepen it there or re-route it.`
            : r.gradePct < 0.5
              ? " Barely falls: water will be slow to drain."
              : " It runs downhill all the way."}
        </p>
      )}
    </div>
  );
} // prettier-ignore

/** A dug pool or pond: its water, and a fence round it in one click. */
export function DigExtras({ edit }: { edit: DigEdit }) {
  const ground = useGroundStore((s) => s.heightAt);
  const addEdit = useLayoutStore((s) => s.addEdit);
  if (edit.water_y == null) return null;
  const fence = () => {
    const ring = outline({ ...edit.shape, w: edit.shape.w + 2.4, d: edit.shape.d + 2.4 }, 24);
    const shape = pathThrough([...ring, ring[0]], 0.3);
    const made = ground ? newEdit("fence", shape, ground, { name: `Fence round ${edit.name ?? "the water"}` }) : null;
    if (made && made.type === "fence") addEdit({ ...made, kind: "board", height: FENCES.board.height, post_spacing: FENCES.board.spacing });
  };
  return (
    <button type="button" onClick={fence} className="w-full rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20" title="A board fence 1.2 m out from the water's edge">
      Fence it round
    </button>
  );
} // prettier-ignore

/**
 * The end of a drive: a hammerhead turnaround (the fire code's: two 60 ft arms, 20 ft wide,
 * IFC Appendix D) or a parking pad for a number of cars (9 × 18 ft stalls).
 */
export function DriveExtras({ edit }: { edit: DriveEdit }) {
  const ground = useGroundStore((s) => s.heightAt);
  const addEdit = useLayoutStore((s) => s.addEdit);
  const pts = pathLand(edit.shape);
  if (pts.length < 2 || !ground) return null;
  const [px, pz] = pts[pts.length - 1];
  const [qx, qz] = pts[pts.length - 2];
  const l = Math.hypot(px - qx, pz - qz) || 1;
  const [dx, dz] = [(px - qx) / l, (pz - qz) / l];
  const hammerhead = () => {
    const arm = 60 / FT;
    const shape = pathThrough([[px - dz * arm, pz + dx * arm], [px + dz * arm, pz - dx * arm]], 20 / FT);
    const made = newEdit("drive", shape, ground, { name: "Hammerhead turnaround" });
    if (made && made.type === "drive") addEdit({ ...made, surface: edit.surface, depth: edit.depth, max_grade: edit.max_grade });
  };
  const parking = (cars: number) => {
    const deep = 18 / FT;
    const shape: LandShape = { kind: "rect", x: px + dx * (deep / 2 + 0.5), z: pz + dz * (deep / 2 + 0.5), w: (cars * 9) / FT, d: deep, rot: Math.atan2(dx, dz) };
    const kind = edit.surface === "paved" ? "paving" : "gravel";
    const made = newEdit("surface", shape, ground, { name: `Parking, ${cars} cars` });
    if (made && made.type === "surface") addEdit({ ...made, material: kind, depth: SURFACES[kind].depth });
  };
  return (
    <div className="flex flex-wrap gap-1 text-xs">
      <button type="button" onClick={hammerhead} className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20" title="Across the drive's end: 120 ft by 20 ft, room for a fire engine to turn (IFC Appendix D)">
        + Turnaround
      </button>
      {[2, 4].map((n) => (
        <button key={n} type="button" onClick={() => parking(n)} className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20" title={`${n} stalls of 9 × 18 ft past the drive's end`}>
          + Parking for {n}
        </button>
      ))}
    </div>
  );
} // prettier-ignore

/** An easement: what it's for, its length and area, and how much crosses a neighbour's land. */
export function EasementFields({ edit, set }: { edit: EasementEdit; set: (p: Partial<EasementEdit>) => void }) {
  const site = useActiveSite();
  const parcel = site?.boundary ? site.boundary.map((p) => toLandFrame(p, site.lat, site.lon)) : null;
  const r = easementReport(edit.shape, parcel, insideRing);
  return (
    <div className="space-y-1 text-xs">
      <div className="flex gap-1">
        {(["access", "utility"] as const).map((k) => (
          <button key={k} type="button" onClick={() => set({ purpose: k })} className={`flex-1 ${chip(edit.purpose === k)}`}>
            {k === "access" ? "Access (a drive)" : "Utility line"}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-white/70">
        {fmt(r.lengthM)} m ({fmt(r.lengthM * FT)} ft) by {fmt(edit.shape.w, 1)} m: {fmt(r.areaM2)} m² ({fmt(r.areaM2 / 4046.86, 2)} ac).
        {parcel ? (r.offParcelM > 0.5 ? ` ${fmt(r.offParcelM)} m crosses land beyond the parcel: the owner there grants it.` : " It stays on the parcel.") : " Draw the parcel boundary to see what crosses a neighbour's land."}
      </p>
      <p className="text-[11px] leading-snug text-white/45">An easement is a legal right, recorded with the deed; this is where it would run, for the conversation with the neighbour and a surveyor&apos;s description.</p>
    </div>
  );
} // prettier-ignore

/** A closed fence is a paddock: its area, and the paddocks the fences make in all. */
export function PaddockLine({ edit }: { edit: FenceEdit }) {
  const all = useLayoutStore((s) => s.landEdits);
  const soilField = useSiteStore((s) => s.fields.soil);
  const soil = soilField?.status === "done" ? ((soilField.data as Sourced<SoilComponent[] | null>)?.value ?? null) : null;
  const area = enclosedM2(edit.shape);
  if (area == null)
    return <p className="text-[11px] text-white/50">End the fence on its first point to close a paddock.</p>;
  const paddocks = all.flatMap((e) => (e.type === "fence" ? [enclosedM2(e.shape)] : [])).filter((a): a is number => a != null);
  const acres = area / 4046.86;
  const g = grazing(soil);
  // Native range unless the survey gives a pasture yield: a fenced homestead paddock is
  // usually managed, but the lower figure is the safe one to plan on, so both are said.
  const forage = g.range ?? g.pasture;
  return (
    <p className="text-[11px] text-white/70">
      Encloses <b>{fmt(area)} m²</b> ({fmt(acres, 2)} ac).
      {paddocks.length > 1 && ` ${paddocks.length} paddocks in all, ${fmt(paddocks.reduce((s, a) => s + a, 0) / 4046.86, 2)} ac, to graze in turn.`}{" "}
      {forage ? (
        <>
          At about {forage.aum.toFixed(2)} animal-unit months an acre ({g.range ? "native range" : "managed pasture"}, NRCS soil survey and handbook) it gives
          about <b>{fmt(acres * forage.aum, 1)} AUM a year</b>: {acres * forage.aum >= 12 ? `${fmt((acres * forage.aum) / 12, 1)} cows with calves all year` : `one cow and calf for ${fmt(acres * forage.aum, 1)} months`}, or {fmt((acres * forage.aum) / 12 / 0.15, 1)} goats all year.
          {g.range && g.pasture ? ` As managed pasture, about ${fmt(acres * g.pasture.aum, 1)} AUM.` : ""} A normal year&apos;s reference, not a promise: check with the county extension office.
        </>
      ) : (
        "How many animals it carries depends on the forage there: the soil survey gives none here, so ask the county extension office for the stocking rate."
      )}
    </p>
  );
} // prettier-ignore

/** Thinning: how far apart the crowns are kept, and how many of the area's trees come out. */
export function ThinFields({ edit, set }: { edit: ThinEdit; set: (p: Partial<ThinEdit>) => void }) {
  const site = useActiveSite();
  const [trees, setTrees] = useState<{ at: string; t: LandTrees | null } | null>(null);
  const at = site ? `${site.lat},${site.lon}` : "";
  useEffect(() => {
    if (!site || trees?.at === at) return;
    let live = true;
    api.landTrees(site.lat, site.lon).then((t) => live && setTrees({ at, t })).catch(() => live && setTrees({ at, t: null }));
    return () => { live = false; };
  }, [site, at, trees?.at]);
  const t = trees?.at === at ? trees.t : undefined;
  const inArea = t ? t.trees.filter(([x, z]) => inside(edit.shape, x, z)) : [];
  const out = t ? thinTrees(t.trees, edit.shape, edit.gap_m).size : 0;
  const ft = Math.round(edit.gap_m * FT);
  return (
    <div className="space-y-1 text-xs">
      <label className="flex items-center justify-between gap-2">
        <span className="text-white/70">Crowns kept apart</span>
        <select value={ft} onChange={(e) => set({ gap_m: Number(e.target.value) / FT })} className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]" aria-label="Crown spacing">
          {CROWN_GAP_FT.map((g) => <option key={g.ft} value={g.ft}>{g.label}</option>)}
        </select>
      </label>
      <p className="text-[11px] text-white/70">
        {t === undefined ? "Reading the mapped trees…" : !t ? "The mapped trees couldn't be read." : !inArea.length ? "No mapped trees stand in this area (the canopy map has the taller trees only; the photo shows more)." : `${out} tree${out === 1 ? "" : "s"} come out, the tallest kept${inArea.length ? ` (of ${inArea.length} in the area)` : ""}.`}
      </p>
      <p className="text-[11px] leading-snug text-white/45">CAL FIRE&apos;s spacing for defensible space: 10 ft between crowns on gentle ground, more on slopes. Trees from {t?.source ?? "the canopy height map"}, heights estimated; a forester marks the real ones.</p>
    </div>
  );
} // prettier-ignore

/** Midwinter sun along a drive, hills counted: the shady stretches where ice lingers. */
export function WinterSunLine({ edit }: { edit: DriveEdit }) {
  const heightAt = useGroundStore((s) => s.heightAt);
  const site = useActiveSite();
  const r = useMemo(() => (heightAt && site ? driveWinterSun(edit, heightAt, site.lat) : null), [edit, heightAt, site]);
  if (!r || !r.stations.length) return null;
  const hours = r.stations.map((p) => p.hours);
  return (
    <p className="text-[11px] text-white/70">
      Midwinter sun on it: {fmt(Math.min(...hours), 1)}–{fmt(Math.max(...hours), 1)} h.
      {r.shady.length
        ? ` Under ${SHADY_H} h, where ice lingers: ${r.shady.map((x) => `${fmt(x.fromM)}–${fmt(x.toM)} m${x.gradePct > 0.5 ? ` (up to ${fmt(x.gradePct, 1)} %)` : ""}`).join(", ")}.`
        : " No stretch is in shade most of the day."}{" "}
      <span className="text-white/45">Hills counted; trees aren&apos;t.</span>
    </p>
  );
} // prettier-ignore

/** A deck: its surface level, how high it stands, the stairs and guards it needs, its framing. */
export function DeckFields({ edit, before, set }: { edit: DeckEdit; before: HeightAt; set: (p: Partial<DeckEdit>) => void }) {
  const r = deckReport(edit, before);
  if (!r) return <p className="text-[11px] text-white/60">Part of it is off the land data.</p>;
  return (
    <div className="space-y-1 text-xs">
      <label className="flex items-center justify-between gap-2">
        <span className="text-white/70" title="Metres above the ground at the site point">Surface level</span>
        <span className="flex items-center gap-1">
          <input type="number" step={0.05} value={Math.round(edit.y * 100) / 100} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ y: v }); }} className="w-20 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]" aria-label="Deck surface level" />
          <span className="w-6 text-white/50">m</span>
        </span>
      </label>
      <p className="text-[11px] text-white/70">
        {fmt(r.areaM2, 1)} m² ({fmt(r.areaM2 * 10.7639)} ft²), {fmt(r.minHeightM * 100)}–{fmt(r.maxHeightM * 100)} cm over the ground ({fmt(r.maxHeightM * 39.37)}″ at most).
        {r.risers ? ` Stairs: ${r.risers} risers${r.stairRunM ? `, ${fmt(r.stairRunM, 1)} m of run` : ""} at the lowest edge.` : " A step at most to the ground."}
        {r.guardM > 0.5 ? ` A guard along ${fmt(r.guardM, 1)} m (${fmt(r.guardM * FT)} ft) where it stands over 30″.` : " No guard needed: it stays within 30″ of the ground."}
      </p>
      <p className="text-[11px] text-white/70">Framing: {r.joists} joists of {fmt(r.joistLengthM, 1)} m at 16″, {r.beams} beams, {r.posts} posts and footings, about {fmt(r.boardM)} m ({fmt(r.boardM * FT)} ft) of 5½″ deck board.</p>
      <p className="text-[11px] leading-snug text-white/45">Risers 7¾″ and treads 10″ (IRC R311.7.5), guards over 30″ (R312.1.1). Typical spacings; IRC R507&apos;s span tables set the joist and beam sizes, and a ledger on the house needs flashing and bolts.</p>
    </div>
  );
} // prettier-ignore

/** A note's photo: add one from the phone or computer, see it, take it off. */
export function NotePhoto({ edit, set }: { edit: NoteEdit; set: (p: Partial<NoteEdit>) => void }) {
  const site = useActiveSite();
  const [state, setState] = useState<"idle" | "sending" | string>("idle");
  if (!site) return null;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setState("sending");
    try {
      const { url } = await api.addPhoto(site.id, file);
      set({ photo: url });
      setState("idle");
    } catch (e) {
      setState(String(e).replace(/^.*→ \d+ /, ""));
    }
  };
  return (
    <div className="space-y-1 text-xs">
      {edit.photo && <img src={apiUrl(edit.photo)} alt={edit.text || "Note photo"} className="max-h-40 w-full rounded object-cover" />}
      <div className="flex items-center gap-1">
        <label className="cursor-pointer rounded bg-white/10 px-2 py-0.5 hover:bg-white/20">
          {state === "sending" ? "Sending…" : edit.photo ? "Change the photo" : "Add a photo"}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {edit.photo && <button type="button" onClick={() => set({ photo: null })} className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20">Take it off</button>}
      </div>
      {state !== "idle" && state !== "sending" && <p className="text-red-300">{state}</p>}
      <p className="text-[11px] text-white/45">Kept on this machine with the site (JPEG, PNG or WebP, up to 8 MB).</p>
    </div>
  );
} // prettier-ignore
