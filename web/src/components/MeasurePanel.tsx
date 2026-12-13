import { useMemo } from "react";
import { useGroundStore } from "../store/ground";
import { useViewStore } from "../store/view";
import { measure } from "../terrain/measure";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const FT = 3.28084;
const len = (m: number) => `${fmt(m, m < 100 ? 1 : 0)} m (${fmt(m * FT)} ft)`;

/** The measure tool's readout: click points on the land; it measures as they go down. */
export function MeasurePanel() {
  const points = useViewStore((s) => s.points);
  const before = useViewStore((s) => s.before);
  const edited = useGroundStore((s) => s.heightAt);
  const base = useGroundStore((s) => s.base);
  // Measure the ground on screen: as mapped in the before view, else as edited.
  const heightAt = before ? (base ?? edited) : edited;
  const m = useMemo(() => (heightAt ? measure(points, heightAt) : null), [points, heightAt]);
  const view = useViewStore.getState();
  return (
    <div className="w-80 space-y-1.5 rounded bg-black/70 p-2.5 text-xs text-white shadow backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
          Measure
        </span>
        <span className="flex gap-1">
          <button
            type="button"
            disabled={!points.length}
            onClick={() => view.undoPoint()}
            className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20 disabled:opacity-40"
            title="Take the last point back (Backspace)"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!points.length}
            onClick={() => view.clearPoints()}
            className="rounded bg-white/10 px-2 py-0.5 hover:bg-white/20 disabled:opacity-40"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => view.setMeasuring(false)}
            className="rounded bg-[#7cc2aa] px-2 py-0.5 text-[#0f1512]"
            title="Esc"
          >
            Done
          </button>
        </span>
      </div>
      {points.length < 2 || !m ? (
        <p className="text-white/70">
          {points.length
            ? "Click the next point."
            : "Click points on the land: distance, height and grade between them, and the area once there are three."}
        </p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-white/60">Distance on the map</dt>
          <dd className="text-right tabular-nums">{len(m.horizontalM)}</dd>
          <dt className="text-white/60">Over the ground</dt>
          <dd className="text-right tabular-nums">
            {m.groundM == null ? "unknown" : len(m.groundM)}
          </dd>
          <dt className="text-white/60">Height change, first to last</dt>
          <dd className="text-right tabular-nums">
            {m.riseM == null
              ? "unknown"
              : `${m.riseM >= 0 ? "+" : "−"}${fmt(Math.abs(m.riseM), 1)} m (${fmt(Math.abs(m.riseM) * FT, 1)} ft)`}
          </dd>
          <dt className="text-white/60">Grade, first to last</dt>
          <dd className="text-right tabular-nums">
            {m.gradePct == null ? "unknown" : `${fmt(Math.abs(m.gradePct), 1)} %`}
          </dd>
          {points.length > 2 && (
            <>
              <dt className="text-white/60">Steepest leg</dt>
              <dd className="text-right tabular-nums">
                {m.steepestPct == null ? "unknown" : `${fmt(m.steepestPct, 1)} %`}
              </dd>
            </>
          )}
          {m.areaM2 != null && (
            <>
              <dt className="text-white/60">Area enclosed</dt>
              <dd className="text-right tabular-nums">
                {fmt(m.areaM2)} m² ({fmt(m.areaM2 * 10.7639)} ft² · {fmt(m.areaM2 / 4046.86, 2)} ac)
              </dd>
              <dt className="text-white/60">Perimeter</dt>
              <dd className="text-right tabular-nums">{len(m.perimeterM!)}</dd>
            </>
          )}
        </dl>
      )}
      <p className="text-[11px] leading-snug text-white/45">
        {before ? "On the land as mapped" : "On the ground as designed"}, from the elevation grid:
        good for planning, not a survey.
      </p>
    </div>
  );
}
