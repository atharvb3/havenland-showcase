import { useMemo } from "react";
import { StructuresSection } from "./ExistingTools";
import { PATH_TOOLS, useLayoutStore, type EditTool } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { driveCrossings, naturalFlow } from "../terrain/crossings";
import { Culverts } from "./Culverts";
import {
  CoverField,
  DigExtras,
  DriveExtras,
  EasementFields,
  PaddockLine,
  ThinFields,
  NotePhoto,
  DeckFields,
  WinterSunLine,
  PadWalls,
  SwaleFields,
} from "./LandWorkFields";
import { PhaseSelect } from "./PhasesPanel";
import { LineProfile } from "./LineProfile";
import {
  allVolumes,
  DRIVE_SURFACES,
  driveReport,
  editedHeightAt,
  editLabel,
  FENCES,
  fencePosts,
  pathLength,
  SURFACES,
  meanHeight,
  rimLow,
  shapeArea,
  shapesGround,
  DEFAULT_SLOPES,
  plantPoints,
  TREE_KINDS,
  type LandEdit,
  type LandShape,
} from "../terrain/edits";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const FT = 3.28084;
const YD3 = 1.30795;
const GAL = 264.172;
/** 10 yd³ dump-truck loads for a volume of soil, m³ (bank measure). */
const trucks = (m3: number) => Math.ceil((Math.abs(m3) * YD3) / 10);

const TOOLS: { tool: EditTool; label: string; hint: string }[] = [
  { tool: "level", label: "Level a pad", hint: "Flat ground for a building, cut and fill" },
  { tool: "pond", label: "Dig a pond", hint: "Gentle banks, holds water" },
  { tool: "hole", label: "Dig a hole", hint: "Steep sides: a cellar or footing dig" },
  { tool: "pool", label: "Pool", hint: "Straight sides, 1.6 m deep, filled" },
  { tool: "raise", label: "Raise a berm", hint: "A mound or bank of fill" },
  { tool: "clear", label: "Clear trees", hint: "Take the mapped trees out of an area" },
  { tool: "thin", label: "Thin trees", hint: "Space the crowns apart, for fire safety" },
  { tool: "plant", label: "Plant trees", hint: "An orchard, shade trees or a windbreak row" },
];

const LAYOUT_TOOLS: { tool: EditTool; label: string; hint: string }[] = [
  {
    tool: "drive",
    label: "Grade a driveway",
    hint: "Click along it from the road; held to a grade",
  },
  { tool: "path", label: "Garden path", hint: "Click along it: gravel, paving or mulch" },
  { tool: "surface", label: "Lawn, beds, patio", hint: "Lawn, garden beds, gravel or paving" },
  { tool: "fence", label: "Fence", hint: "Click along its line: wire, rail, board or deer" },
  { tool: "deck", label: "Deck", hint: "A level platform on posts, with stairs and guards" },
  {
    tool: "swale",
    label: "Swale or ditch",
    hint: "Click along it: a channel that follows the fall",
  },
];

const PARCEL_TOOLS: { tool: EditTool; label: string; hint: string }[] = [
  {
    tool: "lot_line",
    label: "Split into lots",
    hint: "Draw a line across the parcel, edge to edge",
  },
  {
    tool: "easement",
    label: "Easement",
    hint: "A strip for access or a utility line, often across a neighbour",
  },
  { tool: "note", label: "Pin a note", hint: "“Big oak, keep”: a note on a spot" },
];

/** The tool that draws more of a path edit. */
const pathTool = (e: LandEdit): EditTool =>
  e.type === "drive" ||
  e.type === "fence" ||
  e.type === "lot_line" ||
  e.type === "swale" ||
  e.type === "easement"
    ? e.type
    : "path";

