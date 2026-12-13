import { useState } from "react";
import type { ChartSeries } from "./chartPalette";

/**
 * Twelve months of bars: series in the same `group` stack (in order, bottom up), groups stand
 * side by side within each month. One y-axis, recessive grid, thin bars with rounded tops and
 * a 2px gap between segments and neighbours. Hovering (or focusing) a month shows every
 * series' value; the table under the chart has the same numbers.
 */

const MONTH_LABELS = "JFMAMJJASOND".split("");
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const W = 300;
const H = 120;
const PAD = { left: 30, right: 4, top: 6, bottom: 16 };
const GAP = 2;

/** A bar from the baseline up, rounded at its data end only. */
function bar(x: number, y: number, w: number, h: number, round: boolean): string {
  const r = round ? Math.min(2, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

export function MonthlyChart({
  series,
  unit,
  format,
  theme,
  title,
}: {
  series: ChartSeries[];
  unit: string;
  format: (v: number) => string;
  theme: "light" | "dark";
  title: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const groups = [...new Set(series.map((s) => s.group))];
  const totals = (g: number, i: number) =>
    series.filter((s) => s.group === g).reduce((t, s) => t + Math.max(0, s.values[i]), 0);
  const max = niceMax(Math.max(...groups.flatMap((g) => MONTH_LABELS.map((_, i) => totals(g, i)))));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / 12;
  const barW = Math.max(2, (slot - 4 - GAP * (groups.length - 1)) / groups.length);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ink = theme === "dark" ? "255,255,255" : "27,42,35";
  const col = (s: ChartSeries) => s.color[theme];
  // The dark chart lives in the narrow 3D panel, where the drawing shrinks: bigger axis text.
  const fs = theme === "dark" ? 10 : 8;

  return (
    <figure className="relative">
      <figcaption className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
        <span className={theme === "dark" ? "text-white/70" : "text-muted"}>{title}</span>
        {series.map((s) => (
          <span key={s.id} className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm" style={{ background: col(s) }} />
            <span className={theme === "dark" ? "text-white/80" : ""}>{s.label}</span>
          </span>
        ))}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`${title}, by month, in ${unit}`}
        onPointerLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(max * t)}
              y2={y(max * t)}
              stroke={`rgba(${ink},${t === 0 ? 0.3 : 0.1})`}
              strokeWidth={1}
            />
            <text
              x={PAD.left - 4}
              y={y(max * t) + 3}
              textAnchor="end"
              fontSize={fs}
              fill={`rgba(${ink},0.55)`}
            >
              {format(max * t)}
            </text>
          </g>
        ))}
        {MONTH_LABELS.map((m, i) => {
          const x0 = PAD.left + i * slot + 2;
          return (
            <g key={i}>
              {hover === i && (
                <rect
                  x={x0 - 2}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  fill={`rgba(${ink},0.06)`}
                />
              )}
              {groups.map((g, gi) => {
                let base = 0;
                const stack = series.filter((s) => s.group === g);
                const top = stack.findLastIndex((s) => s.values[i] > 0);
                return stack.map((s, si) => {
                  const v = Math.max(0, s.values[i]);
                  if (v <= 0) return null;
                  const yTop = y(base + v);
                  const h = y(base) - yTop - (base > 0 ? GAP : 0);
                  base += v;
                  return h > 0 ? (
                    <path
                      key={s.id}
                      d={bar(x0 + gi * (barW + GAP), yTop, barW, h, si === top)}
                      fill={col(s)}
                    />
                  ) : null;
                });
              })}
              <text
                x={x0 + (slot - 4) / 2}
                y={H - 4}
                textAnchor="middle"
                fontSize={fs}
                fill={`rgba(${ink},0.55)`}
              >
                {m}
              </text>
              <rect
                x={x0 - 2}
                y={0}
                width={slot}
                height={H}
                fill="transparent"
                tabIndex={0}
                aria-label={`${MONTH_NAMES[i]}: ${series.map((s) => `${s.label} ${format(s.values[i])} ${unit}`).join(", ")}`}
                onPointerEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none"
              />
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div
          className={`pointer-events-none absolute top-5 z-10 rounded px-2 py-1 text-[11px] shadow-lg ${
            theme === "dark"
              ? "bg-[#0f1512] text-white ring-1 ring-white/15"
              : "bg-card text-ink ring-1 ring-rule"
          }`}
          style={
            hover < 6
              ? { left: `${((PAD.left + (hover + 1) * slot) / W) * 100}%` }
              : { right: `${((W - PAD.left - hover * slot) / W) * 100}%` }
          }
        >
          <div className="mb-0.5 font-medium">{MONTH_NAMES[hover]}</div>
          {series.map((s) => (
            <div key={s.id} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-0.5 w-2.5" style={{ background: col(s) }} />
              <b className="tabular-nums">
                {format(s.values[hover])} {unit}
              </b>
              <span className={theme === "dark" ? "text-white/60" : "text-muted"}>{s.label}</span>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setTable(!table)}
        className={`mt-0.5 text-[11px] underline print:hidden ${theme === "dark" ? "text-white/45 decoration-white/20" : "text-muted"}`}
      >
        {table ? "Hide table" : "Table"}
      </button>
      {table && (
        <table className="mt-1 w-full text-[11px] tabular-nums">
          <thead>
            <tr className={theme === "dark" ? "text-white/50" : "text-muted"}>
              <th className="text-left font-normal">{unit}</th>
              {series.map((s) => (
                <th key={s.id} className="text-right font-normal">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MONTH_NAMES.map((m, i) => (
              <tr key={m}>
                <td>{m}</td>
                {series.map((s) => (
                  <td key={s.id} className="text-right">
                    {format(s.values[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}
