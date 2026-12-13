import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import { aiProblem, PROMPT_HINT, type AiProblem } from "./aiErrors";
import { useLayoutStore } from "../store/layout";
import { powerLayout } from "./electrical";
import { DORMER } from "./roof";
import type { Dormer, Furnishing, Room, Side } from "./plan";
import { FIXTURES, fixtureKind, newFurnishing } from "./fixtures";
import { autoFurniture } from "./furnish";
import { Blueprint, type Selection, type Tool } from "./Blueprint";
import { planToDxf } from "./dxf";
import { planToIfc } from "./ifc";
import { useActiveSite, useSiteStore } from "../store/site";
import { TakeoffTable } from "./TakeoffTable";
import { remodelDiff } from "./remodel";
import { overhangs } from "./overhangs";
import {
  AccessSection,
  AtticSection,
  BasementSection,
  CoolingSection,
  DaylightSection,
  ElectricalSection,
  FinishSection,
  LoadsSection,
  RoofSolarSection,
} from "./PlanChecks";
import { OptionsCompare, type DesignOption } from "./OptionsCompare";
import { download } from "../scene/export";
import {
  addFloor,
  addOpening,
  mergeCandidates,
  mergeRooms,
  removeOpening,
  removeTopFloor,
  splitRoom,
  updateOpening,
  updateRoom,
  withLevel,
} from "./edit";
import { ftIn } from "./dims";
import {
  allRooms,
  floorName,
  grossFloorArea,
  levelPlan,
  openingSpan,
  outsideSize,
  planWarnings,
  storeys,
  ROOM_TYPES,
  STOCK_DOORS,
  validatePlan,
  type BuildingPlan,
  type OpeningType,
  type RoofType,
} from "./plan";

const EXTERIORS = [
  "cedar_siding",
  "weathered_siding",
  "black_planks",
  "white_planks",
  "stucco",
  "brick",
  "concrete",
  "corrugated_metal",
  "glass",
];
const ROOFS = ["standing_seam", "slate", "clay_tile", "glass"];
const FLOORS = ["oak_floor", "plank_floor", "tile_floor", "terrazzo", "concrete_floor"];
const TRIMS = ["black_planks", "white_planks", "cedar_siding", "weathered_siding"];
const label = (k: string) => k.replace(/_/g, " ");

type AiState =
  | { kind: "idle" }
  | { kind: "hint"; message: string }
  | { kind: "working"; mode: "new" | "revise" | "options" }
  | ({ kind: "error" } & AiProblem)
  | { kind: "done"; note: string };

