import { improvements } from "../building/improvements";
import { computeSystems } from "../building/systems";
import { annualRainfall, type SolarYield } from "../building/siteInputs";
import { siteEarthworks } from "../terrain/balance";
import { ZoningPanel } from "./ZoningPanel";
import { useZoningChecks } from "./useZoningChecks";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, apiUrl } from "../api/client";
import type { Block, Solar, Sourced } from "../api/types";
import { BLOCK_CATALOG, BLOCK_TYPES, PLACEABLE_TYPES } from "../scene/blocks";
import { groundY, useLayoutStore } from "../store/layout";
import { SystemsPanel } from "./SystemsPanel";
import { padEarthworks } from "../building/earthworks";
import { useGroundStore } from "../store/ground";
import { setbackChecks } from "../building/setbacks";
import { useActiveSite, useSiteStore } from "../store/site";
import { fromLandFrame, toLandFrame } from "../parcel/geometry";
import { useSoilMap, useSoilStore } from "../store/soils";
import { unitAt } from "../soils/lookup";
import { soilClass } from "../soils/classes";
import { download, layoutExport } from "../scene/export";
import { layoutGeoJson } from "../parcel/geojson";
import { builderPackage } from "../building/builderPackage";
import { siteToDxf } from "../building/dxf";
import { allRooms, outsideSize, validatePlan } from "../building/plan";
import { solarText, solarYieldOf } from "../building/siteInputs";
import { encodeBuild, landLayoutToBuild } from "../share/build";
import { EditPanel } from "./LandTools";
import { SiteEditor } from "./SiteEditor";
import { ExistingPanel, StructurePanel } from "./ExistingTools";
import { ScanRemovalPanel } from "./ScanTools";
import { LotsPanel } from "./LotsPanel";
import { VersionsPanel } from "./VersionsPanel";
import { EarthworksPanel } from "./EarthworksPanel";
import { StormwaterPanel } from "./StormwaterPanel";
import { GardenWaterPanel } from "./GardenWaterPanel";
import { PlantingPanel } from "./PlantingPanel";
import { FoodPanel } from "./FoodPanel";
import { StaplesPanel } from "./StaplesPanel";
import { TrenchesPanel } from "./TrenchesPanel";
import { PhaseSelect, PhasesPanel } from "./PhasesPanel";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Left: the blocks you can drop onto the scan. */
export function BlockPalette() {
  const placing = useLayoutStore((s) => s.placing);
  const startPlacing = useLayoutStore((s) => s.startPlacing);
  return (
    <div className="w-44 space-y-1 rounded bg-black/55 p-2 text-sm text-white shadow backdrop-blur">
      <div className="px-1 pb-1 font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Haven blocks
      </div>
      {PLACEABLE_TYPES.map((type) => (
        <button
          key={type}
          type="button"
          onClick={() => startPlacing(placing === type ? null : type)}
          className={`block w-full rounded px-2 py-1 text-left ${
            placing === type ? "bg-[#7cc2aa] text-[#0f1512]" : "hover:bg-white/10"
          }`}
        >
          <div>{BLOCK_CATALOG[type].label}</div>
          <div
            className={`text-[11px] ${placing === type ? "text-[#0f1512]/70" : "text-white/50"}`}
          >
            {BLOCK_CATALOG[type].size}
          </div>
        </button>
      ))}
      <p className="px-1 pt-1 text-[11px] leading-snug text-white/60">
        {placing
          ? "Click the ground to place. Esc cancels."
          : "Pick a block, then click the ground. Drag a block to move it."}
      </p>
    </div>
  );
}

