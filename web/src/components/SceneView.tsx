import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Viewer, type LoadProgress, type SplatSource } from "../scene/spark";
import type { ControlMode } from "../scene/controls";
import { BLOCK_CATALOG, BlockLayer, estimateGround } from "../scene/blocks";
import { BeforeAfterSwipe } from "./BeforeAfterSwipe";
import { WalkMode } from "../scene/walk";
import { createGoogleLand, createUsgsLand, type LandLayer } from "../scene/land";
import { api } from "../api/client";
import type { ConstraintLayer, Constraints, Google3dSession } from "../api/types";
import { groundY, PATH_TOOLS, useLayoutStore } from "../store/layout";
import { BlockPalette, LayoutPanel } from "./LayoutPanel";
import { DesignerPanel } from "../building/DesignerPanel";
import SunStudy from "./SunStudy";
import { atSolarHour, studyDays, sunDirection } from "../scene/sun";
import { buildBoundary } from "../scene/boundary";
import { buildSunPath, type SunPathLayer } from "../scene/sunpath";
import { slopeBreakdown, slopeGrid, slopeImage, type SlopeBreakdown } from "../terrain/slope";
import { SlopeLegend } from "./SlopeLegend";
import { BuildableKey, type BuildableSettings } from "./BuildableKey";
import { buildable, buildableImage, type Buildable } from "../terrain/buildable";
import { coverage } from "../building/coverage";
import { useBuildableStore } from "../store/buildable";
import { TerrainKey } from "./TerrainKey";
import { AnalyzeMenu } from "./AnalyzeMenu";
import { DefensibleKey } from "./DefensibleKey";
import { SunHoursKey } from "./SunHoursKey";
import { ViewKey } from "./ViewKey";
import { SoilKey } from "./SoilKey";
import { WindKey } from "./WindKey";
import { buildWindRose } from "../scene/windLayer";
import { SepticKey } from "./SepticKey";
import { HouseKey } from "./HouseKey";
import { PondKey } from "./PondKey";
import { pondSites, type PondSite } from "../terrain/ponds";
import {
  boxFootprint,
  houseSiting,
  houseSitingImage,
  KINDS,
  type HouseSiting,
  type SiteKind,
} from "../building/houseSiting";
import { PREFABS, prefabHalf, prefabPlan, zoningSays, type Prefab } from "../building/prefab";
import { BARN, homesteadFootprint } from "../building/sizes";
import { septicParts } from "../building/septic";
import { TEMPLATES } from "../building/templates";
import {
  placeSeptic as placeSepticAt,
  septicSiting,
  sitingImage,
  type SepticPlacement,
  type Siting,
  type SoilPatch,
} from "../building/septicSiting";
import { soilImage, soilShapes } from "../scene/soilLayer";
import { useSoilStore } from "../store/soils";
import { viewImage, viewshed, withCrowns } from "../terrain/viewshed";
import { boxesOf, crownsOf, sunHoursImage, sunsOver } from "../scene/sunHoursLayer";
import { sunHoursAsync } from "../terrain/sunhours";
import { buildDefensible, ringLine } from "../scene/defensibleLayer";
import { standingTrees, treesByZone, type Footprint } from "../building/defensible";
import { fireCheck, thinningShape, type FireBuilding } from "../building/fireCheck";
import { outsideSize } from "../building/plan";
import { useSiteStore } from "../store/site";
import { useGroundStore } from "../store/ground";
import { buildContours, buildFlow } from "../scene/terrainOverlays";
import { blocksToGlb, exportNames, setLayoutExport } from "../scene/export";
import { fromLandFrame, toLandFrame, type LonLat } from "../parcel/geometry";
import { mergeCredits } from "../scene/credits";
import { plumbed } from "../building/setbacks";
import { LandPalette } from "./LandTools";
import { useViewStore } from "../store/view";
import { MeasurePanel } from "./MeasurePanel";
import { buildNotes, disposeNotes } from "../scene/notes";
import type { NoteEdit } from "../terrain/edits";
import { ScanPalette } from "./ScanTools";
import { buildScanRemovals, hideInBoxes } from "../scene/scanRemovals";
import { useStructureStore } from "../store/structures";
import { insideRing } from "../building/setbacks";
import {
  appendPathPoint,
  defaultShape,
  movePathPoint,
  pathLand,
  editedHeightAt,
  inside as insideShape,
  newEdit,
  outline,
} from "../terrain/edits";

type Status =
  | { kind: "empty" }
  | { kind: "loading"; progress: LoadProgress | null }
  | { kind: "ready" }
  | { kind: "error"; message: string; land?: boolean };

interface Props {
  source: SplatSource | null;
  /** Blocks can be laid out (and saved) on a saved site or a sandbox build. */
  editable: boolean;
  /** Sandbox's flat sample plot, shown when there's no splat. */
  flatGround?: boolean;
  /** Shown when there's nothing to edit on (no site / no build). */
  readOnlyHint?: string;
  /** Phase 6: show the real land around this point instead of a splat. */
  land?: { lat: number; lon: number; provider: "google" | "usgs" } | null;
  /** Where the sun is computed for (sandbox has no site; defaults to the pilot region). */
  sunAt?: { lat: number; lon: number };
  /** The site's parcel boundary ([lon, lat] points), drawn on the real land. */
  boundary?: LonLat[] | null;
  /** The saved site shown, if any: its soil map covers its parcel. */
  siteId?: string;
}

/** How far around the focus the sun-hours map reaches, metres. */
const SUN_HOURS_RADIUS = 120;

/** Sun-path dome radius, metres: about a house and its yard. */
const SUN_PATH_RADIUS = 30;

/**
 * One Google 3D session request shared by mounts that happen within a few seconds of each
 * other (React's development mode mounts every view twice), so each opening counts once.
 */
let googleSession: { at: number; promise: Promise<Google3dSession> } | null = null;
function sharedGoogleSession() {
  const now = performance.now();
  if (!googleSession || now - googleSession.at > 5000) {
    googleSession = { at: now, promise: api.google3dSession() };
  }
  return googleSession.promise;
}

type LandStatus =
  | { kind: "loading"; key: string }
  | {
      kind: "ready";
      key: string;
      /** What actually loaded (Google can fall back to the free land). */
      source: LandLayer["kind"];
      credits: string[];
      note: string | null;
    }
  | { kind: "error"; key: string; message: string };

// The flat plot is true size at y = 0, like real land: no ground or scale sliders.
const FLAT_INFO = { groundEstimate: 0, yMin: -3, yMax: 3, spread: 120, terrain: true };

