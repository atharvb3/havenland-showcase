import { useState } from "react";
import { api } from "../api/client";
import type { Block, ExistingBuilding, ExistingRoof, LidarRoof, StreetPhotos } from "../api/types";
import { fromLandFrame } from "../parcel/geometry";
import { useActiveSite } from "../store/site";
import { useLayoutStore } from "../store/layout";
import { existingBlock, useStructureStore } from "../store/structures";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const FT2 = 10.7639;

/** The buildings already mapped around the site, in the land palette. */
export function StructuresSection() {
  const status = useStructureStore((s) => s.status);
  const show = useStructureStore((s) => s.show);
  const setShow = useStructureStore((s) => s.setShow);
  const blocks = useLayoutStore((s) => s.blocks);
  if (status.kind === "idle") return null;
  const adopted = new Set(blocks.flatMap((b) => (b.existing ? [b.existing.structure_id] : [])));
  return (
    <div className="space-y-1 border-t border-white/10 px-1 pt-1.5 text-[11px] leading-snug">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono tracking-widest text-white/60 uppercase">
          Existing buildings
        </span>
        {status.kind === "done" && status.list.length > 0 && (
          <label className="flex items-center gap-1 text-white/70">
            <input
              type="checkbox"
              checked={show}
              onChange={(e) => setShow(e.target.checked)}
              className="accent-[#7cc2aa]"
            />
            show
          </label>
        )}
      </div>
      {status.kind === "loading" && <p className="text-white/60">Looking up mapped buildings…</p>}
      {status.kind === "error" && (
        <p className="text-white/60">Mapped buildings unavailable right now.</p>
      )}
      {status.kind === "done" && (
        <p className="text-white/60">
          {status.list.length
            ? `${status.list.length} mapped within ${fmt(status.data.radius_m)} m${
                adopted.size ? `, ${adopted.size} in the layout` : ""
              }. Click an outline to work with it.`
            : (status.data.note ?? "None mapped here.")}
        </p>
      )}
    </div>
  );
}

/** A mapped structure that isn't in the layout yet: what's known, and adding it. */
export function StructurePanel() {
  const status = useStructureStore((s) => s.status);
  const selectedId = useStructureStore((s) => s.selectedId);
  const select = useStructureStore((s) => s.select);
  if (status.kind !== "done" || !selectedId) return null;
  const s = status.list.find((x) => x.id === selectedId);
  if (!s) return null;
  const add = (storeys: number | null) => {
    const store = useLayoutStore.getState();
    const block = existingBlock(s, status.data.source);
    block.existing = { ...block.existing!, storeys };
    store.applyChange({ blocks: [...store.blocks, block] });
    store.select(block.id);
    select(null);
  };
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{s.use ?? s.occupancy ?? "Mapped structure"}</span>
        <button
          type="button"
          onClick={() => select(null)}
          className="text-white/50 hover:text-white"
        >
          ✕
        </button>
      </div>
      <Facts info={s} />
      <div className="text-[11px] text-white/70">Add it to the layout, with its storeys:</div>
      <div className="flex gap-1">
        {[1, 2, 3].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => add(n)}
            className="flex-1 rounded bg-white/10 px-1 py-0.5 hover:bg-white/20"
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => add(null)}
          className="flex-1 rounded bg-white/10 px-1 py-0.5 hover:bg-white/20"
          title="Only its outline is drawn until you set the storeys"
        >
          Not sure
        </button>
      </div>
    </div>
  );
}

function Facts({
  info,
}: {
  info: Pick<ExistingBuilding, "area_m2" | "height_m"> & {
    imagery_date?: string | null;
    source?: string;
  };
}) {
  return (
    <div className="space-y-0.5 text-[11px] leading-snug text-white/70">
      <p>
        Footprint{" "}
        {info.area_m2 != null
          ? `${fmt(info.area_m2)} m² (${fmt(info.area_m2 * FT2)} ft²)`
          : "area unknown"}
        ; height {info.height_m != null ? `${fmt(info.height_m, 1)} m, measured` : "unknown"}.
      </p>
      <p className="text-white/45">
        FEMA USA Structures (building outlines by ORNL, CC BY 4.0)
        {info.imagery_date ? `, from imagery of ${info.imagery_date}` : ""}. The outline is traced
        from aerial imagery; walls, windows and the roof&apos;s shape aren&apos;t mapped, so the
        building is drawn as a plain block.
      </p>
    </div>
  );
}

