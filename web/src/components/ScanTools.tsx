import { useLayoutStore } from "../store/layout";

const fmt = (n: number, digits = 1) =>
  n.toLocaleString(undefined, { maximumFractionDigits: digits });

/** Left, on a splat scan: take things out of it. */
export function ScanPalette() {
  const placing = useLayoutStore((s) => s.placingCut);
  const start = useLayoutStore((s) => s.startPlacingCut);
  const boxes = useLayoutStore((s) => s.scanRemovals);
  const selected = useLayoutStore((s) => s.selectedRemovalId);
  const select = useLayoutStore((s) => s.selectRemoval);
  return (
    <div className="w-44 space-y-1 rounded bg-black/55 p-2 text-sm text-white shadow backdrop-blur">
      <div className="px-1 pb-1 font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Edit the scan
      </div>
      <button
        type="button"
        onClick={() => start(!placing)}
        className={`block w-full rounded px-2 py-1 text-left ${
          placing ? "bg-[#7cc2aa] text-[#0f1512]" : "hover:bg-white/10"
        }`}
      >
        <div>Remove something</div>
        <div className={`text-[11px] ${placing ? "text-[#0f1512]/70" : "text-white/50"}`}>
          A box: the scan inside it is hidden
        </div>
      </button>
      {boxes.length > 0 && (
        <div className="space-y-0.5 border-t border-white/10 pt-1">
          {boxes.map((b, i) => (
            <button
              key={b.id}
              type="button"
              onClick={() => select(selected === b.id ? null : b.id)}
              className={`block w-full truncate rounded px-2 py-0.5 text-left text-xs ${
                selected === b.id ? "bg-[#f2c14e] text-[#0f1512]" : "hover:bg-white/10"
              }`}
            >
              {b.name || `Removed ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <p className="px-1 pt-1 text-[11px] leading-snug text-white/60">
        {placing
          ? "Click the ground where it stands, then size the box. Esc cancels."
          : "Nothing is painted in: what's behind shows, and ground the scan never saw is a plain floor."}
      </p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  unit = "m",
  step = 0.1,
  min,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  step?: number;
  min?: number;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-white/70">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          value={Math.round(value * 100) / 100}
          step={step}
          min={min}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(min != null ? Math.max(min, v) : v);
          }}
          className="w-20 rounded bg-white/90 px-1.5 py-0.5 text-right text-[#0f1512]"
        />
        <span className="w-5 text-white/50">{unit}</span>
      </span>
    </label>
  );
}

/** Right: the selected removal box, in metres (the scan's units scaled by Block scale). */
export function ScanRemovalPanel() {
  const s = useLayoutStore();
  const box = s.scanRemovals.find((b) => b.id === s.selectedRemovalId);
  if (!box) return null;
  const k = s.scene.units_per_m || 1; // scan units per metre
  const set = (patch: Partial<typeof box>) => s.updateRemoval(box.id, patch);
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <input
          value={box.name ?? ""}
          placeholder="Removed from the scan"
          maxLength={60}
          onChange={(e) => set({ name: e.target.value || null })}
          className="min-w-0 flex-1 rounded bg-transparent px-0.5 font-medium text-white placeholder:text-white ring-white/20 focus:ring-1 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => s.deleteRemoval(box.id)}
          className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-red-500/60"
          title="Put it back (Del)"
        >
          Put back
        </button>
      </div>
      <Field label="Width" value={box.w / k} min={0.05} onChange={(v) => set({ w: v * k })} />
      <Field label="Depth" value={box.d / k} min={0.05} onChange={(v) => set({ d: v * k })} />
      <Field
        label="Height"
        value={box.h / k}
        min={0.05}
        onChange={(v) => set({ h: v * k, y: box.y - box.h / 2 + (v * k) / 2 })}
      />
      <Field
        label="Lift"
        value={(box.y - box.h / 2) / k}
        onChange={(v) => set({ y: v * k + box.h / 2 })}
      />
      <Field label="East" value={box.x / k} onChange={(v) => set({ x: v * k })} />
      <Field label="South" value={box.z / k} onChange={(v) => set({ z: v * k })} />
      <Field
        label="Turn"
        unit="°"
        step={5}
        value={(box.rot * 180) / Math.PI}
        onChange={(deg) => set({ rot: (deg * Math.PI) / 180 })}
      />
      <label className="flex items-center justify-between gap-2 text-xs">
        <span className="text-white/70">Plain floor where the ground wasn&apos;t seen</span>
        <input
          type="checkbox"
          checked={box.floor}
          onChange={(e) => set({ floor: e.target.checked })}
          className="accent-[#7cc2aa]"
        />
      </label>
      <p className="text-[11px] leading-snug text-white/50">
        {fmt(box.w / k)} × {fmt(box.d / k)} × {fmt(box.h / k)} m at the scan&apos;s scale (Block
        scale sets it; scans aren&apos;t measurement-grade). The splats inside are hidden, not
        deleted: put it back any time.
      </p>
    </div>
  );
}