export default function SceneView({
  source,
  editable,
  flatGround = false,
  readOnlyHint = "Save this point as a site on the Map tab to lay out Haven blocks.",
  land = null,
  sunAt = { lat: 34.6, lon: -112.3 },
  boundary = null,
  siteId,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const layerRef = useRef<BlockLayer | null>(null);
  const flip = useLayoutStore((s) => s.scene.flip);
  const setScene = useLayoutStore((s) => s.setScene);
  const testCubeRef = useRef<THREE.Object3D | null>(null);
  const flipRef = useRef(flip);
  // Load results are tagged with the source they belong to, so a stale result never shows.
  const [load, setLoad] = useState<{ source: SplatSource | null; status: Status }>({
    source: null,
    status: { kind: "empty" },
  });
  const flat = !source && flatGround && !land;
  const landKey = land ? `${land.provider}|${land.lat}|${land.lon}` : "";
  const [landStatus, setLandStatus] = useState<LandStatus | null>(null);
  const realistic = !!land || flatGround;
  const [hour, setHour] = useState(10.5);
  const studyDayList = useMemo(() => studyDays(), []);
  const [studyDay, setStudyDay] = useState("today");
  const [sunPathOn, setSunPathOn] = useState(false);
  // The slope, sun-hours and view maps share the land's one overlay: one at a time.
  const [overlayMode, setOverlayMode] = useState<
    "slope" | "sun" | "view" | "soil" | "septic" | "buildable" | "house" | "pond" | null
  >(null);
  const buildableOn = overlayMode === "buildable";
  const houseOn = overlayMode === "house";
  const pondOn = overlayMode === "pond";
  const slopeOn = overlayMode === "slope";
  const sunHoursOn = overlayMode === "sun";
  const viewOn = overlayMode === "view";
  const soilOn = overlayMode === "soil";
  const septicOn = overlayMode === "septic";
  const soilResult = useSoilStore((s) => s.result);
  const soilTheme = useSoilStore((s) => s.theme);
  const toggleOverlay = (
    mode: "slope" | "sun" | "view" | "soil" | "septic" | "buildable" | "house" | "pond",
  ) => setOverlayMode((m) => (m === mode ? null : mode));
  const [viewKey, setViewKey] = useState<
    | { status: "computing" }
    | {
        status: "done";
        share: number;
        areaHa: number;
        from: string;
        trees: boolean;
        source: string;
      }
    | null
  >(null);
  const [sunHoursKey, setSunHoursKey] = useState<
    { status: "computing" } | { status: "done"; max: number; area: string; source: string } | null
  >(null);
  const [contoursOn, setContoursOn] = useState(false);
  const [flowOn, setFlowOn] = useState(false);
  const [defensibleOn, setDefensibleOn] = useState(false);
  const [windOn, setWindOn] = useState(false);
  const windField = useSiteStore((s) => s.fields.wind);
  const wind = windField?.status === "done" ? windField.data : null;
  const [defensible, setDefensible] = useState<{
    counts: number[] | null;
    buildings: number;
    treeSource: string | null;
    fire: FireBuilding[] | null;
    /** The footprints the fire check is for, in order (for the thinning fix). */
    fireFootprints: Footprint[];
  } | null>(null);
  const burnProbability = useSiteStore((s) =>
    s.fields.hazards?.status === "done"
      ? (s.fields.hazards.data.value?.burn_probability ?? null)
      : null,
  );
  const [terrainKey, setTerrainKey] = useState<{
    contours: { interval: number } | null;
    flow: { maxAreaM2: number } | null;
    source: string;
  } | null>(null);
  const [slope, setSlope] = useState<{ breakdown: SlopeBreakdown; source: string } | null>(null);
  const day = (studyDayList.find((d) => d.id === studyDay) ?? studyDayList[0]).day;
  const sun = land ?? sunAt;
  const status: Status = land
    ? landStatus?.key !== landKey || landStatus.kind === "loading"
      ? { kind: "loading", progress: null }
      : landStatus.kind === "error"
        ? { kind: "error", message: landStatus.message, land: true }
        : { kind: "ready" }
    : flat
      ? { kind: "ready" }
      : !source
        ? { kind: "empty" }
        : load.source === source
          ? load.status
          : { kind: "loading", progress: null };
  const realisticRef = useRef(realistic);
  const onPhotoLandRef = useRef(!!land); // (fixed per mount, like realisticRef)
  const [mode, setMode] = useState<ControlMode>("orbit");
  const [stats, setStats] = useState({ fps: 0, splats: 0 });
  const [showCube, setShowCube] = useState(false);
  const [inside, setInside] = useState(false);
  const designingId = useLayoutStore((s) => s.designingId);
  const walkingId = useLayoutStore((s) => s.walkingId);

  // Designing a building: look at it from above with the roof off; put things back after.
  useEffect(() => {
    const viewer = viewerRef.current;
    const layer = layerRef.current;
    if (!viewer || !layer || !designingId) return;
    const block = useLayoutStore.getState().blocks.find((b) => b.id === designingId);
    if (!block) return;
    layer.setCutaway(true);
    const [x, , z] = block.position;
    const y = viewer.land?.heightAt(x, z) ?? 0;
    const span = Math.max(block.plan?.width ?? 8, block.plan?.depth ?? 8);
    viewer.rig.lookAt(
      new THREE.Vector3(x + span * 0.35, y + span * 1.5, z + span * 1.1),
      new THREE.Vector3(x + span * 0.35, y, z),
    );
    return () => layer.setCutaway(inside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designingId]);

  // The sun-path diagram, around the selected building (or the site point).
  const selectedId = useLayoutStore((s) => s.selectedId);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !sunPathOn || status.kind !== "ready") return;
    const layer = buildSunPath(sun.lat, sun.lon, SUN_PATH_RADIUS, new Date().getUTCFullYear());
    const block = useLayoutStore.getState().blocks.find((b) => b.id === selectedId);
    const [x, , z] = block?.position ?? [0, 0, 0];
    layer.setCenter(
      new THREE.Vector3(x, viewer.land?.heightAt(x, z) ?? groundY(useLayoutStore.getState()), z),
    );
    viewer.scene.add(layer.group);
    sunPathRef.current = layer;
    return () => {
      sunPathRef.current = null;
      viewer.scene.remove(layer.group);
      layer.dispose();
    };
  }, [sunPathOn, sun.lat, sun.lon, selectedId, status.kind]);
  const sunPathRef = useRef<SunPathLayer | null>(null);
  // Follow the selected building as it's dragged.
  const selectedAt = useLayoutStore((s) =>
    s.blocks.find((b) => b.id === s.selectedId)?.position.join(","),
  );
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !sunPathRef.current || !selectedAt) return;
    const [x, , z] = selectedAt.split(",").map(Number);
    sunPathRef.current.setCenter(
      new THREE.Vector3(x, viewer.land?.heightAt(x, z) ?? groundY(useLayoutStore.getState()), z),
    );
  }, [selectedAt]);
  useEffect(() => {
    sunPathRef.current?.setSun(sunDirection(sun.lat, sun.lon, atSolarHour(day, sun.lon, hour)));
  }, [sunPathOn, sun.lat, sun.lon, hour, day, selectedId, status.kind]);

  const landLat = land?.lat;
  const landLon = land?.lon;

  // The layout's land edits reshape the land; blocks re-seat on the new ground. Then share
  // the land's heights with panels that measure it (earthworks, the edits' cut and fill).
  const landEdits = useLayoutStore((s) => s.landEdits);
  const before = useViewStore((s) => s.before);
  const phaseLimit = useViewStore((s) => s.phaseLimit);
  const hasLayout = useLayoutStore((s) => s.blocks.length > 0 || s.landEdits.length > 0);
  // Before and after from the same camera: the design drawn, then the land without it.
  const [swipe, setSwipe] = useState<{ before: string; after: string } | null>(null);
  const takeSwipe = async () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const view = useViewStore.getState();
    view.setBefore(false);
    await frames(3);
    const after = viewer.snapshot();
    view.setBefore(true);
    await frames(3);
    const before = viewer.snapshot();
    view.setBefore(false);
    setSwipe({ before, after });
  };
  // The before view and the measure tool belong to the land on screen.
  useEffect(() => {
    useViewStore.getState().setBefore(false);
    useViewStore.getState().setMeasuring(false);
    useViewStore.getState().setPhaseLimit(null);
  }, [landStatus]);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    if (!ground || landStatus?.kind !== "ready") return;
    // The before view: the land as the elevation data has it, without the layout; or the
    // layout up to a phase.
    ground.setEdits?.(
      before ? [] : phaseLimit ? landEdits.filter((e) => (e.phase ?? 1) <= phaseLimit) : landEdits,
    );
    layerRef.current?.setSurface(ground);
    layerRef.current?.setVisible(!before);
    const base = ground.baseHeightAt;
    const edited = base ? editedHeightAt((x, z) => base(x, z), landEdits) : null;
    useGroundStore
      .getState()
      .set(
        edited ?? ((x, z) => ground.heightAt(x, z)),
        ground.grid?.().source ?? landStatus.credits[0] ?? null,
        base ? (x, z) => base(x, z) : null,
        ground.grid ? { n: ground.grid().n, radius: ground.grid().radius } : null,
      );
    return () => useGroundStore.getState().set(null, null);
  }, [landStatus, landEdits, before, phaseLimit]);

  // The edits' outlines on the ground: the selected one in yellow.
  const selectedEditId = useLayoutStore((s) => s.selectedEditId);
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    if (!viewer || !ground || landStatus?.kind !== "ready" || !landEdits.length || before) return;
    const group = new THREE.Group();
    const shown = phaseLimit ? landEdits.filter((e) => (e.phase ?? 1) <= phaseLimit) : landEdits;
    const notes = buildNotes(
      shown.filter((e): e is NoteEdit => e.type === "note"),
      (x, z) => ground.heightAt(x, z),
      selectedEditId,
    );
    viewer.scene.add(notes);
    for (const e of shown) {
      const sel = e.id === selectedEditId;
      group.add(
        ringLine(
          outline(e.shape, 64),
          (x, z) => ground.heightAt(x, z),
          sel ? "#f2c14e" : "#e8efe9",
        ),
      );
    }
    viewer.scene.add(group);
    return () => {
      viewer.scene.remove(group, notes);
      disposeNotes(notes);
      group.traverse((o) => {
        const l = o as unknown as {
          geometry?: { dispose(): void };
          material?: { dispose(): void };
        };
        l.geometry?.dispose();
        l.material?.dispose();
      });
    };
  }, [landEdits, selectedEditId, landStatus, before, phaseLimit]);

  // A selected line (drive, fence, path, lot line): a handle on each point, dragged along the
  // ground. The line previews while dragging and the edit changes once, on release.
  const drawingEditId = useLayoutStore((s) => s.drawingEditId);
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    const edit = landEdits.find((e) => e.id === selectedEditId);
    if (
      !viewer ||
      !ground ||
      !edit ||
      edit.shape.kind !== "path" ||
      drawingEditId ||
      !editable ||
      before ||
      landStatus?.kind !== "ready"
    )
      return;
    const pts = pathLand(edit.shape);
    const lift = (x: number, z: number) => (ground.heightAt(x, z) ?? 0) + 0.25;
    const group = new THREE.Group();
    const handleGeo = new THREE.SphereGeometry(0.7, 16, 12);
    const handleMat = new THREE.MeshBasicMaterial({ color: "#f2c14e", depthTest: false });
    const handles = pts.map(([x, z]) => {
      const m = new THREE.Mesh(handleGeo, handleMat);
      m.position.set(x, lift(x, z), z);
      m.renderOrder = 10;
      group.add(m);
      return m;
    });
    const lineGeo = new THREE.BufferGeometry().setFromPoints(handles.map((h) => h.position));
    const line = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: "#f2c14e", depthTest: false }),
    );
    line.renderOrder = 9;
    group.add(line);
    viewer.scene.add(group);
    const canvas = viewer.renderer.domElement;
    const raycaster = new THREE.Raycaster();
    let dragging = -1;
    const screen = (p: THREE.Vector3) => {
      const q = p.clone().project(viewer.camera);
      const r = canvas.getBoundingClientRect();
      return [r.left + ((q.x + 1) / 2) * r.width, r.top + ((1 - q.y) / 2) * r.height];
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      let best = 14;
      dragging = -1;
      handles.forEach((h, i) => {
        const [sx, sy] = screen(h.position);
        const d = Math.hypot(sx - e.clientX, sy - e.clientY);
        if (d < best) [best, dragging] = [d, i];
      });
      if (dragging < 0) return;
      e.stopImmediatePropagation();
      viewer.rig.setInputEnabled(false);
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (dragging < 0) return;
      const r = canvas.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        ),
        viewer.camera,
      );
      const hit = ground.raycast(raycaster);
      if (!hit) return;
      handles[dragging].position.set(hit.x, lift(hit.x, hit.z), hit.z);
      lineGeo.setFromPoints(handles.map((h) => h.position));
    };
    const onUp = (e: PointerEvent) => {
      if (dragging < 0) return;
      e.stopImmediatePropagation();
      const p = handles[dragging].position;
      const i = dragging;
      dragging = -1;
      viewer.rig.setInputEnabled(true);
      const s = useLayoutStore.getState();
      const now = s.landEdits.find((x) => x.id === edit.id);
      if (now) s.updateEdit(now.id, { shape: movePathPoint(now.shape, i, p.x, p.z) });
    };
    canvas.addEventListener("pointerdown", onDown, { capture: true });
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp, { capture: true });
    return () => {
      canvas.removeEventListener("pointerdown", onDown, { capture: true });
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp, { capture: true });
      viewer.rig.setInputEnabled(true);
      viewer.scene.remove(group);
      handleGeo.dispose();
      handleMat.dispose();
      lineGeo.dispose();
      (line.material as THREE.Material).dispose();
    };
  }, [landEdits, selectedEditId, drawingEditId, editable, landStatus, before]);

  // Boxes taken out of the splat scan: the splats inside hidden, plain floors where the ground
  // wasn't seen. Clicking the scan's ground with the tool puts a new box there.
  const scanRemovals = useLayoutStore((s) => s.scanRemovals);
  const selectedRemovalId = useLayoutStore((s) => s.selectedRemovalId);
  const placingCut = useLayoutStore((s) => s.placingCut);
  const scanReady = !land && !flat && !!source && status.kind === "ready";
  const sceneGround = useLayoutStore((s) => groundY(s));
  const spread = useLayoutStore((s) => s.info?.spread ?? 10);
  const removalRef = useRef<ReturnType<typeof buildScanRemovals> | null>(null);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !scanReady || !scanRemovals.length) return;
    const layer = buildScanRemovals(scanRemovals, sceneGround);
    layer.setSelected(useLayoutStore.getState().selectedRemovalId);
    viewer.scene.add(layer.group);
    removalRef.current = layer;
    return () => {
      viewer.scene.remove(layer.group);
      layer.dispose();
      removalRef.current = null;
    };
  }, [scanRemovals, scanReady, sceneGround]);
  useEffect(() => removalRef.current?.setSelected(selectedRemovalId), [selectedRemovalId]);
  // Hide the splats inside the boxes (and show again those put back), a moment after the last
  // change so typing a size doesn't redo it on every key.
  useEffect(() => {
    const mesh = viewerRef.current?.splat;
    if (!mesh || !scanReady) return;
    if (!scanRemovals.length && !mesh.userData.originalAlpha) return;
    const timer = setTimeout(() => hideInBoxes(mesh, scanRemovals), 150);
    return () => clearTimeout(timer);
  }, [scanRemovals, scanReady]);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !scanReady || !placingCut || !editable) return;
    const canvas = viewer.renderer.domElement;
    canvas.style.cursor = "crosshair";
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -sceneGround);
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 4) return;
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        viewer.camera,
      );
      const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
      if (!hit) return;
      const size = Math.max(spread * 0.06, 1e-3);
      useLayoutStore.getState().addRemoval({
        id: Math.random().toString(36).slice(2, 10),
        name: null,
        x: hit.x,
        y: sceneGround + size / 2,
        z: hit.z,
        w: size,
        h: size,
        d: size,
        rot: 0,
        floor: true,
      });
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    return () => {
      canvas.style.cursor = "";
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
    };
  }, [scanReady, placingCut, editable, sceneGround, spread]);

  // The buildings already mapped around the site (US), and their outlines on the land: those
  // not yet in the layout, the selected one in yellow.
  const structures = useStructureStore((s) => s.status);
  const showStructures = useStructureStore((s) => s.show);
  const selectedStructure = useStructureStore((s) => s.selectedId);
  useEffect(() => {
    if (landStatus?.kind !== "ready" || landLat === undefined || landLon === undefined) return;
    void useStructureStore.getState().load(landLat, landLon);
  }, [landStatus, landLat, landLon]);
  const adoptedKey = useLayoutStore((st) =>
    st.blocks.flatMap((b) => (b.existing ? [b.existing.structure_id] : [])).join("|"),
  );
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    if (!viewer || !ground || landStatus?.kind !== "ready" || structures.kind !== "done") return;
    if (!showStructures) return;
    const adopted = new Set(adoptedKey.split("|"));
    const group = new THREE.Group();
    for (const s of structures.list.slice(0, 600)) {
      if (adopted.has(s.id)) continue;
      group.add(
        ringLine(
          s.ring,
          (x, z) => ground.heightAt(x, z),
          s.id === selectedStructure ? "#f2c14e" : "#9fd3ff",
        ),
      );
    }
    viewer.scene.add(group);
    return () => {
      viewer.scene.remove(group);
      group.traverse((o) => {
        const l = o as unknown as {
          geometry?: { dispose(): void };
          material?: { dispose(): void };
        };
        l.geometry?.dispose();
        l.material?.dispose();
      });
    };
  }, [structures, showStructures, selectedStructure, adoptedKey, landStatus, landEdits]);

  // Clicks on the land: put down the chosen land tool, move the selected edit, or select one.
  const placingEdit = useLayoutStore((s) => s.placingEdit);
  const measuring = useViewStore((s) => s.measuring);
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    if (!viewer || !ground || landStatus?.kind !== "ready" || (!editable && !measuring)) return;
    const canvas = viewer.renderer.domElement;
    canvas.style.cursor = placingEdit || measuring ? "crosshair" : "";
    const raycaster = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 4) return;
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        viewer.camera,
      );
      const hit = ground.raycast(raycaster);
      if (!hit) return;
      // The measure tool takes every click while it's on.
      const view = useViewStore.getState();
      if (view.measuring) return view.addPoint(hit.x, hit.z);
      if (!editable) return;
      const s = useLayoutStore.getState();
      const at = useGroundStore.getState().heightAt;
      if (s.placingEdit === "move") {
        const edit = s.landEdits.find((x) => x.id === s.selectedEditId);
        if (edit) s.updateEdit(edit.id, { shape: { ...edit.shape, x: hit.x, z: hit.z } });
        s.startPlacingEdit(null);
        s.selectEdit(edit?.id ?? null);
      } else if (s.placingEdit && PATH_TOOLS.has(s.placingEdit)) {
        // A line, a click per point: the first starts it, the rest go on its end.
        const drawing = s.landEdits.find((x) => x.id === s.drawingEditId);
        if (drawing) {
          s.updateEdit(drawing.id, { shape: appendPathPoint(drawing.shape, hit.x, hit.z) });
          return;
        }
        const tool = s.placingEdit;
        const edit = at ? newEdit(tool, defaultShape(tool, hit.x, hit.z), at) : null;
        if (!edit) return s.startPlacingEdit(null);
        s.addEdit(edit);
        s.drawPath(edit.id, tool);
      } else if (s.placingEdit) {
        const edit = at
          ? newEdit(s.placingEdit, defaultShape(s.placingEdit, hit.x, hit.z), at)
          : null;
        if (edit) s.addEdit(edit);
        else s.startPlacingEdit(null);
      } else {
        // After the block layer has had the click: a click on a block selects the block.
        setTimeout(() => {
          const now = useLayoutStore.getState();
          if (now.selectedId) return;
          const under = [...now.landEdits]
            .reverse()
            .find((x) => insideShape(x.shape, hit.x, hit.z));
          now.selectEdit(under?.id ?? null);
          // Or a mapped building that isn't in the layout yet.
          const st = useStructureStore.getState();
          const adopted = new Set(
            now.blocks.flatMap((b) => (b.existing ? [b.existing.structure_id] : [])),
          );
          const mapped =
            !under && st.show && st.status.kind === "done"
              ? st.status.list.find((s) => !adopted.has(s.id) && insideRing(s.ring, hit.x, hit.z))
              : undefined;
          st.select(mapped?.id ?? null);
        }, 0);
      }
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    return () => {
      canvas.style.cursor = "";
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
    };
  }, [landStatus, editable, placingEdit, measuring]);

  // The measure tool's line over the ground, with a marker on each point.
  const measurePts = useViewStore((s) => s.points);
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    if (!viewer || !ground || !measuring || !measurePts.length || landStatus?.kind !== "ready")
      return;
    const lift = (x: number, z: number) => (ground.heightAt(x, z) ?? 0) + 0.3;
    const group = new THREE.Group();
    const dotGeo = new THREE.SphereGeometry(0.5, 12, 8);
    const mat = new THREE.MeshBasicMaterial({ color: "#ff8a5c", depthTest: false });
    for (const [x, z] of measurePts) {
      const m = new THREE.Mesh(dotGeo, mat);
      m.position.set(x, lift(x, z), z);
      m.renderOrder = 10;
      group.add(m);
    }
    // Along the ground, a point a metre; a closing leg (dimmer) once there's an area.
    const along = (pts: [number, number][]) => {
      const out: THREE.Vector3[] = [];
      pts.slice(1).forEach(([x1, z1], i) => {
        const [x0, z0] = pts[i];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0)));
        for (let k = i ? 1 : 0; k <= n; k++) {
          const x = x0 + ((x1 - x0) * k) / n;
          const z = z0 + ((z1 - z0) * k) / n;
          out.push(new THREE.Vector3(x, lift(x, z), z));
        }
      });
      return out;
    };
    const lineMats: THREE.Material[] = [];
    const addLine = (pts: [number, number][], color: string) => {
      if (pts.length < 2) return;
      const lm = new THREE.LineBasicMaterial({ color, depthTest: false });
      lineMats.push(lm);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(along(pts)), lm);
      line.renderOrder = 9;
      group.add(line);
    };
    addLine(measurePts, "#ff8a5c");
    if (measurePts.length >= 3)
      addLine([measurePts[measurePts.length - 1], measurePts[0]], "#b86a4d");
    viewer.scene.add(group);
    return () => {
      viewer.scene.remove(group);
      group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      dotGeo.dispose();
      mat.dispose();
      lineMats.forEach((m) => m.dispose());
    };
  }, [measuring, measurePts, landStatus, landEdits, before]);

  // The slope map over the parcel square, and the parcel's breakdown by slope class.
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !slopeOn || landStatus?.kind !== "ready" || landLat === undefined) {
      setSlope(null);
      return;
    }
    const { heights, n, radius } = grid;
    const slopes = slopeGrid(heights, n, (2 * radius) / (n - 1));
    const ring = boundary?.map((p) => toLandFrame(p, landLat, landLon!)) ?? null;
    ground.setOverlay?.(slopeImage(slopes, n, radius, ring));
    setSlope({ breakdown: slopeBreakdown(slopes, n, radius, ring), source: grid.source });
    return () => ground.setOverlay?.(null);
  }, [slopeOn, boundary, landStatus, landLat, landLon, landEdits]);

  // Buildable area: the parcel less setbacks, steep ground, floodplain and wetlands.
  // Flood and wetland outlines, kept with the place they're for.
  const [constraintsFetched, setConstraintsFetched] = useState<{
    at: string;
    data: Constraints | "error";
  } | null>(null);
  const constraintsAt = landLat === undefined ? "" : `${landLat},${landLon}`;
  const constraintsData = constraintsFetched?.at === constraintsAt ? constraintsFetched.data : null;
  const [buildableSettings, setBuildableSettings] = useState<BuildableSettings>({
    setbackM: 10,
    maxSlopeDeg: 15,
    wetlandBufferM: 15,
  });
  const [buildableResult, setBuildableResult] = useState<{
    result: Buildable;
    source: string;
  } | null>(null);
  useEffect(() => {
    if ((!buildableOn && !houseOn) || landLat === undefined || constraintsData) return;
    let live = true;
    const at = `${landLat},${landLon}`;
    api
      .constraints(landLat, landLon!, 600)
      .then((data) => live && setConstraintsFetched({ at, data }))
      .catch(() => live && setConstraintsFetched({ at, data: "error" }));
    return () => {
      live = false;
    };
  }, [buildableOn, houseOn, landLat, landLon, constraintsData]);
  // Road centrelines (OSM) for the house-siting map's drive length.
  const [roadsFetched, setRoadsFetched] = useState<{
    at: string;
    roads: [number, number][][] | null;
    source: string | null;
  } | null>(null);
  const roadsData = roadsFetched?.at === constraintsAt ? roadsFetched : null;
  useEffect(() => {
    if (!houseOn || landLat === undefined || roadsData) return;
    let live = true;
    const at = `${landLat},${landLon}`;
    api
      .roads(landLat, landLon!, 1500)
      .then(
        (r) =>
          live &&
          setRoadsFetched({
            at,
            roads: r.roads.map((rd) => rd.points.map((p) => toLandFrame(p, landLat, landLon!))),
            source: r.source,
          }),
      )
      .catch(() => live && setRoadsFetched({ at, roads: null, source: null }));
    return () => {
      live = false;
    };
  }, [houseOn, landLat, landLon, roadsData]);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (
      !ground ||
      !grid ||
      !buildableOn ||
      landStatus?.kind !== "ready" ||
      landLat === undefined ||
      !constraintsData
    ) {
      setBuildableResult(null);
      return;
    }
    const toLand = (p: [number, number]) => toLandFrame(p, landLat, landLon!);
    const layer = (l: ConstraintLayer | null) =>
      !l || l.status !== "ok" ? null : l.areas.map((a) => a.rings.map((r) => r.map(toLand)));
    const known = constraintsData === "error" ? null : constraintsData;
    const result = buildable({
      heights: grid.heights,
      n: grid.n,
      radius: grid.radius,
      parcel: boundary?.map(toLand) ?? null,
      ...buildableSettings,
      flood: layer(known?.flood ?? null),
      wetlands: layer(known?.wetlands ?? null),
    });
    ground.setOverlay?.(buildableImage(result));
    setBuildableResult({ result, source: grid.source });
    useBuildableStore.getState().set({ ...result, radius: grid.radius });
    return () => {
      ground.setOverlay?.(null);
      useBuildableStore.getState().set(null);
    };
  }, [
    buildableOn,
    constraintsData,
    buildableSettings,
    boundary,
    landStatus,
    landLat,
    landLon,
    landEdits,
  ]);

  const blocks = useLayoutStore((s) => s.blocks);
  const wellsKey = blocks
    .filter((b) => b.type === "well")
    .map((b) => `${b.position[0].toFixed(1)},${b.position[2].toFixed(1)}`)
    .join("|");
  // Defensible-space zones around the buildings, and the mapped trees in each.
  const footprints = useMemo(
    () =>
      blocks
        .filter((b) => b.plan)
        .map((b) => ({
          x: b.position[0],
          z: b.position[2],
          halfW: outsideSize(b.plan!).w / 2,
          halfD: outsideSize(b.plan!).d / 2,
          rotY: b.rotation_y,
        })),
    [blocks],
  );
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    if (!viewer || !ground || !defensibleOn || landStatus?.kind !== "ready") {
      setDefensible(null);
      return;
    }
    const layer = buildDefensible(footprints, (x, z) => ground.heightAt(x, z));
    viewer.scene.add(layer.object);
    const trees = ground.trees?.() ?? null;
    // Fire readiness: designed buildings with their materials, and mapped ones (unknown).
    const all = useLayoutStore.getState().blocks;
    const fireBuildings = [
      ...all
        .filter((b) => b.plan && !b.existing)
        .map((b) => ({
          name: b.plan!.name,
          footprint: {
            x: b.position[0],
            z: b.position[2],
            halfW: outsideSize(b.plan!).w / 2,
            halfD: outsideSize(b.plan!).d / 2,
            rotY: b.rotation_y,
          },
          roof: b.plan!.materials.roof,
          exterior: b.plan!.materials.exterior,
        })),
      // Barns: the block is a pole barn of corrugated steel walls and a steel roof (props.ts).
      ...all
        .filter((b) => b.type === "barn")
        .map((b) => ({
          name: "Barn",
          footprint: {
            x: b.position[0],
            z: b.position[2],
            halfW: BARN.width / 2,
            halfD: BARN.depth / 2,
            rotY: b.rotation_y,
          },
          roof: "corrugated_metal",
          exterior: "corrugated_metal",
        })),
      ...all
        .filter((b) => b.existing && !b.existing.demolish)
        .map((b) => {
          const f = boxFootprint(b.existing!.footprint);
          return {
            name: `Existing ${(b.existing!.use ?? "building").toLowerCase()}`,
            footprint: { ...f, x: f.x + b.position[0], z: f.z + b.position[2] },
            roof: null,
            exterior: null,
          };
        }),
    ];
    const fire = fireBuildings.length
      ? fireCheck({
          buildings: fireBuildings,
          trees: trees?.trees ?? null,
          edits: useLayoutStore.getState().landEdits,
          heightAt: (x, z) => ground.heightAt(x, z),
        })
      : null;
    setDefensible({
      counts: trees ? treesByZone(trees.trees, footprints) : null,
      buildings: footprints.length,
      treeSource: trees?.source ?? null,
      fire,
      fireFootprints: fireBuildings.map((b) => b.footprint),
    });
    return () => {
      viewer.scene.remove(layer.object);
      layer.dispose();
    };
  }, [defensibleOn, footprints, landStatus, landEdits, blocks]);
  const thinAround = (i: number) => {
    const f = defensible?.fireFootprints[i];
    const b = defensible?.fire?.[i];
    const ground = viewerRef.current?.land;
    if (!f || !b || !ground) return;
    const edit = newEdit(
      "thin",
      thinningShape(f, ground.trees?.()?.trees ?? []),
      (x, z) => ground.heightAt(x, z),
      { name: `Thinning round the ${b.name.toLowerCase()} (${b.gapFt} ft)` },
    );
    if (edit?.type === "thin")
      useLayoutStore.getState().addEdit({ ...edit, gap_m: b.gapFt * 0.3048 });
  };

  // A selected well's setback rings: 50 ft (septic tank) and 100 ft (drain field).
  const selectedWell = useLayoutStore((s) => {
    const b = s.blocks.find((x) => x.id === s.selectedId);
    return b?.type === "well" ? b.position.join(",") : null;
  });
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !selectedWell || status.kind !== "ready") return;
    const [x, , z] = selectedWell.split(",").map(Number);
    const ground = viewer.land;
    const at = (px: number, pz: number) =>
      ground?.heightAt(px, pz) ?? groundY(useLayoutStore.getState());
    const rings = buildDefensible([], at); // (an empty group to hold the rings)
    const FT = 0.3048;
    for (const [feet, color] of [
      [50, "#f0c35a"],
      [100, "#ff8a75"],
    ] as const) {
      const pts: [number, number][] = [];
      for (let a = 0; a < 64; a++) {
        const t = (a / 64) * Math.PI * 2;
        pts.push([x + Math.cos(t) * feet * FT, z + Math.sin(t) * feet * FT]);
      }
      rings.object.add(ringLine(pts, at, color));
    }
    viewer.scene.add(rings.object);
    return () => {
      viewer.scene.remove(rings.object);
      rings.object.traverse((o) => {
        const l = o as unknown as {
          geometry?: { dispose(): void };
          material?: { dispose(): void };
        };
        l.geometry?.dispose();
        l.material?.dispose();
      });
    };
  }, [selectedWell, status.kind]);

  // Hours of direct sun on the chosen day, around the selected building (or the site point).
  const sunHoursFocus = useLayoutStore((s) => {
    const b = s.blocks.find((x) => x.id === s.selectedId);
    return b ? `${b.position[0]},${b.position[2]}` : "0,0";
  });
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !sunHoursOn || landStatus?.kind !== "ready") {
      setSunHoursKey(null);
      return;
    }
    let cancelled = false;
    setSunHoursKey({ status: "computing" });
    const [fx, fz] = sunHoursFocus.split(",").map(Number);
    const at = (x: number, z: number) => {
      const h = ground.heightAt(x, z);
      return h == null ? null : h + grid.base; // the grid's own (absolute) heights
    };
    const job = sunHoursAsync({
      heights: grid.heights,
      n: grid.n,
      r: grid.radius,
      fx,
      fz,
      radius: SUN_HOURS_RADIUS,
      suns: sunsOver(sun.lat, sun.lon, day).map((s) => ({
        dir: { x: s.dir.x, y: s.dir.y, z: s.dir.z },
        hours: s.hours,
      })),
      crowns: crownsOf(ground.trees?.() ?? null, at),
      boxes: boxesOf(useLayoutStore.getState().blocks, at),
    });
    job.promise
      .then((res) => {
        if (cancelled) return;
        ground.setOverlay?.(sunHoursImage(res.hours, grid.n, res.maxHours));
        setSunHoursKey({
          status: "done",
          max: res.maxHours,
          area: sunHoursFocus === "0,0" ? "the site point" : "the selected block",
          source: grid.source,
        });
      })
      .catch(() => !cancelled && setSunHoursKey(null));
    return () => {
      cancelled = true;
      job.cancel();
      ground.setOverlay?.(null);
    };
  }, [sunHoursOn, landStatus, sunHoursFocus, blocks, day, sun.lat, sun.lon, landEdits]);

  // The soil map draped on the land: loads the site's map units (shared with the Map tab).
  const boundaryKey = JSON.stringify(boundary ?? null);
  useEffect(() => {
    if ((!soilOn && !septicOn && !houseOn && !pondOn) || landLat === undefined) return;
    void useSoilStore
      .getState()
      .loadFor(landLat, landLon!, siteId, JSON.parse(boundaryKey) as unknown);
  }, [soilOn, septicOn, houseOn, pondOn, siteId, boundaryKey, landLat, landLon]);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !soilOn || landStatus?.kind !== "ready" || landLat === undefined)
      return;
    if (soilResult?.status !== "done") return;
    const shapes = soilShapes(soilResult.map, soilTheme, landLat, landLon!, grid.n, grid.radius);
    ground.setOverlay?.(soilImage(shapes, grid.n));
    return () => ground.setOverlay?.(null);
  }, [soilOn, soilResult, soilTheme, landStatus, landLat, landLon]);

  // The wind rose on the ground, around the selected building or the site point.
  const selectedPos = useLayoutStore((s) => {
    const b = s.blocks.find((x) => x.id === s.selectedId);
    return b ? `${b.position[0].toFixed(1)},${b.position[2].toFixed(1)}` : "0,0";
  });
  useEffect(() => {
    const viewer = viewerRef.current;
    const ground = viewer?.land;
    // "See inside" shows the floors from above: the rose would lie across the rooms.
    if (!viewer || !ground || !windOn || inside || landStatus?.kind !== "ready" || !wind?.value)
      return;
    const [cx, cz] = selectedPos.split(",").map(Number);
    const rose = buildWindRose(wind.value, cx, cz, (x, z) => ground.heightAt(x, z));
    viewer.scene.add(rose.object);
    return () => {
      viewer.scene.remove(rose.object);
      rose.dispose();
    };
  }, [windOn, wind, landStatus, selectedPos, inside]);

  // Septic siting: where a drain field could go, from the soil map, slope and setbacks.
  const [siting, setSiting] = useState<Siting | null>(null);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !septicOn || landStatus?.kind !== "ready" || landLat === undefined) {
      setSiting(null);
      return;
    }
    if (soilResult?.status !== "done") return;
    const toFrame = (p: number[]) => toLandFrame([p[0], p[1]], landLat, landLon!);
    const units = new Map(soilResult.map.units.map((u) => [u.mukey, u]));
    const soils: SoilPatch[] = soilResult.map.features.features.flatMap((f) =>
      (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map(
        (poly) => ({
          rings: poly.map((ring) => ring.map(toFrame)),
          rating: units.get(f.properties.mukey)?.ratings.septic.rating ?? null,
        }),
      ),
    );
    const state = useLayoutStore.getState();
    const selected = state.blocks.find((b) => b.id === state.selectedId);
    const timer = setTimeout(() => {
      const result = septicSiting({
        heights: grid.heights,
        n: grid.n,
        r: grid.radius,
        boundary: boundary?.map((p) => toLandFrame(p, landLat, landLon!)) ?? null,
        center: selected ? [selected.position[0], selected.position[2]] : [0, 0],
        soils,
        wells: blocks.filter((b) => b.type === "well").map((b) => [b.position[0], b.position[2]]),
        buildings: footprints,
      });
      ground.setOverlay?.(sitingImage(result));
      setSiting(result);
    }, 30);
    return () => {
      clearTimeout(timer);
      ground.setOverlay?.(null);
    };
    // blocks: only wells matter, and footprints covers the buildings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    septicOn,
    soilResult,
    landStatus,
    landLat,
    landLon,
    boundary,
    footprints,
    wellsKey,
    landEdits,
  ]);
  // Placing the septic system: a field on suitable soil, turned so the sewer runs downhill from
  // the nearest building to the tank and on to the field, or a plain "it can't" (with the
  // option to place it anyway, flagged as needing a pump).
  // The answer belongs to the siting map it was found on; a new map clears it.
  const [septicAnswer, setSepticPlan] = useState<
    | ({ siting: Siting } & (
        | { kind: "placed"; placement: SepticPlacement; building: string | null }
        | { kind: "uphill"; placement: SepticPlacement; building: string | null }
        | { kind: "none" }
      ))
    | null
  >(null);
  const septicPlan = septicAnswer?.siting === siting ? septicAnswer : null;
  const putSeptic = (p: { x: number; z: number; rotY: number }) => {
    const state = useLayoutStore.getState();
    const existing = state.blocks.find((b) => b.type === "septic");
    if (existing) {
      state.update(existing.id, { position: [p.x, existing.position[1], p.z], rotation_y: p.rotY });
      state.select(existing.id);
    } else {
      state.add("septic", p.x, p.z);
      const added = useLayoutStore.getState().selectedId;
      if (added) useLayoutStore.getState().update(added, { rotation_y: p.rotY });
    }
  };
  const placeSepticHere = () => {
    const ground = viewerRef.current?.land;
    if (!siting || !ground || landLat === undefined) return;
    const ring = boundary?.map((p) => toLandFrame(p, landLat, landLon!)) ?? null;
    const named = blocks.filter((b) => b.plan);
    const placement = placeSepticAt(
      siting,
      { boundary: ring, buildings: footprints, plumbing: named.map(plumbed) },
      (x, z) => ground.heightAt(x, z),
    );
    const building = (p: SepticPlacement) =>
      p.building == null ? null : (named[p.building]?.plan?.name ?? null);
    if (!placement) {
      setSepticPlan({ siting, kind: "none" });
    } else if (placement.gravity) {
      putSeptic(placement);
      setSepticPlan({ siting, kind: "placed", placement, building: building(placement) });
    } else {
      setSepticPlan({ siting, kind: "uphill", placement, building: building(placement) });
    }
  };

  // Pond sites: dams across the drainages and natural hollows, with the NRCS pond ratings.
  const [damHeight, setDamHeight] = useState(3);
  const [ponds, setPonds] = useState<{
    basins: PondSite[];
    dams: PondSite[];
    source: string;
  } | null>(null);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !pondOn || landStatus?.kind !== "ready" || landLat === undefined) {
      setPonds(null);
      return;
    }
    const ring = boundary?.map((p) => toLandFrame(p, landLat, landLon!)) ?? null;
    const timer = setTimeout(() => {
      const found = pondSites({
        heights: grid.heights,
        n: grid.n,
        r: grid.radius,
        inside: ring ? (x, z) => insideRing(ring, x, z) : null,
        damHeightM: damHeight,
      });
      const img = new ImageData(grid.n, grid.n);
      for (const [list, rgba] of [
        [found.basins, [120, 190, 255, 150]],
        [found.dams, [30, 100, 220, 185]],
      ] as const)
        for (const p of list) for (const i of p.cells) img.data.set(rgba, i * 4);
      ground.setOverlay?.(img);
      setPonds({ ...found, source: grid.source });
    }, 30);
    return () => {
      clearTimeout(timer);
      ground.setOverlay?.(null);
    };
  }, [pondOn, damHeight, boundary, landStatus, landLat, landLon, landEdits]);
  const pondSoils = useMemo(() => {
    if (!ponds || soilResult?.status !== "done" || landLat === undefined) return null;
    const units = new Map(soilResult.map.units.map((u) => [u.mukey, u]));
    const at = (x: number, z: number) => {
      const [lon, lat] = fromLandFrame(x, z, landLat, landLon!);
      const f = soilResult.map.features.features.find((ft) =>
        (ft.geometry.type === "Polygon" ? [ft.geometry.coordinates] : ft.geometry.coordinates).some(
          (poly) =>
            insideRing(
              poly[0].map((q) => [q[0], q[1]] as [number, number]),
              lon,
              lat,
            ),
        ),
      );
      const u = f ? units.get(f.properties.mukey) : undefined;
      return {
        floor: u?.ratings.pond?.rating ?? null,
        fill: u?.ratings.embankment?.rating ?? null,
      };
    };
    return {
      dams: ponds.dams.map((p) => at(p.x, p.z)),
      basins: ponds.basins.map((p) => at(p.x, p.z)),
    };
  }, [ponds, soilResult, landLat, landLon]);

  // House siting: where a house could go, and the best three spots with their reasons. The
  // selected building (if any) is what's sited, and moved; else the house template is placed.
  const [siteKind, setSiteKind] = useState<SiteKind>("house");
  const [prefab, setPrefab] = useState<Prefab>(PREFABS[0]);
  const [prefabZoning, setPrefabZoning] = useState<string | null>(null);
  useEffect(() => {
    if (siteKind !== "prefab" || landLat === undefined || landLon === undefined) return;
    let live = true;
    api
      .zoning(landLat, landLon)
      .then((z) => {
        if (!live) return;
        const base = z.rules.find((r) => r.id === "foundation");
        const says = [
          zoningSays(z.district_name, prefab),
          base ? `Foundations: ${base.text} (${base.cite.section}).` : null,
        ].filter(Boolean);
        setPrefabZoning(says.length ? says.join(" ") : null);
      })
      .catch(() => live && setPrefabZoning(null));
    return () => {
      live = false;
    };
  }, [siteKind, landLat, landLon, prefab]);
  const sitedBlock = useMemo(() => {
    const b = blocks.find((x) => x.id === selectedId);
    if (!b || siteKind === "prefab") return null;
    if (siteKind === "house") return b.plan && !b.existing ? b : null;
    return b.type === siteKind ? b : null;
  }, [blocks, selectedId, siteKind]);
  const [houseResult, setHouseResult] = useState<{
    siting: HouseSiting;
    sources: string[];
  } | null>(null);
  const [houseChoice, setHouseChoice] = useState(0);
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !houseOn || landStatus?.kind !== "ready" || landLat === undefined) {
      setHouseResult(null);
      return;
    }
    if (soilResult?.status === "loading" || !soilResult || !constraintsData || !roadsData) return;
    const toLand = (p: [number, number]) => toLandFrame(p, landLat, landLon!);
    const ring = boundary?.map(toLand) ?? null;
    const known = constraintsData === "error" ? null : constraintsData;
    const layer = (l: ConstraintLayer | null) =>
      !l || l.status !== "ok" ? null : l.areas.map((a) => a.rings.map((r) => r.map(toLand)));
    const soils =
      soilResult.status === "done"
        ? (() => {
            const units = new Map(soilResult.map.units.map((u) => [u.mukey, u]));
            return soilResult.map.features.features.flatMap((f) =>
              (f.geometry.type === "Polygon"
                ? [f.geometry.coordinates]
                : f.geometry.coordinates
              ).map((poly) => ({
                rings: poly.map((rg) => rg.map((p) => toLand([p[0], p[1]]))),
                rating: units.get(f.properties.mukey)?.ratings.dwelling.rating ?? null,
                farmland: units.get(f.properties.mukey)?.farmland_class ?? null,
              })),
            );
          })()
        : [];
    const state = useLayoutStore.getState();
    const plan = sitedBlock?.plan ?? TEMPLATES.house();
    const size =
      siteKind === "prefab"
        ? { w: prefabHalf(prefab).halfW * 2, d: prefabHalf(prefab).halfD * 2 }
        : outsideSize(plan);
    const others = state.blocks.filter((b) => b.id !== sitedBlock?.id);
    const buildings = [
      ...others
        .filter((b) => b.plan && !b.existing)
        .map((b) => ({
          x: b.position[0],
          z: b.position[2],
          halfW: outsideSize(b.plan!).w / 2,
          halfD: outsideSize(b.plan!).d / 2,
          rotY: b.rotation_y,
        })),
      ...others
        .filter((b) => b.existing && !b.existing.demolish)
        .map((b) => {
          const f = boxFootprint(b.existing!.footprint);
          return { ...f, x: f.x + b.position[0], z: f.z + b.position[2] };
        }),
    ];
    const at = (x: number, z: number) => {
      const h = ground.heightAt(x, z);
      return h == null ? null : h + grid.base;
    };
    const trees = ground.trees?.() ?? null;
    const year = new Date().getUTCFullYear();
    const sunDay = KINDS[siteKind].sunDay;
    const day = new Date(
      Date.UTC(year, sunDay === "equinox" ? 2 : 11, sunDay === "equinox" ? 20 : 21),
    );
    // Props that take ground too: barns, gardens, cisterns, drive segments, solar rows, tanks
    // and wells.
    const props = others.flatMap((b) => {
      const size =
        homesteadFootprint(b.type) ??
        (b.type === "solar_row"
          ? KINDS.solar_row.size!
          : b.type === "tank"
            ? { halfW: 1.5, halfD: 1.5 }
            : b.type === "well"
              ? KINDS.well.size!
              : null);
      return size ? [{ x: b.position[0], z: b.position[2], ...size, rotY: b.rotation_y }] : [];
    });
    const houseBlock =
      others.find((b) => b.type === "house") ?? others.find((b) => b.plan && !b.existing);
    const houseFoot = houseBlock?.plan
      ? {
          x: houseBlock.position[0],
          z: houseBlock.position[2],
          halfW: outsideSize(houseBlock.plan).w / 2,
          halfD: outsideSize(houseBlock.plan).d / 2,
          rotY: houseBlock.rotation_y,
        }
      : null;
    const timer = setTimeout(() => {
      const map = buildable({
        heights: grid.heights,
        n: grid.n,
        radius: grid.radius,
        parcel: ring,
        ...buildableSettings,
        flood: layer(known?.flood ?? null),
        wetlands: layer(known?.wetlands ?? null),
      });
      const result = houseSiting({
        heights: grid.heights,
        n: grid.n,
        r: grid.radius,
        boundary: ring,
        center: sitedBlock ? [sitedBlock.position[0], sitedBlock.position[2]] : [0, 0],
        buildable: ring ? map.cells : null,
        setbackM: buildableSettings.setbackM,
        halfW: size.w / 2,
        halfD: size.d / 2,
        kind: siteKind,
        buildings: [...buildings, ...props],
        house: siteKind === "house" ? null : houseFoot,
        tanks: others
          .filter((b) => b.type === "septic")
          .map((b) => septicParts(b.position[0], b.position[2], b.rotation_y).tank),
        waters: others
          .filter((b) => b.type === "well" || b.type === "tank" || b.type === "cistern")
          .map((b) => [b.position[0], b.position[2]] as [number, number]),
        fields: others
          .filter((b) => b.type === "septic")
          .map((b) => septicParts(b.position[0], b.position[2], b.rotation_y).field),
        wells: others.filter((b) => b.type === "well").map((b) => [b.position[0], b.position[2]]),
        trees: trees?.trees ?? null,
        roads: roadsData.roads,
        soils,
        sun: {
          heights: grid.heights,
          n: grid.n,
          r: grid.radius,
          // The kind's day (the shortest, or the equinox), hour by hour.
          suns: sunsOver(sun.lat, sun.lon, day)
            .filter((_, i) => i % 4 === 0)
            .map((s) => ({ dir: { x: s.dir.x, y: s.dir.y, z: s.dir.z }, hours: s.hours * 4 })),
          crowns: crownsOf(trees, at),
          boxes: boxesOf(others, at),
        },
      });
      ground.setOverlay?.(houseSitingImage(result));
      setHouseChoice(0);
      setHouseResult({
        siting: result,
        sources: [
          grid.source,
          soilResult.status === "done" ? soilResult.map.source : "soil survey unavailable",
          known
            ? `${known.flood.source}; ${known.wetlands.source}`
            : "flood and wetland maps unavailable",
          roadsData.source ?? "roads unavailable",
          trees ? trees.source : "canopy map unavailable",
        ],
      });
    }, 30);
    return () => {
      clearTimeout(timer);
      ground.setOverlay?.(null);
    };
    // blocks: through sitedBlock, wellsKey and footprints (buildings, septic and the rest).
  }, [
    houseOn,
    soilResult,
    constraintsData,
    roadsData,
    buildableSettings,
    boundary,
    footprints,
    wellsKey,
    sitedBlock,
    siteKind,
    prefab,
    landStatus,
    landLat,
    landLon,
    landEdits,
    sun.lat,
    sun.lon,
  ]);
  const placeHouseHere = () => {
    const spot = houseResult?.siting.spots[houseChoice] ?? houseResult?.siting.spots[0];
    if (!spot) return;
    const state = useLayoutStore.getState();
    if (sitedBlock) {
      state.update(sitedBlock.id, {
        position: [spot.x, sitedBlock.position[1], spot.z],
        rotation_y: spot.rotY,
      });
    } else if (siteKind === "prefab") {
      state.add("house", spot.x, spot.z);
      const added = useLayoutStore.getState().selectedId;
      if (added) {
        useLayoutStore
          .getState()
          .update(added, { rotation_y: spot.rotY, plan: prefabPlan(prefab) });
      }
    } else {
      state.add(siteKind, spot.x, spot.z);
      const added = useLayoutStore.getState().selectedId;
      if (added) useLayoutStore.getState().update(added, { rotation_y: spot.rotY });
    }
  };

  // What can be seen from the selected building's windows (or the site point).
  useEffect(() => {
    const ground = viewerRef.current?.land;
    const grid = ground?.grid?.();
    if (!ground || !grid || !viewOn || landStatus?.kind !== "ready") {
      setViewKey(null);
      return;
    }
    setViewKey({ status: "computing" });
    const timer = setTimeout(() => {
      const state = useLayoutStore.getState();
      const b = state.blocks.find((x) => x.id === state.selectedId);
      const [ox, , oz] = b?.position ?? [0, 0, 0];
      const g = ground.heightAt(ox, oz) ?? 0;
      // Eye height: standing at a window (floor about 0.3 m up) or on the ground.
      const eye = grid.base + g + (b?.plan ? 0.3 + 1.6 : 1.7);
      const trees = ground.trees?.() ?? null;
      // Trees cleared for buildings (as the 3D view hides them) don't block the view.
      const standing = trees ? standingTrees(trees.trees, footprints) : [];
      const surface = trees
        ? withCrowns(grid.heights, grid.n, grid.radius, standing)
        : grid.heights;
      const res = viewshed({ surface, n: grid.n, r: grid.radius, ox, oz, eye });
      ground.setOverlay?.(viewImage(res.visible, grid.n));
      const cell = (2 * grid.radius) / (grid.n - 1);
      setViewKey({
        status: "done",
        share: res.share,
        areaHa: (res.share * grid.n * grid.n * cell * cell) / 10_000,
        from: b?.plan
          ? "the selected building's windows"
          : b
            ? "the selected block"
            : "the site point",
        trees: !!trees,
        source: grid.source,
      });
    }, 30);
    return () => {
      clearTimeout(timer);
      ground.setOverlay?.(null);
    };
  }, [viewOn, landStatus, sunHoursFocus, footprints, landEdits]);

  // Contours and water flow, drawn on the land from the same grid.
  useEffect(() => {
    const viewer = viewerRef.current;
    const grid = viewer?.land?.grid?.();
    if (!viewer || !grid || (!contoursOn && !flowOn) || landStatus?.kind !== "ready") {
      setTerrainKey(null);
      return;
    }
    const contours = contoursOn ? buildContours(grid) : null;
    const flow = flowOn ? buildFlow(grid) : null;
    for (const o of [contours, flow]) if (o) viewer.scene.add(o.object);
    setTerrainKey({
      contours: contours && { interval: contours.interval },
      flow: flow && flow.stats,
      source: grid.source,
    });
    return () => {
      for (const o of [contours, flow]) {
        if (!o) continue;
        viewer.scene.remove(o.object);
        o.dispose();
      }
    };
  }, [contoursOn, flowOn, landStatus, landEdits]);

  // The parcel boundary, standing on the land once it's there.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer?.land || landLat === undefined || landLon === undefined) return;
    if (!boundary || landStatus?.kind !== "ready") return;
    const ground = viewer.land;
    const layer = buildBoundary(
      boundary.map((p) => toLandFrame(p, landLat, landLon)),
      (x, z) => ground.heightAt(x, z),
    );
    viewer.scene.add(layer.group);
    return () => {
      viewer.scene.remove(layer.group);
      layer.dispose();
    };
  }, [boundary, landStatus, landLat, landLon]);

  // Trees give way to buildings: none stand inside a placed building's footprint.
  useEffect(() => {
    if (landStatus?.kind !== "ready") return;
    viewerRef.current?.land?.setClearings?.(
      blocks
        .filter((b) => b.plan)
        .map((b) => ({
          x: b.position[0],
          z: b.position[2],
          halfW: b.plan!.width / 2,
          halfD: b.plan!.depth / 2,
          rotY: b.rotation_y,
        })),
    );
  }, [blocks, landStatus]);

  // Walking inside a building at eye height: the walk drives the camera until Esc or Leave.
  useEffect(() => {
    const viewer = viewerRef.current;
    const layer = layerRef.current;
    if (!viewer || !layer || !walkingId) return;
    const block = useLayoutStore.getState().blocks.find((b) => b.id === walkingId);
    const obj = layer.object(walkingId);
    if (!block?.plan || !obj) {
      useLayoutStore.getState().walk(null);
      return;
    }
    const leave = () => useLayoutStore.getState().walk(null);
    layer.setWalking(walkingId);
    viewer.setWalk(new WalkMode(viewer.camera, viewer.renderer.domElement, obj, block.plan, leave));
    return () => {
      viewer.setWalk(null);
      layer.setWalking(null);
    };
  }, [walkingId]);

  useEffect(() => {
    // Land and sandbox views are decided per mount (App keys SceneView by mode).
    const viewer = new Viewer(containerRef.current!, { antialias: realisticRef.current });
    if (realisticRef.current) {
      viewer.setDaylight(true);
      // (On photo land only indoors: see Viewer.setAmbientOcclusionMode.)
      viewer.setAmbientOcclusionMode(onPhotoLandRef.current ? "indoors" : "always");
    }
    viewerRef.current = viewer;
    if (import.meta.env.DEV) Object.assign(window, { __havenlandViewer: viewer });
    const timer = setInterval(
      () => setStats({ fps: Math.round(viewer.fps), splats: viewer.splatCount }),
      500,
    );

    // The block layer mirrors the layout store; edits in the scene flow back into the store.
    const store = useLayoutStore.getState;
    const layer = new BlockLayer(viewer, {
      onSelect: (id) => store().select(id),
      onPlace: (type, x, z) => store().add(type, x, z),
      onCommit: (id, patch) => store().update(id, patch),
    });
    layerRef.current = layer;
    setLayoutExport(() =>
      blocksToGlb(
        layer.models(),
        "Havenland layout",
        store().scene.units_per_m,
        exportNames(store().blocks),
      ),
    );
    const sync = (s = store(), prev?: ReturnType<typeof store>) => {
      if (!prev || s.blocks !== prev.blocks || s.scene.units_per_m !== prev.scene.units_per_m) {
        const limit = useViewStore.getState().phaseLimit;
        layer.setBlocks(
          limit ? s.blocks.filter((b) => (b.phase ?? 1) <= limit) : s.blocks,
          s.scene.units_per_m,
        );
      }
      if (!prev || groundY(s) !== groundY(prev) || s.info !== prev.info) {
        layer.setGround(groundY(s), s.info?.spread ?? 1);
      }
      if (!prev || s.selectedId !== prev.selectedId) layer.setSelected(s.selectedId);
      if (!prev || s.gizmo !== prev.gizmo) layer.setGizmoMode(s.gizmo);
      if (!prev || s.placing !== prev.placing) layer.setPlacing(s.placing);
    };
    sync();
    const unsubscribe = useLayoutStore.subscribe(sync);
    // Showing the layout up to a phase: the blocks of later phases come off.
    const unsubView = useViewStore.subscribe((v, pv) => {
      if (v.phaseLimit === pv.phaseLimit) return;
      const s = store();
      layer.setBlocks(
        v.phaseLimit ? s.blocks.filter((b) => (b.phase ?? 1) <= v.phaseLimit!) : s.blocks,
        s.scene.units_per_m,
      );
    });

    return () => {
      unsubscribe();
      unsubView();
      clearInterval(timer);
      setLayoutExport(null);
      layer.dispose();
      viewer.dispose();
      viewerRef.current = null;
      layerRef.current = null;
      testCubeRef.current = null;
    };
  }, []);

  // Delete removes the selected block; Esc cancels placing or clears the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const view = useViewStore.getState();
      if (view.measuring && (e.key === "Escape" || e.key === "Backspace" || e.key === "Delete")) {
        if (e.key === "Escape") view.setMeasuring(false);
        else view.undoPoint();
        return;
      }
      const s = useLayoutStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && editable && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && editable && e.key.toLowerCase() === "y") {
        e.preventDefault();
        s.redo();
      } else if (e.key === "Enter" && s.drawingEditId) {
        s.startPlacingEdit(null); // finish the line
      } else if (e.key === "Escape") {
        if (s.placing) s.startPlacing(null);
        else if (s.placingCut) s.startPlacingCut(false);
        else if (s.placingEdit) s.startPlacingEdit(null);
        else if (s.selectedEditId) s.selectEdit(null);
        else s.select(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && editable) {
        const drawing = s.landEdits.find((x) => x.id === s.drawingEditId);
        const pts = drawing?.shape.points ?? [];
        if (drawing && pts.length > 1) {
          // While drawing a line: take its last point back off.
          s.updateEdit(drawing.id, { shape: { ...drawing.shape, points: pts.slice(0, -1) } });
          return;
        }
        if (s.selectedId) s.remove(s.selectedId);
        else if (s.selectedEditId) s.removeEdit(s.selectedEditId);
        else if (s.selectedRemovalId) s.deleteRemoval(s.selectedRemovalId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable]);

  useEffect(() => {
    layerRef.current?.setGridVisible(editable);
  }, [editable]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (!source) {
      viewer.clearSplat();
      if (flatGround) {
        viewer.setFlatGround(true);
        useLayoutStore.getState().setInfo(FLAT_INFO);
      }
      return () => {
        viewer.setFlatGround(false);
        useLayoutStore.getState().setInfo(null);
      };
    }
    viewer.setFlatGround(false);
    let cancelled = false;
    const report = (status: Status) => !cancelled && setLoad({ source, status });
    viewer
      .loadSplat(source, {
        flip: flipRef.current,
        onProgress: (progress) => report({ kind: "loading", progress }),
      })
      .then((mesh) => {
        if (cancelled || !mesh) return;
        setMode("orbit");
        measureScene(viewer);
        report({ kind: "ready" });
      })
      .catch((err: unknown) => report({ kind: "error", message: String(err) }));
    return () => {
      cancelled = true;
      useLayoutStore.getState().setInfo(null);
    };
  }, [source, flatGround]);

  useEffect(() => {
    if (flipRef.current === flip) return;
    flipRef.current = flip;
    const viewer = viewerRef.current;
    if (!viewer?.splat) return;
    viewer.setFlip(flip);
    measureScene(viewer);
  }, [flip]);

  // Phase 1 check: one GLB cube inside the splat, to confirm meshes and splats depth-sort together.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (!showCube || status.kind !== "ready") {
      if (testCubeRef.current) testCubeRef.current.visible = false;
      return;
    }
    const place = (cube: THREE.Object3D) => {
      const stats = viewer.splatStats();
      if (!stats) return;
      const spread = stats.p90.clone().sub(stats.p10);
      cube.scale.setScalar(Math.max(spread.x, spread.z) * 0.08);
      cube.position.copy(stats.median);
      cube.visible = true;
    };
    if (testCubeRef.current) {
      place(testCubeRef.current);
      return;
    }
    viewer.loadGlb("/assets/blocks/test-cube.glb").then((cube) => {
      if (!viewerRef.current) return;
      testCubeRef.current = cube;
      viewer.scene.add(cube);
      place(cube);
    });
  }, [showCube, status.kind, flip]);

  // Real land: fetch it (or stream Google's tiles) and stand the blocks on it.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !land) return;
    let cancelled = false;
    let layer: LandLayer | null = null;
    const key = `${land.provider}|${land.lat}|${land.lon}`;
    setLandStatus({ kind: "loading", key });
    const ready = (l: LandLayer, note: string | null) => {
      if (cancelled) {
        l.dispose();
        return;
      }
      layer = l;
      viewer.setLand(l);
      layerRef.current?.setSurface(l);
      layerRef.current?.setGridVisible(false);
      useLayoutStore
        .getState()
        .setInfo({ groundEstimate: 0, yMin: -50, yMax: 50, spread: l.radius * 2, terrain: true });
      setMode("orbit");
      setLandStatus({ kind: "ready", key, source: l.kind, credits: l.attributions(), note });
    };
    const usgsLand = (fallbackNote: string | null) =>
      api
        .land(land.lat, land.lon)
        .then(async (info) => {
          const usgs = await createUsgsLand(info);
          ready(usgs, [fallbackNote, info.note].filter(Boolean).join("; ") || null);
          api
            .landTrees(land.lat, land.lon)
            .then((trees) => !cancelled && usgs.addTrees?.(trees))
            .catch((err: unknown) => console.warn("Trees unavailable", err));
          // Then the coarser rings out to the horizon, one after the other (each ~15-30 s the
          // first time). Missing rings only cost the view its distance; the parcel still works.
          for (const ring of ["mid", "far"] as const) {
            if (cancelled) return;
            try {
              await usgs.addRing?.(await api.land(land.lat, land.lon, ring));
            } catch (err) {
              console.warn(`Land ${ring} ring unavailable`, err);
              return;
            }
          }
        })
        .catch(
          (err: unknown) =>
            !cancelled && setLandStatus({ kind: "error", key, message: String(err) }),
        );
    if (land.provider === "google") {
      // One counted session per opening; past the monthly cap, or if Google refuses the key,
      // show the free land instead and say why.
      const fallBack = (why: string) => {
        if (cancelled) return;
        if (layer) {
          layerRef.current?.setSurface(null);
          viewer.setLand(null);
          layer = null;
        }
        void usgsLand(`Google 3D unavailable (${why}); showing free USGS land`);
      };
      sharedGoogleSession()
        .then((session) => ready(createGoogleLand(session.key, land.lat, land.lon, fallBack), null))
        .catch((err: unknown) => fallBack(err instanceof Error ? err.message : String(err)));
    } else {
      void usgsLand(null);
    }
    // Google's credits change as tiles stream in.
    const credits = setInterval(() => {
      if (layer && !cancelled) {
        const now = layer.attributions();
        setLandStatus((s) =>
          s?.kind === "ready" && s.key === key && s.credits.join() !== now.join()
            ? { ...s, credits: now }
            : s,
        );
      }
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(credits);
      layerRef.current?.setSurface(null);
      viewer.setLand(null);
      useLayoutStore.getState().setInfo(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landKey]);

  // Sun position for the site (or sandbox) at the chosen solar hour.
  useEffect(() => {
    viewerRef.current?.daylight?.setTime(sun.lat, sun.lon, hour, day);
  }, [sun.lat, sun.lon, hour, day]);

  const changeMode = (next: ControlMode) => {
    viewerRef.current?.setControlMode(next);
    setMode(next);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0f1512]">
      <div ref={containerRef} className="absolute inset-0" />

      {status.kind === "ready" && !walkingId && (
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 text-sm">
          <Segmented
            value={mode}
            options={[
              ["orbit", "Orbit"],
              ["fly", "Fly"],
            ]}
            onChange={changeMode}
          />
          <ToolButton
            onClick={() => {
              viewerRef.current?.resetCamera();
              setMode("orbit");
            }}
          >
            Reset camera
          </ToolButton>
          <ToolButton
            active={inside}
            onClick={() => {
              layerRef.current?.setCutaway(!inside);
              setInside(!inside);
            }}
          >
            See inside
          </ToolButton>
          {land && landStatus?.kind === "ready" && landStatus.source === "usgs" && (
            <>
              <AnalyzeMenu
                items={[
                  {
                    id: "slope",
                    label: "Slope",
                    hint: "Gentle to very steep ground, and the parcel's buildable share",
                    active: slopeOn,
                    onToggle: () => toggleOverlay("slope"),
                    group: "overlay",
                  },
                  {
                    id: "sun",
                    label: "Sun hours",
                    hint: "Direct sun on the ground for the sun dock's day",
                    active: sunHoursOn,
                    onToggle: () => toggleOverlay("sun"),
                    group: "overlay",
                  },
                  {
                    id: "view",
                    label: "Views",
                    hint: "What can be seen from the selected building's windows",
                    active: viewOn,
                    onToggle: () => toggleOverlay("view"),
                    group: "overlay",
                  },
                  {
                    id: "septic",
                    label: "Septic siting",
                    hint: "Where a drain field could go: soil rating, slope and setbacks",
                    active: septicOn,
                    onToggle: () => toggleOverlay("septic"),
                    group: "overlay",
                  },
                  {
                    id: "pond",
                    label: "Pond sites",
                    hint: "Where a dam across a drainage holds the most water for its fill, and natural hollows",
                    active: pondOn,
                    onToggle: () => toggleOverlay("pond"),
                    group: "overlay",
                  },
                  {
                    id: "house",
                    label: "Homestead siting",
                    hint: "Where a house, barn, garden, solar row or well could go, with the best three spots explained",
                    active: houseOn,
                    onToggle: () => toggleOverlay("house"),
                    group: "overlay",
                  },
                  {
                    id: "buildable",
                    label: "Buildable area",
                    hint: "The parcel less setbacks, steep ground, floodplain and wetlands; and impervious surface",
                    active: buildableOn,
                    onToggle: () => toggleOverlay("buildable"),
                    group: "overlay",
                  },
                  {
                    id: "soil",
                    label: "Soils",
                    hint: "USDA soil map units, rated for septic, a house, a road or solar",
                    active: soilOn,
                    onToggle: () => toggleOverlay("soil"),
                    group: "overlay",
                  },
                  {
                    id: "contours",
                    label: "Contours",
                    hint: "Lines of equal height, heavier every fifth",
                    active: contoursOn,
                    onToggle: () => setContoursOn((v) => !v),
                  },
                  {
                    id: "flow",
                    label: "Water flow",
                    hint: "Where rain gathers and runs off the land",
                    active: flowOn,
                    onToggle: () => setFlowOn((v) => !v),
                  },
                  {
                    id: "fire",
                    label: "Fire zones",
                    hint: "Defensible space around buildings, with trees in each zone",
                    active: defensibleOn,
                    onToggle: () => setDefensibleOn((v) => !v),
                  },
                  {
                    id: "wind",
                    label: "Wind",
                    hint: "Where the wind comes from, around the selected building",
                    active: windOn,
                    onToggle: () => setWindOn((v) => !v),
                  },
                ]}
              />
              <ToolButton
                active={measuring}
                onClick={() => {
                  useLayoutStore.getState().startPlacingEdit(null);
                  useViewStore.getState().setMeasuring(!measuring);
                }}
              >
                Measure
              </ToolButton>
              {hasLayout && (
                <ToolButton
                  active={before}
                  onClick={() => useViewStore.getState().setBefore(!before)}
                >
                  Before
                </ToolButton>
              )}
            </>
          )}
          {!flat && !land && (
            <ToolButton active={flip} onClick={() => setScene({ flip: !flip })}>
              Flip upright
            </ToolButton>
          )}
          {!flat && !land && (
            <ToolButton active={showCube} onClick={() => setShowCube((v) => !v)}>
              Test cube
            </ToolButton>
          )}
        </div>
      )}

      {measuring && landStatus?.kind === "ready" && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2">
          <MeasurePanel />
        </div>
      )}
      {before && !measuring && (
        <div className="absolute top-14 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded bg-black/65 px-3 py-1.5 text-sm text-white shadow backdrop-blur">
          <span>Before: the land as the elevation data has it, without the layout</span>
          <button
            type="button"
            onClick={takeSwipe}
            className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
          >
            Swipe to compare
          </button>
          <button
            type="button"
            onClick={() => useViewStore.getState().setBefore(false)}
            className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
          >
            Show the design
          </button>
        </div>
      )}
      {swipe && (
        <BeforeAfterSwipe
          before={swipe.before}
          after={swipe.after}
          onClose={() => setSwipe(null)}
        />
      )}
      {walkingId && (
        <div className="absolute bottom-24 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded bg-black/60 px-3 py-1.5 text-sm text-white shadow backdrop-blur">
          <span>
            Walking inside · drag to look, <b>WASD</b> or arrows to walk, <b>Shift</b> to hurry
          </span>
          <button
            type="button"
            onClick={() => useLayoutStore.getState().walk(null)}
            className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
          >
            Leave (Esc)
          </button>
        </div>
      )}
      {status.kind === "ready" && realistic && !designingId && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-md:inset-x-3 max-md:translate-x-0">
          <SunStudy
            lat={sun.lat}
            lon={sun.lon}
            hour={hour}
            onHour={setHour}
            days={studyDayList}
            dayId={studyDay}
            onDay={setStudyDay}
            pathOn={sunPathOn}
            onPath={setSunPathOn}
            hoursOn={
              land && landStatus?.kind === "ready" && landStatus.source === "usgs"
                ? sunHoursOn
                : null
            }
            onHours={() => toggleOverlay("sun")}
          />
        </div>
      )}
      {status.kind === "ready" && (
        <div className="absolute right-3 bottom-3 rounded bg-black/50 px-2 py-1 font-mono text-[11px] text-white/80 tabular-nums">
          {stats.splats > 0 && `${stats.splats.toLocaleString()} splats · `}
          {stats.fps} fps
        </div>
      )}
      {status.kind === "ready" && (
        <div className="absolute bottom-3 left-3 max-w-[calc(50%-17rem)] rounded bg-black/50 px-2 py-1 text-[11px] text-white/80 max-md:hidden">
          {land
            ? landStatus?.kind === "ready" && landStatus.source === "google"
              ? "Real land · Google Photorealistic 3D Tiles"
              : "Real land · USGS aerial photo on USGS elevation, 1 unit = 1 m"
            : flat
              ? "Sandbox · flat sample plot, 1 unit = 1 m"
              : "Splat scan · approximate geometry, not measurement-grade"}
          {mode === "fly" && " · Fly: WASD to move, drag to look, Q/E roll, Shift faster"}
        </div>
      )}

      {status.kind === "ready" && editable && designingId && (
        <div className="absolute top-3 right-3 bottom-3">
          <DesignerPanel key={designingId} blockId={designingId} />
        </div>
      )}
      {status.kind === "ready" && editable && !designingId && !walkingId && (
        <>
          <div className="absolute top-14 bottom-24 left-3 flex flex-col gap-2 overflow-y-auto max-md:hidden">
            <BlockPalette />
            {land && landStatus?.kind === "ready" && <LandPalette />}
            {!land && !flat && source && <ScanPalette />}
          </div>
          <div className="absolute top-3 right-3 max-h-[calc(100%-4rem)] overflow-y-auto max-md:hidden">
            <LayoutPanel />
          </div>
          <div className="absolute top-14 left-3 rounded bg-black/55 px-2.5 py-1 text-[11px] text-white/80 md:hidden">
            Viewing only on a phone: lay out buildings on a larger screen.
          </div>
        </>
      )}
      {status.kind === "ready" && !editable && (
        <div className="absolute top-3 right-3 max-w-64 rounded bg-black/55 px-3 py-2 text-xs text-white/80">
          {readOnlyHint}
        </div>
      )}

      {(slope ||
        buildableOn ||
        terrainKey ||
        defensible ||
        sunHoursKey ||
        viewKey ||
        (soilOn && soilResult) ||
        septicOn ||
        houseOn ||
        pondOn ||
        (windOn && wind?.value)) &&
        !designingId &&
        !walkingId && (
          <div className="absolute top-14 left-56 flex flex-col gap-2 max-md:top-24 max-md:left-3">
            {slope && (
              <SlopeLegend breakdown={slope.breakdown} parcel={!!boundary} source={slope.source} />
            )}
            {buildableOn && (
              <BuildableKey
                state={
                  buildableResult
                    ? { status: "done", result: buildableResult.result }
                    : { status: "loading" }
                }
                settings={buildableSettings}
                onSettings={setBuildableSettings}
                coverage={coverage(blocks, landEdits)}
                parcel={!!boundary}
                sources={[
                  buildableResult?.source ?? "Land elevation",
                  constraintsData && constraintsData !== "error"
                    ? `${constraintsData.flood.source}; ${constraintsData.wetlands.source}`
                    : "FEMA NFHL; USFWS NWI",
                ]}
              />
            )}
            {terrainKey && <TerrainKey {...terrainKey} />}
            {defensible && (
              <DefensibleKey
                counts={defensible.counts}
                buildings={defensible.buildings}
                treeSource={defensible.treeSource}
                fire={defensible.fire}
                onThin={editable ? thinAround : undefined}
                burnProbability={burnProbability}
              />
            )}
            {viewKey && <ViewKey state={viewKey} />}
            {windOn && wind?.value && <WindKey wind={wind.value} source={wind.source} />}
            {pondOn && (
              <PondKey
                state={
                  ponds
                    ? { status: "done", basins: ponds.basins, dams: ponds.dams }
                    : { status: "computing" }
                }
                damHeight={damHeight}
                onDamHeight={setDamHeight}
                soils={pondSoils}
                source={ponds?.source ?? "the land's elevation"}
              />
            )}
            {houseOn && (
              <HouseKey
                state={
                  houseResult
                    ? { status: "done", siting: houseResult.siting }
                    : !soilResult || soilResult.status === "loading"
                      ? { status: "loading", what: "the soil survey" }
                      : !constraintsData
                        ? { status: "loading", what: "the flood and wetland maps" }
                        : !roadsData
                          ? { status: "loading", what: "the roads" }
                          : { status: "computing" }
                }
                parcel={!!boundary}
                kind={siteKind}
                onKind={(k) => {
                  setSiteKind(k);
                  setHouseChoice(0);
                }}
                houseLabel={
                  sitedBlock
                    ? `the selected ${(sitedBlock.plan?.name ?? KINDS[siteKind].label).toLowerCase()}`
                    : siteKind === "house"
                      ? "a 10 × 8 m house"
                      : siteKind === "prefab"
                        ? `a ${prefab.wFt} × ${prefab.lFt} ft ${prefab.label.toLowerCase()}`
                        : siteKind === "well"
                          ? "a well"
                          : `a ${BLOCK_CATALOG[siteKind].label.toLowerCase()} (${BLOCK_CATALOG[siteKind].size})`
                }
                chosen={houseChoice}
                onChoose={setHouseChoice}
                onPlace={editable ? placeHouseHere : undefined}
                placeLabel={
                  sitedBlock
                    ? "Move it here"
                    : siteKind === "prefab"
                      ? "Place the prefab here"
                      : `Place a ${BLOCK_CATALOG[siteKind].label.toLowerCase()} here`
                }
                sources={houseResult?.sources ?? []}
                prefab={prefab}
                onPrefab={setPrefab}
                zoningNote={siteKind === "prefab" ? prefabZoning : null}
              />
            )}
            {septicOn && (
              <SepticKey
                state={
                  soilResult?.status === "error"
                    ? soilResult
                    : soilResult?.status !== "done"
                      ? { status: "loading" }
                      : siting
                        ? { status: "done", siting }
                        : { status: "computing" }
                }
                parcel={!!boundary}
                onPlace={editable ? placeSepticHere : undefined}
                placement={septicPlan}
                onPlaceAnyway={
                  editable && septicPlan?.kind === "uphill"
                    ? () => {
                        putSeptic(septicPlan.placement);
                        setSepticPlan(null);
                      }
                    : undefined
                }
                placeLabel={
                  blocks.some((b) => b.type === "septic")
                    ? "Move the septic field here"
                    : "Place a septic system here"
                }
              />
            )}
            {soilOn && soilResult && (
              <SoilKey
                state={soilResult}
                theme={soilTheme}
                onTheme={(t) => useSoilStore.getState().setTheme(t)}
              />
            )}
            {sunHoursKey && (
              <SunHoursKey
                state={sunHoursKey}
                dayLabel={studyDayList.find((d) => d.id === studyDay)?.label ?? "Today"}
                radius={SUN_HOURS_RADIUS}
              />
            )}
          </div>
        )}

      {land && landStatus?.kind === "ready" && landStatus.key === landKey && (
        <>
          {/* Left of the sun-study dock (about 41rem wide, centred) on wide screens; above it on
              narrower ones, so the two never overlap. */}
          <div
            className={`pointer-events-none absolute left-3 rounded bg-black/50 px-2 py-1 text-[11px] leading-snug text-white/75 max-md:hidden ${
              realistic && !designingId
                ? "bottom-32 max-w-[28rem] xl:bottom-10 xl:max-w-[min(28rem,calc(50%-22rem))]"
                : "bottom-10 max-w-[28rem]"
            }`}
          >
            {mergeCredits(landStatus.credits).join(" · ")}
            {landStatus.note && <div className="text-white/55">{landStatus.note}</div>}
          </div>
          <details className="absolute top-24 right-3 left-3 rounded bg-black/55 px-2 py-1 text-[11px] leading-snug text-white/80 md:hidden">
            <summary className="cursor-pointer">Sources and credits</summary>
            <div className="mt-1">{mergeCredits(landStatus.credits).join(" · ")}</div>
            {landStatus.note && <div className="mt-1 text-white/55">{landStatus.note}</div>}
          </details>
        </>
      )}

      {status.kind === "loading" && land && (
        <Centered>
          <div className="space-y-1">
            <div className="text-sm">
              {land.provider === "google"
                ? "Streaming Google 3D tiles…"
                : "Fetching the land: aerial photo and elevation (first visit can take ~15 s)…"}
            </div>
          </div>
        </Centered>
      )}
      {status.kind === "loading" && !land && <ProgressOverlay progress={status.progress} />}
      {status.kind === "empty" && (
        <Centered>No scan for this view yet. Pick a splat or open a local file.</Centered>
      )}
      {status.kind === "error" && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-md space-y-2 rounded-lg bg-black/70 px-4 py-3 text-sm text-white">
            <p>
              {status.land
                ? "Couldn't load the land (elevation and aerial photo) this time."
                : "Couldn't load the scan."}{" "}
              <span className="text-white/70">{status.message}</span>
            </p>
            {status.land && (
              <p className="text-white/70">
                A first visit to a new place can take a minute while the land is fetched.
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded bg-white px-3 py-1 text-[#0f1512]"
            >
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Ground estimate + extents of the loaded splat, for block placement and the panel sliders. */
/** Wait for n animation frames, so React's effects and the viewer have drawn the change. */
function frames(n: number): Promise<void> {
  return new Promise((done) => {
    const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
    step(n);
  });
}

function measureScene(viewer: Viewer) {
  const stats = viewer.splatStats();
  if (!stats) return;
  const { ground, yMin, yMax } = estimateGround(stats.sample);
  const spread = Math.max(stats.p90.x - stats.p10.x, stats.p90.z - stats.p10.z);
  useLayoutStore.getState().setInfo({ groundEstimate: ground, yMin, yMax, spread });
}

function ProgressOverlay({ progress }: { progress: LoadProgress | null }) {
  const pct = progress?.total ? Math.round((progress.loaded / progress.total) * 100) : null;
  const mb = progress ? (progress.loaded / 1e6).toFixed(1) : "0.0";
  return (
    <Centered>
      <div className="w-64 space-y-2">
        <div className="text-sm">Loading splat… {pct !== null ? `${pct}%` : `${mb} MB`}</div>
        <div className="h-1.5 overflow-hidden rounded bg-white/15">
          <div
            className={`h-full bg-[#7cc2aa] ${pct === null ? "w-1/3 animate-pulse" : ""}`}
            style={pct !== null ? { width: `${pct}%` } : undefined}
          />
        </div>
      </div>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center text-white/80">
      {children}
    </div>
  );
}

export function ToolButton({
  active,
  onClick,
  children,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded px-2.5 py-1 shadow-sm backdrop-blur transition disabled:opacity-40 ${
        active ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-black/55 text-white hover:bg-black/70"
      }`}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex overflow-hidden rounded bg-black/55 shadow-sm backdrop-blur">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`px-2.5 py-1 ${v === value ? "bg-[#7cc2aa] text-[#0f1512]" : "text-white hover:bg-black/40"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
