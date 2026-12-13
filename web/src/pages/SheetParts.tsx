import type { ReactNode } from "react";

/** The parts every packet sheet shares: the sheet with its title block, and drawing titles. */

const fmt = (n: number, d = 1) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const FT_PER_M = 3.28084;

/** One drawing sheet with a title block along the bottom (landscape, prints one per page). */
export function Sheet({
  number,
  title,
  of,
  scale,
  project,
  where,
  date,
  children,
}: {
  number: string;
  title: string;
  of: string;
  scale: string;
  project: string;
  where: string;
  date: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`sheet-${number}`}
      className="mx-auto mb-6 flex aspect-[11/8.5] max-w-[1060px] flex-col border border-ink/70 bg-card p-6 shadow print:mb-0 print:h-screen print:max-w-none print:break-after-page print:border-0 print:shadow-none"
    >
      <h2 id={`sheet-${number}`} className="sr-only">
        Sheet {number}: {title}
      </h2>
      <div className="min-h-0 flex-1">{children}</div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] items-end gap-5 border-t-2 border-ink pt-2 text-[10px]">
        <div className="min-w-0">
          <div className="font-serif text-base leading-none">{project}</div>
          <div className="truncate text-muted">{where}</div>
          <div className="font-medium">Prepared with Havenland — not for construction</div>
        </div>
        <div>
          <div className="text-muted">Sheet title</div>
          <div className="font-medium">{title}</div>
        </div>
        <div>
          <div className="text-muted">Scale</div>
          <div>{scale || "As noted"}</div>
        </div>
        <div>
          <div className="text-muted">Date · issue</div>
          <div>{date} · concept review</div>
        </div>
        <div className="text-right">
          <div className="text-muted">Sheet {of}</div>
          <div className="font-mono text-xl leading-none">{number}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * A drawing's title under it: name and scale, and a scale bar in feet (with its length in
 * metres) drawn at the drawing's scale, so it stays right on a print at any size.
 */
export function DrawingTitle({
  title,
  scale,
  barFt,
  inPerFt,
}: {
  title: string;
  scale: string;
  barFt: number;
  inPerFt: number;
}) {
  const w = barFt * inPerFt; // inches
  const ticks = [0, barFt / 4, barFt / 2, barFt];
  return (
    <div className="mt-1 flex items-end gap-4 text-[10px]">
      <div>
        <div className="font-mono text-[11px] font-semibold tracking-widest uppercase">{title}</div>
        <div className="text-muted">Scale {scale}</div>
      </div>
      <svg
        style={{ width: `${w + 0.5}in`, height: "0.34in" }}
        viewBox={`-0.15 0 ${w + 0.5} 0.34`}
        aria-label={`Scale bar, ${barFt} feet`}
      >
        {ticks.slice(0, -1).map((t, i) => (
          <rect
            key={t}
            x={t * inPerFt}
            y={0.06}
            width={(ticks[i + 1] - t) * inPerFt}
            height={0.06}
            fill={i % 2 ? "white" : "#1b2a23"}
            stroke="#1b2a23"
            strokeWidth={0.01}
          />
        ))}
        {ticks.map((t) => (
          <text key={t} x={t * inPerFt} y={0.25} fontSize={0.1} textAnchor="middle" fill="#1b2a23">
            {t === barFt ? `${t} ft (${fmt(t / FT_PER_M, 1)} m)` : t}
          </text>
        ))}
      </svg>
    </div>
  );
} // prettier-ignore