/** Right: tally, solar estimate, selection tools, ground + scale, save. */
export function LayoutPanel() {
  const s = useLayoutStore();
  const selected = s.blocks.find((b) => b.id === s.selectedId) ?? null;
  // Picking a block brings its tools into view, however far down the panel was scrolled.
  const selectedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (s.selectedId) selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [s.selectedId]);

  const counts = BLOCK_TYPES.map((t) => [t, s.blocks.filter((b) => b.type === t).length] as const)
    .filter(([, n]) => n > 0)
    .map(
      ([t, n]) =>
        `${n} ${n === 1 ? BLOCK_CATALOG[t].label.toLowerCase() : BLOCK_CATALOG[t].plural}`,
    );
  const kw = s.blocks
    .filter((b) => b.type === "solar_row")
    .reduce((sum, b) => sum + (b.kw ?? 0), 0);
  const answer = useSolarEstimate(s.siteId, kw);
  const solar = answer;
  const yieldNow = solarYieldOf(kw, answer, !!s.siteId);

  const ground = groundY(s);
  const info = s.info;

  return (
    <div className="w-72 space-y-3 rounded bg-black/60 p-3 text-sm text-white shadow backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Layout</div>
        <div className="ml-auto flex gap-1">
          <button
            type="button"
            disabled={!s.past.length}
            onClick={() => s.undo()}
            className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20 disabled:opacity-40"
            title="Undo (Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!s.future.length}
            onClick={() => s.redo()}
            className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20 disabled:opacity-40"
            title="Redo (Ctrl+Y)"
          >
            Redo
          </button>
        </div>
        <button
          type="button"
          disabled={!s.dirty || s.status === "saving"}
          onClick={() => s.save()}
          className="rounded bg-[#7cc2aa] px-3 py-0.5 text-[#0f1512] disabled:opacity-40"
        >
          {s.status === "saving" ? "Saving…" : s.dirty ? "Save layout" : "Saved"}
        </button>
      </div>
      {s.error && <p className="text-xs text-red-300">{s.error}</p>}

      <SiteEditor />

      <StructurePanel />
      <ScanRemovalPanel />
      <LotsPanel />

      {s.selectedEditId && <EditPanel />}

      {/* The selected block's tools come first, above the layout-wide systems and checks. */}
      {selected && (
        <div ref={selectedRef} className="scroll-mt-3 space-y-2 rounded bg-white/5 p-2">
          <div className="flex items-baseline justify-between">
            <span className="font-medium">{BLOCK_CATALOG[selected.type].label}</span>
            <span className="text-[11px] text-white/50">{blockSize(selected)}</span>
          </div>
          <div className="flex gap-1">
            {(["rotate", "scale"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => s.setGizmo(m)}
                className={`flex-1 rounded px-2 py-0.5 capitalize ${
                  s.gizmo === m ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"
                }`}
              >
                {m}
              </button>
            ))}
            <button
              type="button"
              onClick={() => s.remove(selected.id)}
              className="rounded bg-white/10 px-2 py-0.5 hover:bg-red-500/60"
              title="Delete (Del)"
            >
              Delete
            </button>
          </div>
          {selected.plan && (
            <button
              type="button"
              onClick={() => s.design(selected.id)}
              className="w-full rounded bg-[#7cc2aa] px-2 py-1 text-[#0f1512]"
            >
              Design this building
            </button>
          )}
          {selected.plan && (
            <button
              type="button"
              onClick={() => s.walk(selected.id)}
              className="w-full rounded bg-white/15 px-2 py-1 hover:bg-white/25"
              title="Stand inside at eye height and walk through the rooms"
            >
              Walk inside
            </button>
          )}
          {selected.existing && <ExistingPanel block={selected} />}
          {selected.plan && <Earthworks block={selected} />}
          {selected.plan && <PadSoil block={selected} />}
          {selected.type === "solar_row" && (
            <label className="flex items-center justify-between gap-2 text-xs">
              <span className="text-white/70">Capacity (kW DC)</span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={selected.kw ?? 0}
                onChange={(e) => s.update(selected.id, { kw: Math.max(0, Number(e.target.value)) })}
                className="w-20 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
              />
            </label>
          )}
          <PhaseSelect
            value={selected.phase}
            onChange={(phase) => s.update(selected.id, { phase })}
          />
          <div className="text-[11px] text-white/50">
            {fmt((selected.rotation_y * 180) / Math.PI)}° · scale {fmt(selected.scale, 2)}×
          </div>
        </div>
      )}

      <div>
        <div>{counts.length ? counts.join(" · ") : "No blocks yet"}</div>
        {kw > 0 && (
          <div className="mt-0.5 text-white/80">
            {fmt(kw, kw % 1 ? 1 : 0)} kW solar
            {yieldNow.state === "known" ? (
              <> · ≈ {solarText(yieldNow, (n) => fmt(n))}</>
            ) : (
              <span className="text-white/50"> · yield {solarText(yieldNow, (n) => fmt(n))}</span>
            )}
          </div>
        )}
        {kw > 0 && !s.siteId && (
          <div className="mt-0.5 text-[11px] leading-snug text-white/50">
            Sandbox has no location, so there's no yield estimate.
          </div>
        )}
        {kw > 0 && solar.state === "done" && (
          <div className="mt-0.5 text-[11px] leading-snug text-white/50">
            {solar.data.source}
            {solar.data.value ? "" : `: ${solar.data.note ?? ""}`}
          </div>
        )}
      </div>

      {s.siteId && <ImprovePanel solar={yieldNow} />}

      {s.siteId && <SystemsPanel blocks={s.blocks} solar={yieldNow} />}

      <Setbacks />

      {s.siteId && <ZoningPanel />}

      <EarthworksPanel />

      <PhasesPanel />

      <StormwaterPanel />

      {s.siteId && <GardenWaterPanel />}
      {s.siteId && <FoodPanel />}
      {s.siteId && <StaplesPanel />}
      {s.siteId && <PlantingPanel />}

      <TrenchesPanel />

      {info && !info.terrain && (
        <div className="space-y-2 border-t border-white/10 pt-2 text-xs">
          <label className="block space-y-1">
            <div className="flex justify-between text-white/70">
              <span>Ground height</span>
              <span>
                {s.scene.ground_y == null ? "auto" : "manual"} ·{" "}
                <button
                  type="button"
                  className="underline decoration-white/30"
                  onClick={() => s.setScene({ ground_y: null })}
                >
                  reset
                </button>
              </span>
            </div>
            <input
              type="range"
              min={info.yMin}
              max={info.yMax}
              step={(info.yMax - info.yMin) / 400 || 0.01}
              value={ground}
              onChange={(e) => s.setScene({ ground_y: Number(e.target.value) })}
              className="w-full accent-[#7cc2aa]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-white/70">
              <span>Block scale</span>
              <span>1 m = {fmt(s.scene.units_per_m, s.scene.units_per_m < 1 ? 3 : 2)} units</span>
            </div>
            <input
              type="range"
              min={-2}
              max={2}
              step={0.01}
              value={Math.log10(s.scene.units_per_m)}
              onChange={(e) => s.setScene({ units_per_m: 10 ** Number(e.target.value) })}
              className="w-full accent-[#7cc2aa]"
            />
          </label>
          <p className="text-[11px] leading-snug text-white/50">
            Block sizes are nominal. Splat scale is approximate and not measurement-grade: set the
            scale until a cabin looks right next to something of known size.
          </p>
        </div>
      )}

      <VersionsPanel />

      {s.blocks.length > 0 && <ExportButton />}
    </div>
  );
}