/** An existing building in the layout: its storeys, floors to add, or demolition. */
export function ExistingPanel({ block }: { block: Block }) {
  const update = useLayoutStore((s) => s.update);
  const e = block.existing!;
  const set = (patch: Partial<ExistingBuilding>) =>
    update(block.id, { existing: { ...e, ...patch } });
  const sh = e.storey_height;
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <Facts info={e} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-white/70">Storeys now</span>
        <div className="flex gap-1">
          {[null, 1, 2, 3, 4].map((n) => (
            <button
              key={String(n)}
              type="button"
              onClick={() => set({ storeys: n })}
              className={`rounded px-1.5 py-0.5 ${
                e.storeys === n ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"
              }`}
            >
              {n ?? "?"}
            </button>
          ))}
        </div>
      </div>
      {e.storeys != null && !e.demolish && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-white/70">Add storeys</span>
            <span className="flex items-center gap-1">
              <button
                type="button"
                disabled={e.added_storeys <= 0}
                onClick={() => set({ added_storeys: e.added_storeys - 1 })}
                className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20 disabled:opacity-40"
              >
                −
              </button>
              <span className="w-4 text-center tabular-nums">{e.added_storeys}</span>
              <button
                type="button"
                disabled={e.added_storeys >= 5}
                onClick={() => set({ added_storeys: e.added_storeys + 1 })}
                className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20 disabled:opacity-40"
              >
                +
              </button>
            </span>
          </div>
          <label className="flex items-center justify-between gap-2">
            <span className="text-white/70">Storey height</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                min={2.2}
                max={6}
                step={0.1}
                value={sh}
                onChange={(ev) => {
                  const v = Number(ev.target.value);
                  if (Number.isFinite(v)) set({ storey_height: Math.min(6, Math.max(2.2, v)) });
                }}
                className="w-16 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
              />
              <span className="text-white/50">m</span>
            </span>
          </label>
          <p className="text-[11px] leading-snug text-white/60">
            Drawn {fmt((e.storeys + e.added_storeys) * sh, 1)} m tall: {e.storeys} existing
            {e.added_storeys > 0 &&
              `, ${e.added_storeys} added (light, ${fmt(
                (e.area_m2 ?? 0) * e.added_storeys,
              )} m² of new floor if the full footprint is built up)`}
            . Whether the walls and foundation can carry another floor is a structural
            engineer&apos;s call.
          </p>
        </>
      )}
      {!e.demolish && <LidarRoofControl block={block} set={set} />}
      <StreetPhotosControl block={block} />
      <label className="flex items-center justify-between gap-2">
        <span className="text-white/70">Demolish it</span>
        <input
          type="checkbox"
          checked={e.demolish}
          onChange={(ev) => set({ demolish: ev.target.checked })}
          className="accent-[#ff8a75]"
        />
      </label>
      {e.demolish && (
        <p className="text-[11px] leading-snug text-white/60">
          Shown as cleared ground over the footprint. Driveways and yards around it stay as the
          aerial photo shows them.
        </p>
      )}
    </div>
  );
}

const KIND: Record<ExistingRoof["kind"], string> = {
  flat: "flat",
  shed: "a shed (one slope)",
  gable: "a gable",
  hip: "a hip",
  complex: "more than one simple shape",
};

