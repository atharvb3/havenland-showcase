import { create } from "zustand";
import { api } from "../api/client";
import type { Block, BlockType, LayoutOwner, SceneSettings } from "../api/types";
import type { LandEdit } from "../terrain/edits";
import type { ScanRemoval } from "../scene/scanRemovals";
import { BLOCK_CATALOG } from "../scene/blocks";
import { isBuildingKind, TEMPLATES } from "../building/templates";

export const DEFAULT_SCENE: SceneSettings = { flip: true, ground_y: null, units_per_m: 1 };

/** What the viewer learned about the loaded splat (not saved). */
export interface SceneInfo {
  groundEstimate: number;
  yMin: number;
  yMax: number;
  /** Typical horizontal extent of the scan, in splat units. */
  spread: number;
  /** Real land: blocks stand on the terrain, 1 unit = 1 m, no ground/scale sliders. */
  terrain?: boolean;
}

export type GizmoMode = "rotate" | "scale";

/** The land tools: what a click on the real land puts down. */
/** ("move" moves the selected edit to the next click.) */
export type EditTool =
  | "level"
  | "pond"
  | "hole"
  | "raise"
  | "clear"
  | "plant"
  | "drive"
  | "path"
  | "surface"
  | "fence"
  | "lot_line"
  | "note"
  | "swale"
  | "pool"
  | "easement"
  | "thin"
  | "deck"
  | "move";

/** Tools drawn as a line, a click per point. */
export const PATH_TOOLS: ReadonlySet<EditTool> = new Set([
  "drive",
  "path",
  "fence",
  "lot_line",
  "swale",
  "easement",
]);

/** One undo step: the blocks and land edits as they were. */
interface Snapshot {
  blocks: Block[];
  landEdits: LandEdit[];
  scanRemovals: ScanRemoval[];
}
const HISTORY = 50;

interface LayoutStore {
  /** The site or sandbox build whose layout is open. */
  owner: LayoutOwner | null;
  /** Set only for a saved site: solar estimates need a real location. */
  siteId: string | null;
  blocks: Block[];
  scene: SceneSettings;
  info: SceneInfo | null;
  selectedId: string | null;
  /** The building open in the designer (Phase 7). */
  designingId: string | null;
  /** The building being walked through at eye height. */
  walkingId: string | null;
  placing: BlockType | null;
  /** Reshaping of the real land, applied in order (land layouts only). */
  landEdits: LandEdit[];
  selectedEditId: string | null;
  /** A land tool waiting for a click on the land. */
  placingEdit: EditTool | null;
  /** The path being drawn: each click on the land adds a point to it. */
  drawingEditId: string | null;
  /** Boxes taken out of the splat scan (scan layouts only). */
  scanRemovals: ScanRemoval[];
  selectedRemovalId: string | null;
  /** Waiting for a click on the scan's ground to put a removal box there. */
  placingCut: boolean;
  /** Undo and redo, over blocks and land edits together. */
  past: Snapshot[];
  future: Snapshot[];
  gizmo: GizmoMode;
  dirty: boolean;
  status: "idle" | "loading" | "saving" | "error";
  error: string | null;
  updatedAt: string | null;

  load: (owner: LayoutOwner | null) => Promise<void>;
  add: (type: BlockType, x: number, z: number) => void;
  update: (id: string, patch: Partial<Omit<Block, "id" | "type">>) => void;
  remove: (id: string) => void;
  select: (id: string | null) => void;
  design: (id: string | null) => void;
  walk: (id: string | null) => void;
  startPlacing: (type: BlockType | null) => void;
  addEdit: (edit: LandEdit) => void;
  updateEdit: (id: string, patch: Partial<LandEdit>) => void;
  removeEdit: (id: string) => void;
  selectEdit: (id: string | null) => void;
  startPlacingEdit: (tool: EditTool | null) => void;
  /** Go on drawing a path edit with `tool` (after its first point, or to add more). */
  drawPath: (id: string, tool: EditTool) => void;
  addRemoval: (box: ScanRemoval) => void;
  updateRemoval: (id: string, patch: Partial<ScanRemoval>) => void;
  deleteRemoval: (id: string) => void;
  selectRemoval: (id: string | null) => void;
  startPlacingCut: (on: boolean) => void;
  /** Replace blocks, land edits and scan removals at once (an AI edit, a version): one undo step. */
  applyChange: (next: Partial<Snapshot>) => void;
  undo: () => void;
  redo: () => void;
  setGizmo: (mode: GizmoMode) => void;
  setScene: (patch: Partial<SceneSettings>) => void;
  setInfo: (info: SceneInfo | null) => void;
  save: () => Promise<void>;
}

/** Blocks always sit on the ground plane: the manual height if set, else the splat estimate. */
export const groundY = (s: Pick<LayoutStore, "scene" | "info">) =>
  s.scene.ground_y ?? s.info?.groundEstimate ?? 0;