/** Download the placed blocks as a .glb (buildings with rooms and furniture, props, trees). */
function ExportButton() {
  const [state, setState] = useState<"idle" | "working" | string>("idle");
  const blocked = useInvalidPlans();
  const run = async () => {
    const make = layoutExport();
    if (!make) return;
    setState("working");
    try {
      const blob = await make();
      download(blob, "havenland-layout.glb");
      setState("idle");
    } catch (err) {
      setState(`Export failed: ${String(err)}`);
    }
  };
  return (
    <div className="border-t border-white/10 pt-2">
      <button
        type="button"
        disabled={state === "working" || !!blocked}
        onClick={run}
        className="w-full rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20 disabled:opacity-50"
        title={
          blocked ??
          "A binary glTF in metres, y up, for Blender, SketchUp (with an importer) or any glTF viewer. The land isn't included."
        }
      >
        {state === "working" ? "Exporting…" : "Export 3D model (.glb)"}
      </button>
      <SitePlanButton blocked={blocked} />
      <GeoJsonButton />
      <BuilderPackageButton />
      <ShareLandButton />
      {blocked && <p className="mt-1 text-[11px] text-amber-200">{blocked}</p>}
      {state !== "idle" && state !== "working" && (
        <p className="mt-1 text-[11px] text-red-300">{state}</p>
      )}
    </div>
  );
}