/** Measure the roof from the USGS lidar over the footprint, and use it for the storeys and roof. */
function LidarRoofControl({ block, set }: { block: Block; set: (p: Partial<ExistingBuilding>) => void }) {
  const site = useActiveSite();
  const e = block.existing!;
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "done"; r: LidarRoof } | { kind: "error"; msg: string }>({ kind: "idle" });
  if (!site) return null;
  const measure = async () => {
    setState({ kind: "loading" });
    const c = Math.cos(block.rotation_y);
    const s = Math.sin(block.rotation_y);
    const ring = e.footprint.map(([lx, lz]) =>
      fromLandFrame(block.position[0] + lx * c + lz * s, block.position[2] - lx * s + lz * c, site.lat, site.lon),
    );
    try {
      setState({ kind: "done", r: await api.lidarRoof(ring) });
    } catch (err) {
      setState({ kind: "error", msg: String(err) });
    }
  };
  const use = (r: LidarRoof) => {
    const eave = r.eave_height_m!;
    const storeys = e.storeys ?? Math.max(1, Math.min(10, Math.round(eave / 2.9)));
    set({
      storeys,
      storey_height: Math.min(6, Math.max(2.2, Math.round((eave / storeys) * 100) / 100)),
      roof: {
        kind: r.kind!,
        pitch_deg: r.pitch_deg,
        eave_height_m: eave,
        ridge_height_m: r.ridge_height_m!,
        ridge_bearing_deg: r.ridge_bearing_deg,
        dataset: r.dataset ?? "USGS 3DEP lidar",
        year: r.year,
      },
    });
  };
  const roof = e.roof;
  return (
    <div className="space-y-1 rounded bg-white/5 p-1.5">
      {roof && (
        <p className="text-[11px] leading-snug text-white/70">
          Roof from lidar: {KIND[roof.kind]}{roof.pitch_deg != null && roof.kind !== "flat" ? `, ${fmt(roof.pitch_deg)}°` : ""}, eaves {fmt(roof.eave_height_m, 1)} m and top {fmt(roof.ridge_height_m, 1)} m over the ground ({roof.dataset}).{" "}
          <button type="button" onClick={() => set({ roof: null })} className="underline">Take it off</button>
        </p>
      )}
      {state.kind === "idle" || state.kind === "error" ? (
        <button type="button" onClick={measure} className="w-full rounded bg-white/10 px-2 py-1 hover:bg-white/20" title="Reads the USGS 3DEP lidar point cloud over this footprint (a few MB)">
          {roof ? "Measure the roof again" : "Measure the roof from lidar"}
        </button>
      ) : state.kind === "loading" ? (
        <p className="text-white/60">Reading the lidar over the footprint…</p>
      ) : state.r.status !== "ok" ? (
        <p className="text-[11px] text-white/60">Unknown: {state.r.note}</p>
      ) : (
        <div className="space-y-1 text-[11px] leading-snug">
          <p className="text-white/80">
            {KIND[state.r.kind!]}{state.r.pitch_deg != null && state.r.kind !== "flat" ? ` at ${fmt(state.r.pitch_deg)}°` : ""}; eaves {fmt(state.r.eave_height_m!, 1)} m, top {fmt(state.r.ridge_height_m!, 1)} m over the ground; {fmt(state.r.points)} points ({fmt(state.r.density_m2 ?? 0, 1)}/m², fit within {fmt(state.r.fit_rms_m ?? 0, 2)} m).
          </p>
          <p className="text-white/45">{state.r.dataset}{state.r.year ? ` (${state.r.year})` : ""}, {state.r.classified ? "building points as USGS classified them" : "points over the ground (this survey didn't classify buildings)"}. {state.r.source}, public domain.</p>
          <button type="button" onClick={() => use(state.r)} className="w-full rounded bg-[#7cc2aa] px-2 py-1 text-[#0f1512] hover:brightness-110">
            Use it{e.storeys == null ? `: ${Math.max(1, Math.round(state.r.eave_height_m! / 2.9))} storey(s), and the roof` : ": the storey height and the roof"}
          </button>
        </div>
      )}
      {state.kind === "error" && <p className="text-[11px] text-red-300">{state.msg}</p>}
    </div>
  );
} // prettier-ignore

/** Street-level photos of the building from Mapillary: the walls and roof as seen from the road. */
function StreetPhotosControl({ block }: { block: Block }) {
  const site = useActiveSite();
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "done"; r: StreetPhotos } | { kind: "error"; msg: string }>({ kind: "idle" });
  if (!site) return null;
  const look = async () => {
    setState({ kind: "loading" });
    const [lon, lat] = fromLandFrame(block.position[0], block.position[2], site.lat, site.lon);
    try {
      setState({ kind: "done", r: await api.streetPhotos(lat, lon) });
    } catch (err) {
      setState({ kind: "error", msg: String(err) });
    }
  };
  return (
    <div className="space-y-1 rounded bg-white/5 p-1.5 text-[11px]">
      {state.kind === "idle" || state.kind === "error" ? (
        <button type="button" onClick={look} className="w-full rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20">Street photos of it</button>
      ) : state.kind === "loading" ? (
        <p className="text-white/60">Looking for street photos…</p>
      ) : state.r.status !== "ok" || !state.r.photos.length ? (
        <p className="text-white/60">{state.r.status === "ok" ? state.r.note : `Unknown: ${state.r.note}`}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1">
            {state.r.photos.slice(0, 6).map((p) => (
              <a key={p.id} href={p.page_url} target="_blank" rel="noreferrer" title={`${p.facing ? "Facing it" : "Nearby"}, ${fmt(p.distance_m)} m away${p.captured_at ? `, ${p.captured_at}` : ""}${p.creator ? `, by ${p.creator}` : ""}`}>
                <img src={p.thumb_url} alt={`Street photo ${fmt(p.distance_m)} m away`} className={`h-14 w-full rounded object-cover ${p.facing ? "ring-2 ring-[#7cc2aa]" : ""}`} loading="lazy" />
              </a>
            ))}
          </div>
          <p className="text-white/45">{state.r.source}; ringed ones face the building. Photos by {[...new Set(state.r.photos.slice(0, 6).map((p) => p.creator).filter(Boolean))].join(", ") || "Mapillary contributors"}.</p>
        </>
      )}
      {state.kind === "error" && <p className="text-red-300">{state.msg}</p>}
    </div>
  );
} // prettier-ignore
