import { useMemo } from "react";
import { useGroundStore } from "../store/ground";
import type { HeightAt, LandShape } from "../terrain/edits";
import { lineProfile } from "../terrain/measure";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** A drawn line's ground profile: as it was (dashed) and as the edits leave it. */
export function LineProfile({ shape, before }: { shape: LandShape; before: HeightAt }) {
  const after = useGroundStore((s) => s.heightAt);
  const lines = useMemo(
    () => ({ was: lineProfile(shape, before), now: after ? lineProfile(shape, after) : [] }),
    [shape, before, after],
  );
  const all = [...lines.was, ...lines.now];
  if (lines.was.length < 2) return null;
  const s1 = Math.max(...all.map((p) => p.s));
  const y0 = Math.min(...all.map((p) => p.y));
  const y1 = Math.max(...all.map((p) => p.y));
  const W = 240;
  const H = 70;
  const span = Math.max(y1 - y0, 1);
  const px = (s: number) => (s / s1) * W;
  const py = (y: number) => H - 6 - ((y - y0) / span) * (H - 12);
  const path = (ps: { s: number; y: number }[]) =>
    ps.map((p, i) => `${i ? "L" : "M"}${px(p.s).toFixed(1)} ${py(p.y).toFixed(1)}`).join("");
  // The steepest stretch over 10 m of the line as it stands now.
  const now = lines.now.length > 1 ? lines.now : lines.was;
  let steep = 0;
  for (let i = 0, j = 0; i < now.length; i++) {
    while (j < now.length && now[j].s - now[i].s < 10) j++;
    if (j < now.length) steep = Math.max(steep, Math.abs(now[j].y - now[i].y) / (now[j].s - now[i].s));
  }
  return (
    <details className="rounded bg-white/5 p-1.5 text-xs">
      <summary className="cursor-pointer text-white/70">Profile along it</summary>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label="Ground profile">
        <path d={path(lines.was)} fill="none" stroke="#9aa59f" strokeWidth={1} strokeDasharray="3 2" />
        {lines.now.length > 1 && <path d={path(lines.now)} fill="none" stroke="#7cc2aa" strokeWidth={1.5} />}
      </svg>
      <p className="text-[11px] text-white/60">
        {fmt(s1)} m along, {fmt(y1 - y0, 1)} m of rise and fall, steepest {fmt(steep * 100, 1)} % over 10 m. Dashed: the ground before; solid: as edited.
      </p>
    </details>
  );
} // prettier-ignore