/** Everything a builder needs to price the job, in one zip (building/builderPackage.ts). */
function BuilderPackageButton() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const owner = useLayoutStore((s) => s.owner);
  const base = useGroundStore((s) => s.base);
  const site = useActiveSite();
  const elevation = useSiteStore((st) => {
    const f = st.fields.elevation_m;
    return st.target?.siteId === site?.id && f?.status === "done" ? (f.data.value ?? null) : null;
  });
  const [busy, setBusy] = useState(false);
  if (owner?.kind !== "site" || owner.frame !== "land" || !site) return null;
  const run = async () => {
    setBusy(true);
    try {
      // The notes' photos travel with the package.
      const photos: Record<string, Uint8Array> = {};
      for (const e of edits) {
        if (e.type !== "note" || !e.photo) continue;
        const r = await fetch(apiUrl(e.photo)).catch(() => null);
        if (r?.ok) photos[e.photo] = new Uint8Array(await r.arrayBuffer());
      }
      const zip = builderPackage({
        site: {
          id: site.id,
          name: site.name,
          lat: site.lat,
          lon: site.lon,
          boundary: site.boundary ?? null,
          parcelId: site.parcel_source?.parcel_id ?? null,
          county: site.parcel_source?.county ?? null,
          state: site.parcel_source?.state || null,
          acresAssessor: site.parcel_source?.acres_assessor ?? null,
          acresMapped: site.parcel?.acres ?? null,
          elevationM: elevation,
        },
        blocks,
        edits,
        base,
        origin: window.location.origin,
        photos,
      });
      download(
        new Blob([zip.slice().buffer as ArrayBuffer], { type: "application/zip" }),
        `${site.name.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "")}-builder-package.zip`,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      className="mt-1.5 w-full rounded bg-[#7cc2aa] px-2 py-1 text-xs text-[#0f1512] hover:bg-[#9ad6c1] disabled:opacity-50"
      title="One zip for a builder to price the job: bill of materials, earthworks, DXF and IFC drawings, GeoJSON, your notes and photos, and links to the land report and drawing set"
    >
      {busy ? "Packing…" : "Builder package (.zip)"}
    </button>
  );
}

/** The land layout as GeoJSON, for GIS: parcel, footprints, septic, blocks, land edits, notes. */
function GeoJsonButton() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  if (owner?.kind !== "site" || owner.frame !== "land" || !site) return null;
  const run = () => {
    const gj = layoutGeoJson({
      lat: site.lat,
      lon: site.lon,
      name: site.name,
      boundary: site.boundary ?? null,
      blocks,
      edits,
    });
    download(
      new Blob([JSON.stringify(gj)], { type: "application/geo+json" }),
      "havenland-layout.geojson",
    );
  };
  return (
    <button
      type="button"
      onClick={run}
      className="mt-1.5 w-full rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
      title="For GIS (QGIS, ArcGIS; Google Earth by conversion): the parcel, building and block footprints, septic tank and field, land edits and notes, in longitude and latitude"
    >
      Export for GIS (.geojson)
    </button>
  );
}

/** The site plan as DXF: buildings with their floor plans, well, septic, tanks, solar, parcel. */
function SitePlanButton({ blocked }: { blocked: string | null }) {
  const blocks = useLayoutStore((s) => s.blocks);
  const owner = useLayoutStore((s) => s.owner);
  const site = useActiveSite();
  // Only the land layout is in metres around the site point; a scan layout is in splat units.
  if (owner?.kind !== "site" || owner.frame !== "land" || !site) return null;
  const run = () => {
    const ring = site.boundary?.map((p) => toLandFrame(p, site.lat, site.lon)) ?? null;
    const dxf = siteToDxf(blocks, ring, site.name);
    download(new Blob([dxf], { type: "image/vnd.dxf" }), "havenland-site-plan.dxf");
  };
  return (
    <button
      type="button"
      disabled={!!blocked}
      onClick={run}
      className="mt-1.5 w-full rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20 disabled:opacity-50"
      title={
        blocked ??
        "For CAD: every building's floor plan where it stands, the well, septic, tanks, solar and the parcel line, in metres from the site point, north up"
      }
    >
      Export site plan (.dxf)
    </button>
  );
}