/** Left: the land tools, under the blocks (real land only). */
export function LandPalette() {
  const placing = useLayoutStore((s) => s.placingEdit);
  const start = useLayoutStore((s) => s.startPlacingEdit);
  const edits = useLayoutStore((s) => s.landEdits);
  const selected = useLayoutStore((s) => s.selectedEditId);
  const select = useLayoutStore((s) => s.selectEdit);
  const base = useGroundStore((s) => s.base);
  return (
    <div className="w-44 space-y-1 rounded bg-black/55 p-2 text-sm text-white shadow backdrop-blur">
      <div className="px-1 pb-1 font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Shape the land
      </div>
      {!base ? (
        <p className="px-1 text-[11px] leading-snug text-white/60">
          Land edits work on the free USGS land, where the elevation is known point by point.
        </p>
      ) : (
        <>
          {[...TOOLS, "Drives and landscape", ...LAYOUT_TOOLS, "Parcel", ...PARCEL_TOOLS].map(
            (item) =>
              typeof item === "string" ? (
                <div
                  key={item}
                  className="px-1 pt-1.5 pb-0.5 font-mono text-[11px] tracking-widest text-white/60 uppercase"
                >
                  {item}
                </div>
              ) : (
                <button
                  key={item.tool}
                  type="button"
                  onClick={() => start(placing === item.tool ? null : item.tool)}
                  className={`block w-full rounded px-2 py-1 text-left ${
                    placing === item.tool ? "bg-[#7cc2aa] text-[#0f1512]" : "hover:bg-white/10"
                  }`}
                >
                  <div>{item.label}</div>
                  <div
                    className={`text-[11px] ${placing === item.tool ? "text-[#0f1512]/70" : "text-white/50"}`}
                  >
                    {item.hint}
                  </div>
                </button>
              ),
          )}
          {edits.length > 0 && (
            <div className="space-y-0.5 border-t border-white/10 pt-1">
              {edits.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => select(selected === e.id ? null : e.id)}
                  className={`block w-full truncate rounded px-2 py-0.5 text-left text-xs ${
                    selected === e.id ? "bg-[#f2c14e] text-[#0f1512]" : "hover:bg-white/10"
                  }`}
                >
                  {editLabel(e)}
                </button>
              ))}
            </div>
          )}
          <p className="px-1 pt-1 text-[11px] leading-snug text-white/60">
            {placing === "move"
              ? "Click the land to move it there. Esc cancels."
              : placing && PATH_TOOLS.has(placing)
                ? "Click along the line, a point per click. Backspace takes a point back; Enter or Esc finishes."
                : placing
                  ? "Click the land to put it there. Esc cancels."
                  : "Pick a tool, then click the land. Click a shape to select it."}
          </p>
        </>
      )}
      <StructuresSection />
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  step = 0.5,
  min,
  max,
  unit = "m",
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  hint?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs" title={hint}>
      <span className="text-white/70">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          value={Math.round(value * 100) / 100}
          step={step}
          min={min}
          max={max}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
          }}
          className="w-20 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
        />
        <span className="w-6 text-white/50">{unit}</span>
      </span>
    </label>
  );
}

