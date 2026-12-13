import { SLOPE_CLASSES, type SlopeBreakdown } from "../terrain/slope";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const acres = (m2: number) =>
  m2 >= 4046.86 * 10
    ? `${Math.round(m2 / 4046.86).toLocaleString("en-US")} acres`
    : `${(m2 / 4046.86).toFixed(1)} acres`;

/** The slope map's key, and how the parcel (or the square) divides up by slope. */
export function SlopeLegend({
  breakdown,
  parcel,
  source,
}: {
  breakdown: SlopeBreakdown;
  parcel: boolean;
  source: string;
}) {
  return (
    <div className="w-64 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Slope</span>
        <span className="text-white/60">
          {parcel ? "in the parcel" : "in this square"} · {acres(breakdown.areaM2)}
        </span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full">
        {SLOPE_CLASSES.map((c, i) => (
          <div
            key={c.label}
            style={{ width: pct(breakdown.shares[i]), background: `rgb(${c.color.join(",")})` }}
          />
        ))}
      </div>
      <ul className="space-y-1">
        {SLOPE_CLASSES.map((c, i) => (
          <li key={c.label} className="flex items-start gap-2">
            <span
              className="mt-0.5 h-3 w-3 shrink-0 rounded-sm"
              style={{ background: `rgb(${c.color.join(",")})` }}
            />
            <span className="flex-1">
              {c.label} <span className="text-white/55">· {c.note.split(": ")[0]}</span>
              <span className="block text-[11px] text-white/45">{c.note.split(": ")[1]}</span>
            </span>
            <span className="tabular-nums">{pct(breakdown.shares[i])}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] leading-snug text-white/50">
        Mean {breakdown.meanDeg.toFixed(1)}°. From {source}, at the grid's spacing.
        {breakdown.clipped &&
          " Part of the parcel is outside the detailed square and isn't counted."}
        {!parcel && " Draw the parcel on the map to see its own breakdown."}
      </p>
    </div>
  );
}