/**
 * Share a land layout's buildings as a link: the recipient opens them as a sandbox remix on
 * the flat plot, labelled as such. Only the blocks travel (recentred), never the site.
 */
function ShareLandButton() {
  const blocks = useLayoutStore((s) => s.blocks);
  const owner = useLayoutStore((s) => s.owner);
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (owner?.kind !== "site" || owner.frame !== "land") return null;
  const share = async () => {
    setError(null);
    try {
      const saved = await api.listVersions(owner).catch(() => []);
      const data = await encodeBuild(
        landLayoutToBuild(
          blocks,
          saved.map((v) => ({ name: v.name, blocks: v.layout.blocks })),
        ),
      );
      const url = `${window.location.origin}/app#build=${data}`;
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        // No clipboard access: the link is shown to copy by hand.
      }
      setLink({ url, copied });
    } catch (err) {
      setError(String(err));
    }
  };
  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => void share()}
        className="w-full rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
        title="A link holding these buildings (as on screen), for anyone to open as a sandbox remix. The land, parcel, location and site data stay here. Nothing is uploaded."
      >
        Share the buildings (link)
      </button>
      {link && (
        <div className="mt-1 space-y-1 text-[11px] leading-snug text-white/60">
          <div>
            {link.copied ? "Link copied." : "Copy this link."} It opens as a sandbox remix of the
            buildings only: no land, location or site data.
          </div>
          <input
            readOnly
            value={link.url}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white"
          />
        </div>
      )}
      {error && <p className="mt-1 text-[11px] text-red-300">{error}</p>}
    </div>
  );
}

/** Why exports are off: a building whose plan doesn't pass the plan checks (or null). */
function useInvalidPlans(): string | null {
  const blocks = useLayoutStore((s) => s.blocks);
  const bad = blocks.filter((b) => b.plan && validatePlan(b.plan).length);
  if (!bad.length) return null;
  return `Exports are off until ${bad.map((b) => b.plan!.name).join(", ")} ${bad.length > 1 ? "pass" : "passes"} the plan checks: open ${bad.length > 1 ? "them" : "it"} in the designer to see what to fix.`;
}

type SolarState =
  { state: "idle" } | { state: "loading" } | { state: "done"; data: Sourced<Solar> };

