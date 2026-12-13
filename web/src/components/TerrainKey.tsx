import { FLOW_CLASSES } from "../scene/terrainOverlays";

const acres = (m2: number) =>
  m2 >= 40_468 ? `${Math.round(m2 / 4046.86)} acres` : `${(m2 / 4046.86).toFixed(1)} acres`;

/** Keys for the contour and water-flow overlays. */
export function TerrainKey({
  contours,
  flow,
  source,
}: {
  contours: { interval: number } | null;
  flow: { maxAreaM2: number } | null;
  source: string;
}) {
  return (
    <div className="w-64 space-y-2.5 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      {contours && (
        <div>
          <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
            Contours
          </div>
          <div className="mt-1">
            Every {contours.interval} m · heavier every {contours.interval * 5} m
          </div>
        </div>
      )}
      {flow && (
        <div>
          <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
            Water flow
          </div>
          <ul className="mt-1 space-y-0.5">
            {FLOW_CLASSES.map((c) => (
              <li key={c.label} className="flex items-center gap-2">
                <span
                  className="inline-block w-6 rounded-full"
                  style={{ height: c.width + 1, background: c.color }}
                />
                drains {c.label}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] leading-snug text-white/55">
            Where rain gathers and runs: each line shows the ground draining through it (the largest
            here drains {acres(flow.maxAreaM2)}). Upslope land outside the square isn't counted, so
            channels at its uphill edges carry more than shown.
          </p>
        </div>
      )}
      <p className="text-[11px] leading-snug text-white/45">
        Computed from {source}, at the grid&apos;s spacing.
      </p>
    </div>
  );
}