/** The building designer: AI drafting, an editable blueprint, and building settings. */
export function DesignerPanel({ blockId }: { blockId: string }) {
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  // The site point's ground (USGS 3DEP, from the site card), for the IFC's map conversion.
  const siteElevation = useSiteStore((s) => {
    const f = s.fields.elevation_m;
    return s.target?.siteId === site?.id && f?.status === "done" ? (f.data.value ?? null) : null;
  });
  const block = useLayoutStore((s) => s.blocks.find((b) => b.id === blockId));
  const update = useLayoutStore((s) => s.update);
  const design = useLayoutStore((s) => s.design);
  const dirty = useLayoutStore((s) => s.dirty);
  const saving = useLayoutStore((s) => s.status === "saving");
  const save = useLayoutStore((s) => s.save);
  const [draft, setDraft] = useState<BuildingPlan | null>(block?.plan ?? null);
  const [history, setHistory] = useState<{ past: BuildingPlan[]; future: BuildingPlan[] }>({ past: [], future: [] });
  const [selection, setSelection] = useState<Selection>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [prompt, setPrompt] = useState("");
  const [ai, setAi] = useState<AiState>({ kind: "idle" });
  const [options, setOptions] = useState<DesignOption[] | null>(null);
  const [level, setLevel] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [showChanges, setShowChanges] = useState(true);
  const [showPower, setShowPower] = useState(false);
  const errors = useMemo(() => (draft ? validatePlan(draft) : []), [draft]);
  const warnings = useMemo(() => (draft ? planWarnings(draft) : []), [draft]);

  // Keyboard: Delete removes the selected opening; Ctrl+Z / Ctrl+Y undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selection?.kind === "opening" && draft) {
        e.stopPropagation();
        applyView(removeOpening(view!, selection.id));
        setSelection(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection?.kind === "furniture" && draft) {
        e.stopPropagation();
        applyView({ ...view!, furniture: (view!.furniture ?? []).filter((f) => f.id !== selection.id) });
        setSelection(null);
      } else if (e.key.toLowerCase() === "r" && selection?.kind === "furniture" && draft) {
        const f = view!.furniture?.find((x) => x.id === selection.id);
        if (f) applyView({ ...view!, furniture: view!.furniture!.map((x) => (x.id === f.id ? { ...x, rot: turnQuarter(x.rot) } : x)) });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") undo();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") redo();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const lv = draft ? Math.min(level, storeys(draft) - 1) : 0;
  const view = draft ? levelPlan(draft, lv) : null;
  if (!block || !draft || !view) return null;

  /** An edit to the floor on show, put back into the building. */
  function applyView(next: BuildingPlan) {
    apply(withLevel(draft!, lv, next));
  }

  /** Record an edit; valid plans go straight to the 3D model and the layout. */
  function apply(next: BuildingPlan, base: BuildingPlan = draft!) {
    if (next === base) return;
    setHistory((h) => ({ past: [...h.past.slice(-49), base], future: [] }));
    setDraft(next);
    if (validatePlan(next).length === 0) update(blockId, { plan: next });
  }
  function undo() {
    setHistory((h) => {
      const prev = h.past[h.past.length - 1];
      if (!prev || !draft) return h;
      setDraft(prev);
      if (validatePlan(prev).length === 0) update(blockId, { plan: prev });
      return { past: h.past.slice(0, -1), future: [draft, ...h.future] };
    });
  }
  function redo() {
    setHistory((h) => {
      const next = h.future[0];
      if (!next || !draft) return h;
      setDraft(next);
      if (validatePlan(next).length === 0) update(blockId, { plan: next });
      return { past: [...h.past, draft], future: h.future.slice(1) };
    });
  }

  async function runOptions() {
    if (ai.kind === "working") return;
    if (prompt.trim().length < 3) return setAi({ kind: "hint", message: PROMPT_HINT });
    setAi({ kind: "working", mode: "options" });
    setOptions(null);
    try {
      const res = await api.planOptions(prompt.trim());
      setOptions(res.options);
      setAi({ kind: "done", note: [`${res.options.length} options by ${res.model}. Compare them below and pick one.`, ...(res.notices ?? [])].join(" ") });
    } catch (err) {
      setAi({ kind: "error", ...aiProblem(err) });
    }
  }

  async function runAi(mode: "new" | "revise") {
    if (ai.kind === "working") return;
    if (prompt.trim().length < 3) return setAi({ kind: "hint", message: PROMPT_HINT });
    setAi({ kind: "working", mode });
    try {
      const res = await api.generatePlan(prompt.trim(), mode === "revise" ? draft : null);
      apply(res.plan);
      setSelection(null);
      setAi({ kind: "done", note: [`Drafted by ${res.model}${res.attempts > 1 ? ` (fixed in ${res.attempts} tries)` : ""}. Edit it below, or undo.`, ...(res.notices ?? [])].join(" ") });
    } catch (err) {
      setAi({ kind: "error", ...aiProblem(err) });
    }
  }

  const sel = selection;
  const room = sel?.kind === "room" ? view.rooms.find((r) => r.id === sel.id) : undefined;
  const opening = sel?.kind === "opening" ? view.openings.find((o) => o.id === sel.id) : undefined;
  const piece = sel?.kind === "furniture" ? view.furniture?.find((f) => f.id === sel.id) : undefined;
  const setPiece = (patch: Partial<Furnishing>) =>
    applyView({ ...view, furniture: (view.furniture ?? []).map((f) => (f.id === piece!.id ? { ...f, ...patch } : f)) });
  const out = outsideSize(draft);
  const area = grossFloorArea(draft);
  const levels = storeys(draft);
  const baseline = block.baseline_plan ?? null;
  const diff = baseline ? remodelDiff(baseline, draft) : null;
  const exportBlock = errors.length ? `Fix the plan first: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}` : null;
  const beds = allRooms(draft).filter((r) => r.type === "bedroom").length;
  const baths = allRooms(draft).filter((r) => r.type === "bath").length;

  return (
    <div className="flex h-full w-[600px] max-w-[92vw] flex-col overflow-y-auto rounded-lg bg-sheet text-ink shadow-2xl">
      <div className="flex items-center gap-3 border-b border-rule px-4 py-2.5">
        <input
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          onBlur={() => draft.name.trim() && apply({ ...draft }, block.plan ?? draft)}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 font-serif text-xl hover:border-rule focus:border-rule focus:outline-none"
          aria-label="Building name"
        />
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => save()}
          className="rounded border border-rule bg-card px-3 py-1 text-sm disabled:opacity-40"
        >
          {saving ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
        <button type="button" onClick={() => design(null)} className="rounded bg-contour px-3 py-1 text-sm text-white">
          Done
        </button>
      </div>
      <div className="flex flex-wrap gap-x-3 px-4 pt-2 text-xs text-muted">
        <span title="To the outside face of the walls">{out.w.toFixed(2)} × {out.d.toFixed(2)} m outside ({ftIn(out.w)} × {ftIn(out.d)})</span>
        <span title="Gross floor area of every storey, to the outside face of the walls">{area.toFixed(1)} m² ({Math.round(area * 10.764)} ft²) gross{levels > 1 ? ` over ${levels} storeys` : ""}</span>
        {beds > 0 && <span>{beds} bedroom{beds > 1 ? "s" : ""}</span>}
        {baths > 0 && <span>{baths} bath{baths > 1 ? "s" : ""}</span>}
        <span>{draft.wall_height} m walls · {label(draft.roof.type)} roof</span>
      </div>

      <div className="space-y-2 border-b border-rule px-4 py-3">
        <textarea
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (ai.kind === "error" || ai.kind === "hint") setAi({ kind: "idle" });
          }}
          rows={2}
          placeholder="Describe it: “3-bedroom home, open kitchen facing south, mudroom on the north, stucco and a metal roof”, or a change: “make the second bedroom bigger”"
          className="w-full resize-none rounded border border-rule bg-card px-2 py-1.5 text-sm"
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" disabled={ai.kind === "working"} onClick={() => runAi("new")} className="rounded bg-contour px-3 py-1 text-white disabled:opacity-50">
            {ai.kind === "working" && ai.mode === "new" ? "Designing…" : "Design new"}
          </button>
          <button type="button" disabled={ai.kind === "working"} onClick={() => runAi("revise")} className="rounded border border-rule bg-card px-3 py-1 disabled:opacity-50">
            {ai.kind === "working" && ai.mode === "revise" ? "Revising…" : "Revise this plan"}
          </button>
          <button type="button" disabled={ai.kind === "working"} onClick={runOptions} className="rounded border border-rule bg-card px-3 py-1 disabled:opacity-50" title="Three different designs for the description, compared on size, cost, heat loss and sun">
            {ai.kind === "working" && ai.mode === "options" ? "Designing 3…" : "3 options"}
          </button>
          <span className="text-xs text-muted">
            {ai.kind === "working" && (ai.mode === "options" ? "The local model is drafting three designs; under a minute on a GPU, a few minutes on a CPU. Each is checked before it's shown." : "The local model is drafting; seconds on a GPU, about a minute on a CPU. Every draft is checked before it's used.")}
            {ai.kind === "done" && ai.note}
          </span>
        </div>
        {ai.kind === "hint" && <p className="text-xs text-muted" role="status">{ai.message}</p>}
        {ai.kind === "error" && (
          <div className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-800" role="alert">
            {ai.message}
            {ai.errors && <ul className="mt-1 list-disc pl-4">{ai.errors.slice(0, 6).map((e) => <li key={e}>{e}</li>)}</ul>}
            {ai.details && (
              <details className="mt-1 text-red-900/80">
                <summary className="cursor-pointer">Technical details</summary>
                <code className="mt-0.5 block font-mono text-[11px] break-words whitespace-pre-wrap">{ai.details}</code>
              </details>
            )}
          </div>
        )}
      </div>

      {options && (
        <div className="border-b border-rule px-4 py-3">
          <OptionsCompare
            options={options}
            onUse={(p) => { apply(p); setSelection(null); setOptions(null); setAi({ kind: "done", note: `Using "${p.name}". Edit it below, or undo.` }); }}
            onClose={() => setOptions(null)}
          />
        </div>
      )}

      <div className="flex items-center gap-1 px-4 pt-2 text-xs">
        {([["select", "Select"], ["door", "+ Door"], ["glass_door", "+ Glass door"], ["garage_door", "+ Garage door"], ["window", "+ Window"]] as [Tool, string][]).map(([t, l]) => (
          <button key={t} type="button" onClick={() => setTool(t)} className={`rounded px-2 py-1 ${tool === t ? "bg-contour text-on-contour" : "bg-card ring-1 ring-rule hover:bg-paper"}`}>
            {l}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-rule" />
        <button type="button" onClick={undo} disabled={!history.past.length} className="rounded bg-card px-2 py-1 ring-1 ring-rule disabled:opacity-40">Undo</button>
        <button type="button" onClick={redo} disabled={!history.future.length} className="rounded bg-card px-2 py-1 ring-1 ring-rule disabled:opacity-40">Redo</button>
        <span className="ml-auto text-muted">{tool === "select" ? "Drag walls to resize rooms" : "Click a wall to add it"}</span>
        <button
          type="button"
          disabled={!!exportBlock}
          onClick={() => download(new Blob([planToDxf(draft)], { type: "image/vnd.dxf" }), `${slug(draft.name)}.dxf`)}
          className="rounded bg-card px-2 py-1 ring-1 ring-rule hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
          title={exportBlock ?? "The floor plan for CAD (AutoCAD, LibreCAD, QCAD, SketchUp): metres, north up, AIA layer names"}
        >
          DXF
        </button>
        <button
          type="button"
          disabled={!!exportBlock}
          onClick={() => {
            const onLand = owner?.kind === "site" && owner.frame === "land" && site;
            const ifc = planToIfc(draft, {
              location: onLand ? { lat: site.lat, lon: site.lon, elevationM: siteElevation } : null,
              siteName: onLand ? site.name : undefined,
              placement: onLand ? { east: block.position[0], south: block.position[2], rotationY: block.rotation_y } : null,
            });
            download(new Blob([ifc], { type: "application/x-step" }), `${slug(draft.name)}.ifc`);
          }}
          className="rounded bg-card px-2 py-1 ring-1 ring-rule hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
          title={exportBlock ?? "IFC4 for BIM tools (Revit, ArchiCAD, Bonsai/BlenderBIM, FreeCAD): walls with openings, doors, windows, slab and rooms; on real land, placed and geo-referenced"}
        >
          IFC
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 px-4 pt-2 text-xs">
        {Array.from({ length: levels }, (_, k) => (
          <button key={k} type="button" onClick={() => { setLevel(k); setSelection(null); setNote(null); }} className={`rounded px-2 py-1 ${k === lv ? "bg-contour text-on-contour" : "bg-card ring-1 ring-rule hover:bg-paper"}`}>
            {floorName(k)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const res = addFloor(draft);
            if ("error" in res) return setNote(res.error);
            apply(res.plan);
            setLevel(levels);
            setSelection(null);
            setNote(`Added ${floorName(levels).toLowerCase()}: the rooms follow the floor below (stair over stair, baths over baths). Rename, split or merge them.`);
          }}
          className="rounded bg-card px-2 py-1 ring-1 ring-rule hover:bg-paper"
          title="Add a storey on top, starting from the floor below's room outlines"
        >
          + Floor
        </button>
        <label className="ml-auto flex items-center gap-1" title="Receptacles, switches, lights and smoke alarms where the code's minimums put them">
          <input type="checkbox" checked={showPower} onChange={(e) => setShowPower(e.target.checked)} className="accent-[#2e6b59]" /> Electrical
        </label>
        {showPower && <span className="basis-full text-muted">Duplex receptacles every 12 ft of wall (GFI: ground-fault; WP: weatherproof, outside), S switches inside each door, ⊗ a ceiling light per room, SD smoke alarms. Minimums by NEC 210.52 and IRC E3903, R314; the electrician lays out the circuits.</span>}
        {levels > 1 && (
          <button type="button" onClick={() => { apply(removeTopFloor(draft)); setLevel(Math.min(lv, levels - 2)); setSelection(null); setNote(null); }} className="rounded px-2 py-1 text-red-700 hover:underline">
            Remove {floorName(levels - 1).toLowerCase()}
          </button>
        )}
        {note && <span className="basis-full pt-1 text-muted">{note}</span>}
      </div>

      <div className="h-[400px] shrink-0 px-3 py-2">
        <Blueprint
          plan={view}
          selection={selection}
          tool={tool}
          rotation={block.rotation_y}
          onSelect={setSelection}
          power={showPower ? powerLayout(draft, lv) : undefined}
          changes={diff && showChanges ? { removed: diff.wallsRemoved.filter((w) => w.level === lv), added: diff.wallsAdded.filter((w) => w.level === lv) } : undefined}
          onPreview={(p) => setDraft(withLevel(draft, lv, p))}
          onCommit={(p) => apply(withLevel(draft, lv, p), block.plan ?? draft)}
          onAddOpening={(roomId, side, along) => {
            const { plan, id } = addOpening(view, roomId, side, along, tool as OpeningType);
            applyView(plan);
            setSelection({ kind: "opening", id });
            setTool("select");
          }}
        />
      </div>

      {errors.length > 0 && (
        <div className="mx-4 mb-2 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-900" role="alert">
          <span className="font-medium">Not applied to the 3D model, and DXF/IFC export is off, until fixed:</span>
          <ul className="mt-0.5 list-disc pl-4">{errors.slice(0, 5).map((e) => <li key={e}>{e}</li>)}</ul>
          {errors.length > 5 && <p className="mt-0.5">…and {errors.length - 5} more.</p>}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="mx-4 mb-2 rounded border border-amber-200 px-2 py-1.5 text-xs text-ink">
          <span className="font-medium">For the designer to check (the plan still works):</span>
          <ul className="mt-0.5 list-disc pl-4">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <FurnitureBar view={view} selectedRoom={room ?? null} onApply={applyView} onSelect={(id) => setSelection({ kind: "furniture", id })} />

      <div className="border-t border-rule px-4 py-3 text-sm">
        {piece ? (
          <Section title={fixtureKind(piece.kind).label}>
            {fixtureKind(piece.kind).stretch && (
              <Field label="Width (m)">
                <input type="number" step={0.05} min={fixtureKind(piece.kind).stretch![0]} max={fixtureKind(piece.kind).stretch![1]} value={piece.w} onChange={(e) => { const [lo, hi] = fixtureKind(piece.kind).stretch!; setPiece({ w: Math.min(hi, Math.max(lo, Number(e.target.value) || lo)) }); }} className="input w-24" />
              </Field>
            )}
            <p className="text-xs text-muted">{ftIn(piece.w)} × {ftIn(piece.d)}. Drag it on the plan; <b>R</b> turns it, <b>Delete</b> takes it out.</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setPiece({ rot: turnQuarter(piece.rot) })} className="text-xs underline">Turn it a quarter</button>
              <button type="button" onClick={() => { applyView({ ...view, furniture: (view.furniture ?? []).filter((f) => f.id !== piece.id) }); setSelection(null); }} className="text-xs text-red-700 hover:underline">Take it out</button>
            </div>
          </Section>
        ) : room ? (
          <Section title="Room">
            <Field label="Name"><input value={room.name} onChange={(e) => applyView(updateRoom(view, room.id, { name: e.target.value }))} className="input" /></Field>
            <Field label="Type">
              <select value={room.type} onChange={(e) => applyView(updateRoom(view, room.id, { type: e.target.value as typeof room.type }))} className="input">
                {ROOM_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
              </select>
            </Field>
            <p className="text-xs text-muted">{room.w} × {room.d} m. Drag its walls in the plan to resize.</p>
            <Row label="Split it">
              {([["v", "with a north–south wall"], ["h", "with an east–west wall"]] as const).map(([o, l]) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => {
                    const res = splitRoom(view, room.id, o);
                    if (!res.id) return setNote(`${room.name} is too small to split that way: each half needs 1.2 m.`);
                    applyView(res.plan);
                    // Openings the new wall ran through had to slide off it.
                    const moved = view.openings.filter((o) => {
                      const a = openingSpan(view, o);
                      const n = res.plan.openings.find((x) => x.id === o.id);
                      const b = n ? openingSpan(res.plan, n) : null;
                      return a && b && (Math.abs(a.from - b.from) > 0.01 || Math.abs(a.to - b.to) > 0.01);
                    }).length;
                    setNote(`Split ${room.name}, with a door in the new wall.${moved ? ` ${moved} door${moved > 1 ? "s or windows" : " or window"} in the way moved off the new wall.` : ""} Drag the wall to size the halves.`);
                  }}
                  className="rounded bg-card px-2 py-0.5 text-xs ring-1 ring-rule hover:bg-paper"
                >
                  {l}
                </button>
              ))}
            </Row>
            {mergeCandidates(view, room.id).length > 0 && (
              <Row label="Open it up">
                <span className="flex flex-wrap gap-1">
                  {mergeCandidates(view, room.id).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        applyView(mergeRooms(view, room.id, r.id));
                        setNote(`Took out the wall between ${room.name} and ${r.name}; doors in it went with it. Load-bearing walls are the engineer's call.`);
                      }}
                      className="rounded bg-card px-2 py-0.5 text-xs ring-1 ring-rule hover:bg-paper"
                      title={`Take out the wall between ${room.name} and ${r.name}`}
                    >
                      into {r.name}
                    </button>
                  ))}
                </span>
              </Row>
            )}
          </Section>
        ) : opening ? (
          <Section title={label(opening.type)}>
            <Field label="Type">
              <select value={opening.type} onChange={(e) => applyView(updateOpening(view, opening.id, { type: e.target.value as OpeningType }))} className="input">
                <option value="door">door</option><option value="glass_door">glass door</option><option value="garage_door">garage door</option><option value="window">window</option>
              </select>
            </Field>
            {(["width", "height", "sill"] as const).map((k) => (
              <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)} (m)`}>
                <input type="number" step={0.05} min={0} value={opening[k]} onChange={(e) => applyView(updateOpening(view, opening.id, { [k]: Number(e.target.value) }))} className="input w-24" />
              </Field>
            ))}
            {opening.type !== "window" && (
              <Field label="Stock size">
                <select value={STOCK_DOORS[opening.type].find((w) => w === opening.width && opening.height === STOCK_DOORS.height) ?? ""} onChange={(e) => e.target.value && applyView(updateOpening(view, opening.id, { width: Number(e.target.value), height: STOCK_DOORS.height }))} className="input">
                  <option value="">custom</option>
                  {STOCK_DOORS[opening.type].map((w) => <option key={w} value={w}>{ftIn(w)} × 6′-8″</option>)}
                </select>
              </Field>
            )}
            {opening.type === "door" && (
              <Field label="Hinges">
                <select value={opening.hinge ?? "start"} onChange={(e) => applyView(updateOpening(view, opening.id, { hinge: e.target.value === "end" ? "end" : null }))} className="input">
                  <option value="start">{opening.side === "n" || opening.side === "s" ? "west jamb" : "north jamb"}</option>
                  <option value="end">{opening.side === "n" || opening.side === "s" ? "east jamb" : "south jamb"}</option>
                </select>
              </Field>
            )}
            <button type="button" onClick={() => { applyView(removeOpening(view, opening.id)); setSelection(null); }} className="text-xs text-red-700 hover:underline">
              Remove {label(opening.type)}
            </button>
          </Section>
        ) : (
          <Section title="Building">
            <Field label="Wall height (m)">
              <input type="number" step={0.1} min={2.2} max={6} value={draft.wall_height} onChange={(e) => apply({ ...draft, wall_height: Number(e.target.value) })} className="input w-24" />
            </Field>
            <Field label="Roof">
              <select value={draft.roof.type} onChange={(e) => apply({ ...draft, roof: { ...draft.roof, type: e.target.value as RoofType } })} className="input">
                {["gable", "hip", "shed", "flat"].map((t) => <option key={t}>{t}</option>)}
              </select>
              <select value={draft.roof.ridge} onChange={(e) => apply({ ...draft, roof: { ...draft.roof, ridge: e.target.value as "x" | "y" } })} className="input" aria-label="Ridge direction">
                <option value="x">ridge east–west</option><option value="y">ridge north–south</option>
              </select>
            </Field>
            <Field label={`Pitch ${draft.roof.pitch_deg}°`}>
              <input type="range" min={0} max={45} value={draft.roof.pitch_deg} onChange={(e) => setDraft({ ...draft, roof: { ...draft.roof, pitch_deg: Number(e.target.value) } })} onPointerUp={() => apply({ ...draft }, block.plan ?? draft)} className="w-40 accent-[#2e6b59]" />
            </Field>
            {draft.roof.type === "gable" && <DormerFields plan={draft} onChange={(dormers) => apply({ ...draft, roof: { ...draft.roof, dormers } })} />}
            <Field label="Walls"><MatSelect value={draft.materials.exterior} options={EXTERIORS} onChange={(v) => apply({ ...draft, materials: { ...draft.materials, exterior: v } })} /></Field>
            <Field label="Roofing"><MatSelect value={draft.materials.roof} options={ROOFS} onChange={(v) => apply({ ...draft, materials: { ...draft.materials, roof: v } })} /></Field>
            <Field label="Floors"><MatSelect value={draft.materials.floor} options={FLOORS} onChange={(v) => apply({ ...draft, materials: { ...draft.materials, floor: v } })} /></Field>
            <Field label="Trim"><MatSelect value={draft.materials.trim} options={TRIMS} onChange={(v) => apply({ ...draft, materials: { ...draft.materials, trim: v } })} /></Field>
            <p className="text-xs text-muted">Click a room or a door/window in the plan to edit it.</p>
          </Section>
        )}
      </div>

      <div className="border-t border-rule px-4 py-3 text-sm">
        <div className="font-mono text-[11px] tracking-widest text-muted uppercase">Remodel</div>
        {!baseline ? (
          <div className="mt-1 space-y-1">
            <p className="text-xs text-muted">Remodelling a building that stands? Keep this plan as the building as it is, then change it: the app lists what changes (walls out and in, rooms, doors and windows, floors) and the quantities that differ.</p>
            <button type="button" onClick={() => { update(blockId, { baseline_plan: draft }); setNote("Kept this plan as the existing building. Changes from here are the remodel."); }} className="rounded border border-rule bg-card px-3 py-1 text-xs">
              Start a remodel from this plan
            </button>
          </div>
        ) : diff ? (
          <div className="mt-1 space-y-1.5 text-xs">
            {diff.same ? (
              <p className="text-muted">No changes yet: edit the plan and the changes show here and on the drawing (walls out dashed red, walls in orange).</p>
            ) : (
              <>
                <ul className="list-disc space-y-0.5 pl-4">
                  {(diff.removedM.interior > 0 || diff.removedM.exterior > 0) && <li>Walls taken out: {diff.removedM.interior.toFixed(1)} m inside{diff.removedM.exterior > 0 && `, ${diff.removedM.exterior.toFixed(1)} m outside`}</li>}
                  {(diff.addedM.interior > 0 || diff.addedM.exterior > 0) && <li>Walls put in: {diff.addedM.interior.toFixed(1)} m inside{diff.addedM.exterior > 0 && `, ${diff.addedM.exterior.toFixed(1)} m outside`}</li>}
                  {diff.storeysAdded !== 0 && <li>{diff.storeysAdded > 0 ? `${diff.storeysAdded} storey${diff.storeysAdded > 1 ? "s" : ""} added` : `${-diff.storeysAdded} storey${diff.storeysAdded < -1 ? "s" : ""} taken off`}</li>}
                  {Math.abs(diff.grossDeltaM2) > 0.05 && <li>Gross floor area {diff.grossDeltaM2 > 0 ? "+" : "−"}{Math.abs(diff.grossDeltaM2).toFixed(1)} m² ({Math.round(Math.abs(diff.grossDeltaM2) * 10.764)} ft²)</li>}
                  {diff.rooms.map((r, i) => <li key={`r${i}`}>{levels > 1 || (baseline.floors?.length ?? 0) > 0 ? `${r.storey}: ` : ""}{r.name}: {r.what}</li>)}
                  {diff.openings.map((o, i) => <li key={`o${i}`}>{label(o.kind)} {o.what} ({o.room}{levels > 1 ? `, ${o.storey.toLowerCase()}` : ""})</li>)}
                  {JSON.stringify(baseline.materials) !== JSON.stringify(draft.materials) && <li>Materials changed</li>}
                  {JSON.stringify(baseline.roof) !== JSON.stringify(draft.roof) && <li>Roof changed</li>}
                </ul>
                <table className="w-full text-[11px]">
                  <tbody>
                    {([
                      ["Interior wall (one face)", diff.takeoff.intWallM2, "m²"],
                      ["Exterior wall, net", diff.takeoff.extWallNetM2, "m²"],
                      ["Lining (drywall, paint)", diff.takeoff.liningM2, "m²"],
                      ["Roofing", diff.takeoff.roofM2, "m²"],
                      ["Windows", diff.takeoff.windows, ""],
                      ["Doors, inside / outside", diff.takeoff.intDoors, `/ ${diff.takeoff.extDoors > 0 ? "+" : ""}${diff.takeoff.extDoors}`],
                    ] as [string, number, string][]).filter(([, v]) => Math.abs(v) > 0.05).map(([l, v, u]) => (
                      <tr key={l}><td className="text-muted">{l}</td><td className="text-right tabular-nums">{v > 0 ? "+" : ""}{Number.isInteger(v) ? v : v.toFixed(1)} {u}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[11px] text-muted">Measured from the two plans. Remodel costs vary too much with what&apos;s found inside walls for a per-area price; take these quantities to a builder. Whether a wall can come out is the structural engineer&apos;s call.</p>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <label className="flex items-center gap-1"><input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} className="accent-[#2e6b59]" /> Show changes on the plan</label>
              <button type="button" onClick={() => { apply(baseline); setSelection(null); }} className="text-xs underline">Back to the existing plan</button>
              <button type="button" onClick={() => update(blockId, { baseline_plan: null })} className="text-xs text-red-700 underline">Stop the remodel</button>
            </div>
          </div>
        ) : null}
      </div>

      {owner?.kind === "site" && owner.frame === "land" && site && (
        <SunSide plan={draft} rotY={block.rotation_y} lat={site.lat} onOverhang={(o) => apply({ ...draft, roof: { ...draft.roof, overhang: o } })} />
      )}

      <AccessSection plan={draft} />
      <FinishSection plan={draft} />
      <ElectricalSection plan={draft} />
      <AtticSection plan={draft} onPitch={(p) => apply({ ...draft, roof: { ...draft.roof, pitch_deg: p } })} />
      {owner?.kind === "site" && <LoadsSection plan={draft} />}
      {owner?.kind === "site" && owner.frame === "land" && site && (
        <>
          <BasementSection plan={draft} block={block} onBasement={(b) => apply({ ...draft, basement: b })} />
          <CoolingSection plan={draft} rotY={block.rotation_y} lat={site.lat} lon={site.lon} siteId={site.id} />
          <DaylightSection plan={draft} rotY={block.rotation_y} lat={site.lat} />
          <RoofSolarSection plan={draft} rotY={block.rotation_y} lat={site.lat} siteId={site.id} />
        </>
      )}

      <details className="border-t border-rule px-4 py-3">
        <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-muted uppercase">Materials and rough cost</summary>
        <div className="mt-2"><TakeoffTable plans={[draft]} /></div>
      </details>
    </div>
  );
} // prettier-ignore

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** The sunny side's glass in sun at noon each month, weighted by each window's area. */
function monthly(windows: { monthlySunlit: number[]; areaM2: number }[]) {
  const total = windows.reduce((s, w) => s + w.areaM2, 0) || 1;
  return Array.from(
    { length: 12 },
    (_, m) => windows.reduce((s, w) => s + w.monthlySunlit[m] * w.areaM2, 0) / total,
  );
}

/** Passive solar: what the eave does for the sunny side's windows at the solstices' noons. */
function SunSide({
  plan,
  rotY,
  lat,
  onOverhang,
}: {
  plan: BuildingPlan;
  rotY: number;
  lat: number;
  onOverhang: (m: number) => void;
}) {
  const r = useMemo(() => overhangs(plan, rotY, lat), [plan, rotY, lat]);
  if (!r) return null;
  const pct = (f: number) => `${Math.round(f * 100)} %`;
  const eaved = r.windows.filter((w) => w.underEave);
  // One overhang for the eave: the deepest any window needs for summer shade, if no window
  // loses winter sun to it.
  const need = eaved.length ? Math.max(...eaved.map((w) => w.needM)) : null;
  const limit = eaved.length ? Math.min(...eaved.map((w) => w.maxM)) : null;
  const best = need != null && limit != null ? Math.min(need, limit) : null;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-muted uppercase">
        Sun on the {lat >= 0 ? "south" : "north"} side
      </summary>
      {!r.windows.length ? (
        <p className="mt-2 text-xs text-muted">
          No windows face within 45° of the {lat >= 0 ? "south" : "north"}: turn the building or add
          some to take in winter sun.
        </p>
      ) : (
        <div className="mt-2 space-y-1.5 text-xs">
          <table className="w-full text-[11px]">
            <thead className="text-muted">
              <tr>
                <th className="text-left font-normal">Window</th>
                <th className="text-right font-normal">Summer shade</th>
                <th className="text-right font-normal">Winter sun</th>
                <th className="text-right font-normal">Shade needs</th>
              </tr>
            </thead>
            <tbody>
              {r.windows.map((w) => (
                <tr key={w.id} className="border-t border-rule">
                  <td>
                    {w.room}
                    {storeys(plan) > 1 ? ` (${w.storey.toLowerCase()})` : ""},{" "}
                    {COMPASS[Math.round(w.facingDeg / 45) % 8]}
                  </td>
                  <td className="text-right tabular-nums">{pct(w.summerShaded)}</td>
                  <td className="text-right tabular-nums">{pct(w.winterSunlit)}</td>
                  <td
                    className="text-right tabular-nums"
                    title={
                      w.underEave
                        ? "Under the eave"
                        : "Not under the eave: an awning at the top of the wall"
                    }
                  >
                    {w.needM.toFixed(2)} m{w.underEave ? "" : "*"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-[11px]">
            <div className="text-muted">Glass in sun at noon, by month (21st):</div>
            <div className="mt-0.5 grid grid-cols-12 gap-0.5 text-center tabular-nums">
              {monthly(r.windows).map((f, m) => (
                <div key={m} title={`${pct(f)} in sun`}>
                  <div className="flex h-6 flex-col justify-end rounded-sm bg-rule">
                    <div
                      className="rounded-sm bg-[#f2c14e]"
                      style={{ height: `${Math.round(f * 100)}%` }}
                    />
                  </div>
                  <div className="text-muted">{"JFMAMJJASOND"[m]}</div>
                </div>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-muted">
            At noon on the solstices: the sun stands {r.summerAltDeg.toFixed(0)}° high in midsummer,{" "}
            {r.winterAltDeg.toFixed(0)}° in midwinter. The eave is {plan.roof.overhang.toFixed(2)}{" "}
            m.
            {r.windows.some((w) => !w.underEave) &&
              " * Not under the eave (a gable end or a lower floor): an awning or a deeper wall would do it."}
          </p>
          {best != null &&
            need != null &&
            limit != null &&
            Math.abs(best - plan.roof.overhang) > 0.05 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">
                  {need <= limit
                    ? `An eave of ${best.toFixed(2)} m shades these in summer and keeps the winter sun.`
                    : `Full summer shade (${need.toFixed(2)} m) would cut winter sun past ${limit.toFixed(2)} m: ${best.toFixed(2)} m keeps all the winter sun.`}
                </span>
                <button
                  type="button"
                  onClick={() => onOverhang(Math.round(Math.min(best, 1.5) * 20) / 20)}
                  className="shrink-0 rounded border border-rule bg-card px-2 py-0.5"
                >
                  Use {Math.min(best, 1.5).toFixed(2)} m
                </button>
              </div>
            )}
          <p className="text-[11px] text-muted">
            Geometry only, at solar noon. Trees, hills and the months either side change it: the Sun
            hours map shows the ground&apos;s whole day.
          </p>
        </div>
      )}
    </details>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="font-mono text-[11px] tracking-widest text-muted uppercase">{title}</div>
      {children}
    </div>
  );
}

function Field({ label: l, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-32 shrink-0 text-xs text-muted">{l}</span>
      {children}
    </label>
  );
}

/** A labelled row of buttons (a label element would hand its clicks to the first one). */
function Row({ label: l, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-32 shrink-0 text-xs text-muted">{l}</span>
      {children}
    </div>
  );
}

function MatSelect({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="input">
      {options.map((o) => (
        <option key={o} value={o}>
          {label(o)}
        </option>
      ))}
    </select>
  );
} // prettier-ignore

/** "Two-bedroom house" -> "two-bedroom-house", for file names. */
function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "plan"
  );
}

/** A quarter turn clockwise seen from above (south-facing → west-facing … ), kept in (−π, π]. */
function turnQuarter(rot: number): number {
  const q = (((Math.round(rot / (Math.PI / 2)) - 1) % 4) + 4) % 4;
  return [0, Math.PI / 2, Math.PI, -Math.PI / 2][q];
}

/**
 * Furniture: automatic from the rooms, or placed by hand (the automatic layout to start from,
 * then pieces moved, turned, added and taken out). Placed fixtures count in the checks: a
 * toilet's clearances, counter receptacles.
 */
function FurnitureBar({ view, selectedRoom, onApply, onSelect }: { view: BuildingPlan; selectedRoom: Room | null; onApply: (p: BuildingPlan) => void; onSelect: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState("kitchen_run");
  const room = selectedRoom ?? view.rooms[0];
  const kinds = Object.entries(FIXTURES).sort(([, a], [, b]) => Number(b.rooms.includes(room?.type)) - Number(a.rooms.includes(room?.type)));
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-rule px-4 py-2 text-xs">
      <span className="font-medium">Furniture</span>
      {!view.furniture ? (
        <>
          <span className="text-muted">automatic, from the rooms.</span>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { onApply({ ...view, furniture: await autoFurniture(view) }); } finally { setBusy(false); } }} className="rounded bg-card px-2 py-1 ring-1 ring-rule hover:bg-paper disabled:opacity-50">
            {busy ? "Laying it out…" : "Place it by hand"}
          </button>
        </>
      ) : (
        <>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Piece to add" className="input">
            {kinds.map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
          </select>
          <button type="button" disabled={!room} onClick={() => { const f = newFurnishing(kind, room!, view); onApply({ ...view, furniture: [...(view.furniture ?? []), f] }); onSelect(f.id); }} className="rounded bg-card px-2 py-1 ring-1 ring-rule hover:bg-paper">
            Add to {room?.name ?? "a room"}
          </button>
          <button type="button" onClick={() => onApply({ ...view, furniture: undefined })} className="ml-auto text-muted underline">Back to automatic</button>
        </>
      )}
    </div>
  );
} // prettier-ignore

/** Dormers on a gable roof's slopes: add, set each one's kind, side, place and size. */
function DormerFields({ plan, onChange }: { plan: BuildingPlan; onChange: (d: Dormer[] | null) => void }) {
  const list = plan.roof.dormers ?? [];
  const alongX = plan.roof.ridge === "x";
  const len = alongX ? plan.width : plan.depth;
  const sides: Side[] = alongX ? ["s", "n"] : ["e", "w"];
  const set = (id: string, patch: Partial<Dormer>) => onChange(list.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const add = () => {
    const side = sides[0];
    const width = Math.min(2.4, len - 2 * DORMER.edge);
    const taken = list.filter((d) => d.side === side);
    const offset = taken.length ? Math.min(len - DORMER.edge - width / 2, Math.max(...taken.map((d) => d.offset + d.width / 2)) + 0.4 + width / 2) : len / 2;
    onChange([...list, { id: Math.random().toString(36).slice(2, 8), kind: "shed", side, offset: Math.round(offset * 10) / 10, width, front: 1.5 }]);
  };
  const num = (v: string, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, Number(v) || d));
  return (
    <div className="space-y-1 text-xs">
      {list.map((d, i) => (
        <div key={d.id} className="flex flex-wrap items-center gap-1">
          <span className="w-16 text-muted">Dormer {i + 1}</span>
          <select value={d.kind} onChange={(e) => set(d.id, { kind: e.target.value as Dormer["kind"] })} className="input" aria-label={`Dormer ${i + 1} kind`}>
            <option value="shed">shed</option><option value="gable">gable</option>
          </select>
          <select value={d.side} onChange={(e) => set(d.id, { side: e.target.value as Side })} className="input" aria-label={`Dormer ${i + 1} side`}>
            {sides.map((s) => <option key={s} value={s}>{({ n: "north", s: "south", e: "east", w: "west" } as Record<Side, string>)[s]} slope</option>)}
          </select>
          <label className="flex items-center gap-0.5">at <input type="number" step={0.1} value={d.offset} onChange={(e) => set(d.id, { offset: num(e.target.value, 0, len, len / 2) })} className="input w-16" aria-label={`Dormer ${i + 1} centre along the wall`} /> m</label>
          <label className="flex items-center gap-0.5">{" "}<input type="number" step={0.1} value={d.width} onChange={(e) => set(d.id, { width: num(e.target.value, DORMER.minWidth, len, 2.4) })} className="input w-14" aria-label={`Dormer ${i + 1} width`} /> wide</label>
          <label className="flex items-center gap-0.5">front <input type="number" step={0.1} value={d.front} onChange={(e) => set(d.id, { front: num(e.target.value, DORMER.minFront, DORMER.maxFront, 1.5) })} className="input w-14" aria-label={`Dormer ${i + 1} front height`} /> m</label>
          <button type="button" onClick={() => onChange(list.length > 1 ? list.filter((x) => x.id !== d.id) : null)} className="text-red-700 hover:underline">remove</button>
        </div>
      ))}
      <button type="button" onClick={add} className="rounded bg-card px-2 py-0.5 ring-1 ring-rule hover:bg-paper">Add a dormer</button>
      <span className="ml-2 text-muted">Its front sits on the wall below; a front of 7 ft or more adds standing room to the loft.</span>
    </div>
  );
} // prettier-ignore