/** PVWatts for the placed capacity, debounced while kW is being edited. */
function useSolarEstimate(siteId: string | null, kw: number): SolarState {
  const [result, setResult] = useState<{ key: string; data: Sourced<Solar> } | null>(null);
  const key = `${siteId}|${kw}`;
  useEffect(() => {
    if (!siteId || kw <= 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .solar(siteId, kw)
        .then((data) => !cancelled && setResult({ key, data }))
        .catch(
          (err: unknown) =>
            !cancelled &&
            setResult({
              key,
              data: { value: null, source: "NREL PVWatts v8", retrieved_at: "", note: String(err) },
            }),
        );
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [siteId, kw, key]);
  if (!siteId || kw <= 0) return { state: "idle" };
  return result?.key === key ? { state: "done", data: result.data } : { state: "loading" };
}

/** What levelling the selected building's footprint would take, from the land's heights. */
function Earthworks({ block }: { block: Block }) {
  const heightAt = useGroundStore((s) => s.heightAt);
  const source = useGroundStore((s) => s.source);
  const plan = block.plan;
  const e = useMemo(
    () =>
      heightAt && plan
        ? padEarthworks(
            heightAt,
            block.position[0],
            block.position[2],
            block.rotation_y,
            plan.width,
            plan.depth,
          )
        : null,
    [heightAt, plan, block.position, block.rotation_y],
  );
  if (!heightAt || !plan) return null;
  if (!e) {
    return (
      <p className="text-[11px] text-white/60">
        Earthworks unknown: part of the pad is off the detailed land.
      </p>
    );
  }
  const m3 = (v: number) =>
    `${fmt(v, v < 10 ? 1 : 0)} m³ (${fmt(v * 1.30795, v < 10 ? 1 : 0)} yd³)`;
  return (
    <div className="space-y-1 rounded bg-white/5 p-2 text-[11px] leading-snug">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Ground</div>
      {e.reliefM < 0.15 ? (
        <p>Nearly level: the ground varies {fmt(e.reliefM * 100)} cm across the pad.</p>
      ) : (
        <>
          <p>
            The ground falls <b>{fmt(e.reliefM, 1)} m</b> across the pad ({fmt(e.areaM2)} m²,
            footprint plus 1.5 m).
          </p>
          <p>
            <span className="text-white/60">Level pad:</span> about {m3(e.cutM3)} cut and{" "}
            {m3(e.fillM3)} fill, balanced (deepest cut {fmt(e.maxCutM, 1)} m, fill{" "}
            {fmt(e.maxFillM, 1)} m).
          </p>
          <p>
            <span className="text-white/60">Or raised:</span> stem walls or piers up to{" "}
            {fmt(e.reliefM, 1)} m tall, no digging.
          </p>
        </>
      )}
      <p className="text-[11px] text-white/45">
        From {source ?? "the land's elevation"}. Not a survey; topsoil stripping and soil swell
        aren&apos;t counted.
      </p>
    </div>
  );
}

/** The soil under a building (on real land): its map unit and NRCS's rating for a house. */
function PadSoil({ block }: { block: Block }) {
  const heightAt = useGroundStore((s) => s.heightAt);
  const site = useActiveSite();
  const map = useSoilMap();
  const failed = useSoilStore((s) => s.result?.status === "error");
  useEffect(() => {
    if (heightAt && site)
      void useSoilStore.getState().loadFor(site.lat, site.lon, site.id, site.boundary);
  }, [heightAt, site]);
  if (!heightAt || !site) return null;
  const unit = map
    ? unitAt(map, fromLandFrame(block.position[0], block.position[2], site.lat, site.lon))
    : null;
  const house = unit?.ratings.dwelling;
  return (
    <div className="space-y-1 rounded bg-white/5 p-2 text-[11px] leading-snug">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Soil</div>
      {!map ? (
        <p className="text-white/60">
          {failed ? "Soil survey unavailable." : "Loading the soil survey…"}
        </p>
      ) : !unit ? (
        <p className="text-white/60">No soil survey polygon here.</p>
      ) : (
        <>
          <p>
            <b>{unit.component ?? "unknown"}</b> ({unit.symbol}),{" "}
            {unit.drainage?.toLowerCase() ?? "drainage unknown"}
          </p>
          <p className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: soilClass(unit, "dwelling").color }}
            />
            <span>
              For a house without a basement: <b>{house?.rating?.toLowerCase() ?? "not rated"}</b>
              {house?.reasons.length ? ` (${house.reasons.join(", ").toLowerCase()})` : ""}
            </span>
          </p>
          <p className="text-[11px] text-white/45">
            NRCS rating for the map unit&apos;s main soil (SSURGO). A geotechnical report decides
            footings.
          </p>
        </>
      )}
    </div>
  );
}

const MARK = {
  pass: ["✓", "text-[#7cd3a8]"],
  watch: ["!", "text-[#f0c35a]"],
  fail: ["✕", "text-[#ff8a75]"],
} as const;