/** Right: the selected land edit's size, levels and slopes, and what it moves. */
export function EditPanel() {
  const s = useLayoutStore();
  const base = useGroundStore((g) => g.base);
  const source = useGroundStore((g) => g.source);
  const extent = useGroundStore((g) => g.extent);
  const index = s.landEdits.findIndex((e) => e.id === s.selectedEditId);
  const edit = index >= 0 ? s.landEdits[index] : null;
  const volumes = useMemo(() => (base ? allVolumes(base, s.landEdits) : null), [base, s.landEdits]);
  // The ground this edit starts from: the data, reshaped by the edits before it.
  const before = useMemo(
    () => (base && index >= 0 ? editedHeightAt(base, s.landEdits.slice(0, index)) : null),
    [base, s.landEdits, index],
  );
  if (!edit || !before) return null;
  const v = volumes?.[index] ?? null;
  const set = (patch: Partial<LandEdit>) => s.updateEdit(edit.id, patch);
  const shape = (patch: Partial<LandShape>) => set({ shape: { ...edit.shape, ...patch } });
  const mean = meanHeight(before, edit.shape);
  const rim = edit.type === "dig" ? rimLow(before, edit.shape) : null;
  const m3 = (n: number) => `${fmt(n, n < 10 ? 1 : 0)} m³ (${fmt(n * YD3, n < 10 ? 1 : 0)} yd³)`;
  const net = v ? v.cutM3 - v.fillM3 : 0;
  const path = edit.shape.kind === "path";
  const points = edit.shape.points?.length ?? 0;
  const drawing = s.drawingEditId === edit.id;
  const drive = edit.type === "drive" ? driveReport(edit, before) : null;
  const flow =
    edit.type === "drive" && base && extent ? naturalFlow(base, extent.n, extent.radius) : null;
  const crossings = edit.type === "drive" && flow ? driveCrossings(edit, flow) : null;
  const pct = (g: number) => `${fmt(g * 100, 1)} %`;

  return (
    <div className="space-y-2 rounded bg-white/5 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <input
          value={edit.name ?? ""}
          placeholder={editLabel({ ...edit, name: null })}
          maxLength={60}
          onChange={(e) => set({ name: e.target.value || null })}
          className="min-w-0 flex-1 rounded bg-transparent px-0.5 font-medium text-white placeholder:text-white ring-white/20 focus:ring-1 focus:outline-none"
        />
        {edit.type !== "fence" && edit.type !== "lot_line" && edit.type !== "note" && (
          <span className="shrink-0 text-[11px] text-white/50">
            {fmt(shapeArea(edit.shape))} m²
          </span>
        )}
      </div>
      {path && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-white/70">
            {points} point{points === 1 ? "" : "s"}, {fmt(pathLength(edit.shape), 1)} m long (
            {fmt(pathLength(edit.shape) * FT)} ft)
          </span>
          <button
            type="button"
            onClick={() =>
              drawing ? s.startPlacingEdit(null) : s.drawPath(edit.id, pathTool(edit))
            }
            className={`rounded px-2 py-0.5 ${drawing ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"}`}
            title={drawing ? "Finish the line (Enter)" : "Click the land to carry the line on"}
          >
            {drawing ? "Done" : "Add points"}
          </button>
        </div>
      )}
      <div className="flex gap-1">
        {(path || edit.type === "note" ? [] : (["rect", "ellipse"] as const)).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => shape({ kind: k })}
            className={`flex-1 rounded px-2 py-0.5 text-xs ${
              edit.shape.kind === k
                ? "bg-[#7cc2aa] text-[#0f1512]"
                : "bg-white/10 hover:bg-white/20"
            }`}
          >
            {k === "rect" ? "Rectangle" : "Oval"}
          </button>
        ))}
        <button
          type="button"
          onClick={() => s.startPlacingEdit("move")}
          className={`rounded px-2 py-0.5 text-xs ${
            s.placingEdit === "move"
              ? "bg-[#7cc2aa] text-[#0f1512]"
              : "bg-white/10 hover:bg-white/20"
          }`}
          title="Then click the land where it should go"
        >
          Move
        </button>
        <button
          type="button"
          onClick={() => s.removeEdit(edit.id)}
          className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-red-500/60"
          title="Delete (Del)"
        >
          Delete
        </button>
      </div>
      {edit.type === "note" && (
        <textarea
          value={edit.text}
          maxLength={500}
          rows={3}
          autoFocus={!edit.text}
          placeholder="What's here: a tree to keep, soft ground after rain, the best view…"
          aria-label="Note"
          onChange={(e) => set({ text: e.target.value })}
          className="w-full rounded bg-white/90 px-1.5 py-1 text-xs text-[#0f1512]"
        />
      )}
      {edit.type === "note" && <NotePhoto edit={edit} set={set} />}
      <div className="space-y-1">
        {edit.type !== "fence" && edit.type !== "lot_line" && edit.type !== "note" && (
          <NumberField
            label="Width"
            value={edit.shape.w}
            step={path ? 0.1 : 0.5}
            min={path ? 0.3 : 1}
            max={path ? 30 : 400}
            onChange={(w) => shape(path ? { w, d: w } : { w })}
          />
        )}
        {!path && edit.type !== "note" && (
          <>
            <NumberField
              label="Depth (N–S)"
              value={edit.shape.d}
              min={1}
              max={400}
              onChange={(d) => shape({ d })}
            />
            <NumberField
              label="Turn"
              unit="°"
              step={5}
              value={(edit.shape.rot * 180) / Math.PI}
              onChange={(deg) => shape({ rot: (deg * Math.PI) / 180 })}
            />
          </>
        )}
      </div>

      {edit.type === "drive" && (
        <div className="space-y-1">
          <div className="flex gap-1">
            {(["gravel", "paved", "dirt"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set({ surface: k, depth: DRIVE_SURFACES[k].depth })}
                className={`flex-1 rounded px-1 py-0.5 text-xs ${
                  edit.surface === k
                    ? "bg-[#7cc2aa] text-[#0f1512]"
                    : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {DRIVE_SURFACES[k].label}
              </button>
            ))}
          </div>
          <NumberField
            label="Steepest grade"
            unit="%"
            step={1}
            min={1}
            max={40}
            value={edit.max_grade * 100}
            hint="Rise per 100 m of run the drive is held to, from its start (the road end)"
            onChange={(g) => set({ max_grade: g / 100 })}
          />
          <label className="flex items-center gap-1.5 text-xs text-white/70">
            <input
              type="checkbox"
              checked={!!edit.serves_lots}
              onChange={(e) => set({ serves_lots: e.target.checked })}
              className="accent-[#7cc2aa]"
            />
            A shared road for the lots (frontage counts along it)
          </label>
          <NumberField
            label="Side slopes"
            unit=":1"
            step={0.5}
            min={0.5}
            max={10}
            value={edit.batter}
            onChange={(batter) => set({ batter })}
          />
          {edit.surface !== "dirt" && (
            <NumberField
              label="Surfacing"
              value={edit.depth}
              step={0.05}
              min={0}
              max={1}
              hint="Depth of stone or paving laid on the graded ground"
              onChange={(depth) => set({ depth })}
            />
          )}
          {points < 2 ? (
            <p className="text-[11px] text-white/60">Click the land to lay its line.</p>
          ) : !drive ? (
            <p className="text-[11px] text-white/60">
              Grades unknown: part of the line is off the detailed land.
            </p>
          ) : (
            <div className="space-y-0.5 rounded bg-white/5 p-2 text-[11px] leading-snug">
              <p>
                Steepest <b>{pct(drive.maxGrade)}</b> over any 10 m (the ground along the line:{" "}
                {pct(drive.groundMaxGrade)}); {drive.riseM >= 0 ? "climbs" : "falls"}{" "}
                {fmt(Math.abs(drive.riseM), 1)} m end to end, {pct(drive.meanGrade)} on average.
              </p>
              {Math.abs(drive.endOffsetM) > 0.15 && (
                <p className="text-[#f2c14e]">
                  At its far end it is {fmt(Math.abs(drive.endOffsetM), 1)} m{" "}
                  {drive.endOffsetM < 0 ? "below" : "above"} the ground: held to{" "}
                  {pct(edit.max_grade)}, it can&apos;t follow the ground there. Allow a steeper
                  grade or a longer, winding line.
                </p>
              )}
              {crossings === null ? null : crossings.length === 0 ? (
                <p className="text-white/60">
                  No mapped drainage of half an acre or more crosses it.
                </p>
              ) : (
                crossings.map((c, i) => (
                  <p key={i} className="text-[#9fd3e6]">
                    {c.runM > 15 ? "Runs along" : "Crosses"} a drainage {fmt(c.along)} m from its
                    start: about {fmt(c.areaM2 / 4046.86, 1)} acres drain through
                    {c.runM > 15
                      ? `, for ${fmt(c.runM)} m: move the line off it`
                      : ": a culvert or a dip lets the water through"}
                    .
                  </p>
                ))
              )}
              {crossings && flow && (
                <Culverts crossings={crossings.filter((c) => c.runM <= 15)} flow={flow} />
              )}
              {edit.surface !== "dirt" && (
                <p>
                  {DRIVE_SURFACES[edit.surface].label}: {fmt(drive.surfaceM2)} m² (
                  {fmt(drive.surfaceM2 * FT * FT)} ft²), {m3(drive.surfaceM3)} at{" "}
                  {fmt(edit.depth * 100)} cm.
                </p>
              )}
            </div>
          )}
          <p className="text-[11px] leading-snug text-white/45">
            The surface follows the ground averaged over ±5 m, held to the grade from its start,
            level across. Width, grade and depth are design choices; a fire access road or county
            driveway standard may set them.
          </p>
        </div>
      )}
      {edit.type === "surface" && (
        <div className="space-y-1">
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(SURFACES) as (keyof typeof SURFACES)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set({ material: k, depth: SURFACES[k].depth })}
                className={`rounded px-1 py-0.5 text-xs ${
                  edit.material === k
                    ? "bg-[#7cc2aa] text-[#0f1512]"
                    : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {SURFACES[k].label.split(" /")[0]}
              </button>
            ))}
          </div>
          <NumberField
            label={`Depth of ${SURFACES[edit.material].what}`}
            value={edit.depth}
            step={0.02}
            min={0}
            max={2}
            onChange={(depth) => set({ depth })}
          />
          <p className="text-[11px] leading-snug">
            {fmt(shapeArea(edit.shape))} m² ({fmt(shapeArea(edit.shape) * FT * FT)} ft²);{" "}
            {m3(shapeArea(edit.shape) * edit.depth)} of {SURFACES[edit.material].what}.
          </p>
          <p className="text-[11px] leading-snug text-white/45">
            Laid on the ground as it is. Depths are typical, a design choice.
            {SURFACES[edit.material].clearsTrees
              ? " Mapped trees inside come out."
              : " Mapped trees inside stay."}
          </p>
        </div>
      )}
      {edit.type === "fence" && (
        <div className="space-y-1">
          <PaddockLine edit={edit} />
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(FENCES) as (keyof typeof FENCES)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  set({ kind: k, height: FENCES[k].height, post_spacing: FENCES[k].spacing })
                }
                className={`rounded px-1 py-0.5 text-xs ${
                  edit.kind === k ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {FENCES[k].label}
              </button>
            ))}
          </div>
          <NumberField
            label="Height"
            value={edit.height}
            step={0.1}
            min={0.3}
            max={5}
            onChange={(height) => set({ height })}
          />
          <NumberField
            label="Post spacing"
            value={edit.post_spacing}
            step={0.1}
            min={0.5}
            max={10}
            onChange={(post_spacing) => set({ post_spacing })}
          />
          <p className="text-[11px] leading-snug">
            {fmt(pathLength(edit.shape), 1)} m ({fmt(pathLength(edit.shape) * FT)} ft) of fence on{" "}
            {points > 1 ? fencePosts(edit).length : 0} posts.
          </p>
          <p className="text-[11px] leading-snug text-white/45">
            Heights and spacing are typical, a design choice. Gates aren&apos;t drawn.
          </p>
        </div>
      )}

      {edit.type === "level" && (
        <div className="space-y-1">
          <NumberField
            label="Pad level"
            value={edit.y}
            step={0.1}
            min={-300}
            max={300}
            hint="Metres above the ground at the site point"
            onChange={(y) => set({ y })}
          />
          {mean != null && Math.abs(mean - edit.y) > 0.05 && (
            <button
              type="button"
              onClick={() => set({ y: Math.round(mean * 100) / 100 })}
              className="w-full rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20"
              title="The ground's mean height under the pad: cut and fill about equal"
            >
              Balance cut and fill (level {fmt(mean, 2)} m)
            </button>
          )}
          <NumberField
            label="Side slopes"
            unit=":1"
            step={0.5}
            min={0.5}
            max={10}
            value={edit.batter}
            hint={`Metres across per metre up; ${DEFAULT_SLOPES.batter}:1 is common for compacted fill`}
            onChange={(batter) => set({ batter })}
          />
          <PadWalls edit={edit} before={before} set={set} />
        </div>
      )}
      {edit.type === "easement" && <EasementFields edit={edit} set={set} />}
      {edit.type === "thin" && <ThinFields edit={edit} set={set} />}
      {edit.type === "deck" && <DeckFields edit={edit} before={before} set={set} />}
      {edit.type === "swale" && (
        <SwaleFields edit={edit} before={before} set={set} NumberField={NumberField} />
      )}
      {edit.type === "dig" && mean != null && (
        <div className="space-y-1">
          <NumberField
            label="Depth"
            value={mean - edit.bottom_y}
            step={0.25}
            min={0.25}
            max={20}
            hint="Bottom, below the ground's mean height over the shape"
            onChange={(depth) => {
              const bottom = Math.round((mean - depth) * 100) / 100;
              const water =
                edit.water_y == null
                  ? null
                  : Math.max(bottom + 0.1, Math.min(edit.water_y, (rim ?? mean) - 0.15));
              set({ bottom_y: bottom, water_y: water });
            }}
          />
          <NumberField
            label="Side slopes"
            unit=":1"
            step={0.25}
            min={0.25}
            max={10}
            value={edit.side}
            hint="Metres across per metre down: 3:1 or gentler for a pond people can climb out of"
            onChange={(side) => set({ side })}
          />
          <label className="flex items-center justify-between gap-2 text-xs">
            <span className="text-white/70">Water</span>
            <input
              type="checkbox"
              checked={edit.water_y != null}
              onChange={(e) =>
                set({
                  water_y: e.target.checked
                    ? Math.min(edit.bottom_y + (mean - edit.bottom_y) * 0.8, (rim ?? mean) - 0.15)
                    : null,
                })
              }
              className="accent-[#7cc2aa]"
            />
          </label>
          {edit.water_y != null && (
            <NumberField
              label="Water depth"
              value={edit.water_y - edit.bottom_y}
              step={0.1}
              min={0.1}
              max={20}
              onChange={(d) => set({ water_y: Math.min(edit.bottom_y + d, (rim ?? mean) - 0.15) })}
              hint="Capped 15 cm under the lowest point of the rim, where it would spill"
            />
          )}
          <DigExtras edit={edit} />
        </div>
      )}
      {edit.type === "raise" && (
        <div className="space-y-1">
          <NumberField
            label="Height"
            value={edit.height}
            step={0.1}
            min={0.1}
            max={20}
            onChange={(height) => set({ height })}
          />
          <NumberField
            label="Side slopes"
            unit=":1"
            step={0.5}
            min={0.5}
            max={10}
            value={edit.side}
            onChange={(side) => set({ side })}
          />
        </div>
      )}

      {edit.type === "lot_line" && (
        <p className="text-[11px] leading-snug text-white/60">
          A line has to cross the parcel (or a lot) from edge to edge to cut it; the lots are listed
          below the layout. Bend it with more points; end a line on another to split a lot.
        </p>
      )}
      {path && points > 1 && <LineProfile shape={edit.shape} before={before} />}
      {shapesGround(edit) && <CoverField edit={edit} set={set} />}
      {edit.type !== "note" && edit.type !== "lot_line" && (
        <PhaseSelect value={edit.phase} onChange={(phase) => set({ phase })} />
      )}
      {edit.type === "drive" && <WinterSunLine edit={edit} />}
      {edit.type === "drive" && <DriveExtras edit={edit} />}
      {shapesGround(edit) && (
        <div className="space-y-0.5 rounded bg-white/5 p-2 text-[11px] leading-snug">
          {!v ? (
            <p className="text-white/60">
              Earthworks unknown: part of it is off the detailed land.
            </p>
          ) : (
            <>
              <p>
                Cut <b>{m3(v.cutM3)}</b>
                {v.maxCutM > 0.05 && <> (deepest {fmt(v.maxCutM, 1)} m)</>}
              </p>
              <p>
                Fill <b>{m3(v.fillM3)}</b>
                {v.maxFillM > 0.05 && <> (highest {fmt(v.maxFillM, 1)} m)</>}
              </p>
              {Math.abs(net) > 1 && (
                <p className="text-white/70">
                  {net > 0 ? "Spare soil to spread or haul" : "Soil to bring in"}:{" "}
                  {m3(Math.abs(net))}
                  {trucks(net) > 1 && `, about ${fmt(trucks(net))} loads of a 10 yd³ dump truck`}.
                </p>
              )}
              {v.waterM3 > 0 && (
                <p>
                  Holds <b>{fmt(v.waterM3)} m³</b> ({fmt(v.waterM3 * GAL)} gal) over{" "}
                  {fmt(v.waterAreaM2)} m² of water.
                </p>
              )}
              <p className="text-white/60">
                {fmt(v.areaM2)} m² of ground disturbed ({fmt(v.areaM2 * FT * FT)} ft²).
              </p>
            </>
          )}
          <p className="text-white/45">
            From {source ?? "the land's elevation"}, sampled every 0.25–0.5 m. Bank measure: soil
            swells about a quarter when dug and shrinks when compacted. The whole site&apos;s total,
            with topsoil, is in the layout panel; the grading plan is in the permit packet.
          </p>
        </div>
      )}
      {edit.type === "plant" && (
        <div className="space-y-1">
          <div className="flex gap-1">
            {(["fruit", "shade", "conifer"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  set({ kind: k, spacing: TREE_KINDS[k].spacing, height: TREE_KINDS[k].height })
                }
                className={`flex-1 rounded px-1 py-0.5 text-xs ${
                  edit.kind === k ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {{ fruit: "Fruit", shade: "Shade", conifer: "Conifer" }[k]}
              </button>
            ))}
          </div>
          <NumberField
            label="Spacing"
            value={edit.spacing}
            step={0.5}
            min={1}
            max={50}
            onChange={(spacing) => set({ spacing })}
          />
          <NumberField
            label="Mature height"
            value={edit.height}
            step={0.5}
            min={1}
            max={40}
            onChange={(height) => set({ height })}
          />
          <p className="text-[11px] leading-snug text-white/60">
            {plantPoints(edit).length} trees. A narrow shape plants one row; a wide one, offset
            rows. Drawn at the mature height you set, with a crown typical of the kind: a design
            choice, not a measurement. Real spacing depends on the species and rootstock.
          </p>
        </div>
      )}
      {edit.type === "clear" && (
        <p className="text-[11px] leading-snug text-white/60">
          The mapped trees standing in this shape come out; the ground stays as it is.
        </p>
      )}
    </div>
  );
}