const newId = () => Math.random().toString(36).slice(2, 10);

const sameOwner = (a: LayoutOwner | null, b: LayoutOwner | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Repeated edits of one thing in quick succession (a slider, a drag) make one undo step. */
let lastPush: { key: string; at: number } | null = null;
const COALESCE_MS = 800;

export const useLayoutStore = create<LayoutStore>((set, get) => ({
  owner: null,
  siteId: null,
  blocks: [],
  scene: DEFAULT_SCENE,
  info: null,
  selectedId: null,
  designingId: null,
  walkingId: null,
  placing: null,
  landEdits: [],
  selectedEditId: null,
  placingEdit: null,
  drawingEditId: null,
  scanRemovals: [],
  selectedRemovalId: null,
  placingCut: false,
  past: [],
  future: [],
  gizmo: "rotate",
  dirty: false,
  status: "idle",
  error: null,
  updatedAt: null,

  load: async (owner) => {
    const reset = {
      selectedId: null,
      designingId: null,
      walkingId: null,
      placing: null,
      selectedEditId: null,
      placingEdit: null,
      drawingEditId: null,
      selectedRemovalId: null,
      placingCut: false,
      past: [],
      future: [],
      dirty: false,
      error: null,
    };
    const siteId = owner?.kind === "site" ? owner.id : null;
    if (!owner) {
      set({
        owner: null,
        siteId: null,
        blocks: [],
        landEdits: [],
        scanRemovals: [],
        scene: DEFAULT_SCENE,
        updatedAt: null,
        status: "idle",
        ...reset,
      });
      return;
    }
    set({
      owner,
      siteId,
      blocks: [],
      landEdits: [],
      scanRemovals: [],
      status: "loading",
      ...reset,
    });
    try {
      const layout = await api.getLayout(owner);
      if (!sameOwner(get().owner, owner)) return;
      set({
        blocks: layout.blocks,
        landEdits: layout.land_edits ?? [],
        scanRemovals: layout.scan_removals ?? [],
        scene: { ...DEFAULT_SCENE, ...layout.scene },
        updatedAt: layout.updated_at || null,
        status: "idle",
      });
    } catch (err) {
      set({ status: "error", error: String(err) });
    }
  },

  add: (type, x, z) => {
    remember(get, set, "add");
    const block: Block = {
      id: newId(),
      type,
      position: [x, groundY(get()), z],
      rotation_y: 0,
      scale: 1,
      kw: BLOCK_CATALOG[type].defaultKw ?? null,
      // Buildings start from their type's template plan; edit it in the designer.
      plan: isBuildingKind(type) ? TEMPLATES[type]() : null,
    };
    set((s) => ({
      blocks: [...s.blocks, block],
      selectedId: block.id,
      placing: null,
      dirty: true,
    }));
  },

  update: (id, patch) => {
    remember(get, set, `block:${id}`);
    set((s) => ({
      blocks: s.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      dirty: true,
    }));
  },

  remove: (id) => {
    remember(get, set, "remove");
    set((s) => ({
      blocks: s.blocks.filter((b) => b.id !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
      dirty: true,
    }));
  },

  addEdit: (edit) => {
    remember(get, set, "add-edit");
    set((s) => ({
      landEdits: [...s.landEdits, edit],
      selectedEditId: edit.id,
      selectedId: null,
      placingEdit: null,
      drawingEditId: null,
      dirty: true,
    }));
  },
  updateEdit: (id, patch) => {
    remember(get, set, `edit:${id}`);
    set((s) => ({
      landEdits: s.landEdits.map((e) => (e.id === id ? ({ ...e, ...patch } as LandEdit) : e)),
      dirty: true,
    }));
  },
  removeEdit: (id) => {
    remember(get, set, "remove-edit");
    set((s) => ({
      landEdits: s.landEdits.filter((e) => e.id !== id),
      selectedEditId: s.selectedEditId === id ? null : s.selectedEditId,
      dirty: true,
    }));
  },
  addRemoval: (box) => {
    remember(get, set, "add-removal");
    set((s) => ({
      scanRemovals: [...s.scanRemovals, box],
      selectedRemovalId: box.id,
      selectedId: null,
      placingCut: false,
      dirty: true,
    }));
  },
  updateRemoval: (id, patch) => {
    remember(get, set, `removal:${id}`);
    set((s) => ({
      scanRemovals: s.scanRemovals.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      dirty: true,
    }));
  },
  deleteRemoval: (id) => {
    remember(get, set, "delete-removal");
    set((s) => ({
      scanRemovals: s.scanRemovals.filter((b) => b.id !== id),
      selectedRemovalId: s.selectedRemovalId === id ? null : s.selectedRemovalId,
      dirty: true,
    }));
  },
  selectRemoval: (id) => set({ selectedRemovalId: id, selectedId: id ? null : get().selectedId }),
  startPlacingCut: (on) => set({ placingCut: on, placing: null, selectedId: null }),
  selectEdit: (id) => set({ selectedEditId: id, selectedId: id ? null : get().selectedId }),
  startPlacingEdit: (tool) =>
    set((s) => {
      // Stopping a path keeps it selected, or drops it if it never got a second point.
      const drawn = s.drawingEditId ? s.landEdits.find((e) => e.id === s.drawingEditId) : null;
      const stub = drawn && (drawn.shape.points?.length ?? 0) < 2;
      return {
        placingEdit: tool,
        drawingEditId: null,
        placing: null,
        selectedId: null,
        selectedEditId:
          tool === "move" ? s.selectedEditId : drawn && !stub && !tool ? drawn.id : null,
        ...(stub ? { landEdits: s.landEdits.filter((e) => e.id !== drawn.id) } : {}),
      };
    }),
  drawPath: (id, tool) =>
    set({ drawingEditId: id, placingEdit: tool, selectedEditId: id, selectedId: null }),
  applyChange: (next) => {
    remember(get, set, "change", true);
    set((s) => ({
      blocks: next.blocks ?? s.blocks,
      landEdits: next.landEdits ?? s.landEdits,
      scanRemovals: next.scanRemovals ?? s.scanRemovals,
      dirty: true,
    }));
  },
  undo: () => {
    const { past, blocks, landEdits, scanRemovals } = get();
    const prev = past.at(-1);
    if (!prev) return;
    lastPush = null;
    set((s) => ({
      ...prev,
      past: past.slice(0, -1),
      future: [{ blocks, landEdits, scanRemovals }, ...s.future].slice(0, HISTORY),
      selectedId: prev.blocks.some((b) => b.id === s.selectedId) ? s.selectedId : null,
      selectedEditId: prev.landEdits.some((e) => e.id === s.selectedEditId)
        ? s.selectedEditId
        : null,
      dirty: true,
    }));
  },
  redo: () => {
    const { future, blocks, landEdits, scanRemovals } = get();
    const next = future[0];
    if (!next) return;
    lastPush = null;
    set((s) => ({
      ...next,
      future: future.slice(1),
      past: [...s.past, { blocks, landEdits, scanRemovals }].slice(-HISTORY),
      dirty: true,
    }));
  },

  select: (id) => set({ selectedId: id, selectedEditId: id ? null : get().selectedEditId }),
  design: (id) => set({ designingId: id, selectedId: id ?? get().selectedId, placing: null }),
  walk: (id) => set({ walkingId: id, designingId: null, placing: null }),
  startPlacing: (type) => set({ placing: type, placingEdit: null, selectedId: null }),
  setGizmo: (gizmo) => set({ gizmo }),
  setScene: (patch) => set((s) => ({ scene: { ...s.scene, ...patch }, dirty: !!s.owner })),
  setInfo: (info) => set({ info }),

  save: async () => {
    const { owner, blocks, scene, landEdits, scanRemovals } = get();
    if (!owner) return;
    set({ status: "saving", error: null });
    try {
      const y = groundY(get());
      const saved = await api.saveLayout(owner, {
        blocks: blocks.map((b) => ({ ...b, position: [b.position[0], y, b.position[2]] })),
        scene,
        // Only the real land can be reshaped: a scan or sandbox layout carries none.
        ...(owner.kind === "site" && owner.frame === "land" ? { land_edits: landEdits } : {}),
        ...(owner.kind === "site" && owner.frame !== "land" ? { scan_removals: scanRemovals } : {}),
      });
      if (!sameOwner(get().owner, owner)) return;
      set({ status: "idle", dirty: false, updatedAt: saved.updated_at, blocks: saved.blocks });
    } catch (err) {
      set({ status: "error", error: String(err) });
    }
  },
}));

/** Keep the state before a change, for undo (a burst on one thing counts once). */
function remember(
  get: () => LayoutStore,
  set: (patch: Partial<LayoutStore>) => void,
  key: string,
  always = false,
) {
  const now = Date.now();
  if (!always && lastPush?.key === key && now - lastPush.at < COALESCE_MS) {
    lastPush.at = now;
    return;
  }
  lastPush = { key, at: now };
  const { blocks, landEdits, scanRemovals, past } = get();
  set({ past: [...past, { blocks, landEdits, scanRemovals }].slice(-HISTORY), future: [] });
}

export const LEAVE_PROMPT = "You have unsaved layout changes. Leave without saving?";

/**
 * Before anything that closes the open layout (another site, another point, another view):
 * true when there's nothing unsaved, or the person agrees to drop it.
 */
export function confirmLeaveLayout(): boolean {
  return !useLayoutStore.getState().dirty || window.confirm(LEAVE_PROMPT);
}