/** Well and septic setbacks for the layout, against buildings, each other and the parcel. */
/** Improve this place: what the layout still needs, and what its checks say to fix, in order. */
function ImprovePanel({ solar }: { solar: SolarYield }) {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const base = useGroundStore((s) => s.base);
  const fields = useSiteStore((s) => s.fields);
  const setbacks = useSetbackChecks();
  const { checks: zoning } = useZoningChecks();
  const [open, setOpen] = useState(true);
  const list = useMemo(() => {
    const growing = fields.growing?.status === "done" ? fields.growing.data : undefined;
    const climate = fields.climate_10yr?.status === "done" ? fields.climate_10yr.data : undefined;
    const systems = computeSystems({
      blocks,
      precipMmYear: annualRainfall(growing, climate).mmYear,
      solarKwhYear: solar.state === "known" ? solar.annualKwh : null,
    });
    const bareM2 = base && edits.length ? siteEarthworks(base, edits).bareM2 : null;
    return improvements({ blocks, edits, systems, setbacks, zoning, bareM2 });
  }, [blocks, edits, base, fields, solar, setbacks, zoning]);
  const tone = { needed: "#f0806f", recommended: "#f0c27a", consider: "#9ad6c1" } as const;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-[11px] leading-snug">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-baseline justify-between">
        <span className="font-mono tracking-widest text-white/60 uppercase">Improve this place</span>
        <span className="text-white/60">{list.length ? `${list.length} to do` : "nothing flagged"} {open ? "▴" : "▾"}</span>
      </button>
      {open && list.length > 0 && (
        <ol className="space-y-1.5">
          {list.map((i) => (
            <li key={i.id} className="flex gap-1.5">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: tone[i.level] }} title={i.level} />
              <span>
                <b>{i.title}</b>
                <span className="text-white/45"> · {i.level}</span>
                <span className="block text-white/70">{i.why}</span>
                <span className="block text-[#cfe6dc]">{i.how}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {open && (
        <p className="text-white/40">From the layout&apos;s own checks; nothing here is priced. The builder package carries the quantities.</p>
      )}
    </div>
  );
} // prettier-ignore

/** The well and septic setback checks for the layout (shared with Improve this place). */
function useSetbackChecks() {
  const blocks = useLayoutStore((s) => s.blocks);
  const heightAt = useGroundStore((s) => s.heightAt);
  const site = useActiveSite();
  const map = useSoilMap();
  const hasSeptic = blocks.some((b) => b.type === "septic");
  // The drain field's soil comes from the soil survey's map units under it (real land only).
  useEffect(() => {
    if (heightAt && site && hasSeptic)
      void useSoilStore.getState().loadFor(site.lat, site.lon, site.id, site.boundary);
  }, [heightAt, site, hasSeptic]);
  const checks = useMemo(() => {
    if (!blocks.some((b) => b.type === "well" || b.type === "septic")) return null;
    // On real land the layout is in metres around the site point, like the parcel.
    const boundary =
      heightAt && site?.boundary
        ? site.boundary.map((p) => toLandFrame(p, site.lat, site.lon))
        : null;
    const soilAt =
      heightAt && site && map
        ? (x: number, z: number) => unitAt(map, fromLandFrame(x, z, site.lat, site.lon))
        : null;
    return setbackChecks({ blocks, boundary, heightAt, soilAt });
  }, [blocks, heightAt, site, map]);
  return checks;
}

function Setbacks() {
  const checks = useSetbackChecks();
  if (!checks) return null;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-[11px] leading-snug">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Setbacks</div>
      {checks.length === 0 ? (
        <p className="text-white/70">Place a well and a septic system to check their distances.</p>
      ) : (
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-1.5">
              <span className={`w-3 shrink-0 font-bold ${MARK[c.status][1]}`}>
                {MARK[c.status][0]}
              </span>
              <span>
                {c.label}: <b>{c.value}</b>
                <span className="block text-[11px] text-white/45">{c.rule}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-white/45">
        Rules of thumb in the range many state codes use. Your county health department sets the
        real setbacks and sizes the drain field from a percolation test.
      </p>
    </div>
  );
}

/** "10.2 × 7.2 m, 2 bed" from the block's own plan; the catalog's size for plain blocks. */
function blockSize(b: Block): string {
  if (!b.plan) return BLOCK_CATALOG[b.type].size;
  const { w, d } = outsideSize(b.plan);
  const beds = allRooms(b.plan).filter((r) => r.type === "bedroom").length;
  const m = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return `${m(w)} × ${m(d)} m${beds ? `, ${beds} bed` : ""}`;
}
