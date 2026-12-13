import type { Wind } from "../api/types";

/**
 * A wind rose: one petal per compass octant, its length the share of hours wind comes from
 * there (NOAA's hourly normals; each hour's two most common directions, so the petals are a
 * floor). One series, one hue; values are in each petal's title and the label.
 */

const OCTANTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function WindRose({ wind, size = 132 }: { wind: Wind; size?: number }) {
  const r = size / 2 - 14;
  const max = Math.max(10, ...OCTANTS.map((o) => wind.rose[o] ?? 0));
  const petal = (i: number, pct: number) => {
    // Compass bearing: N up, clockwise. A wedge 40° wide, from the centre out.
    const len = (pct / max) * r;
    const a = ((i * 45 - 90) * Math.PI) / 180;
    const half = (20 * Math.PI) / 180;
    const p = (ang: number, d: number) => `${d * Math.cos(ang)},${d * Math.sin(ang)}`;
    return `M0,0 L${p(a - half, len)} A${len},${len} 0 0 1 ${p(a + half, len)} Z`;
  };
  return (
    <svg
      viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
      width={size}
      height={size}
      className="shrink-0 text-ink"
      role="img"
      aria-label={`Wind rose: ${OCTANTS.map((o) => `${o} ${wind.rose[o] ?? 0}%`).join(", ")}`}
    >
      {[0.5, 1].map((t) => (
        <circle key={t} r={r * t} fill="none" stroke="currentColor" strokeOpacity={0.15} />
      ))}
      <text y={-r * 0.5 - 2} x={2} fontSize={8} fill="currentColor" fillOpacity={0.5}>
        {Math.round(max / 2)}%
      </text>
      {OCTANTS.map((o, i) =>
        (wind.rose[o] ?? 0) > 0 ? (
          <path
            key={o}
            d={petal(i, wind.rose[o])}
            fill="#2a78d6"
            fillOpacity={0.85}
            stroke="#fff"
            strokeWidth={1}
          >
            <title>{`${o}: ${wind.rose[o]}% of hours`}</title>
          </path>
        ) : null,
      )}
      {["N", "E", "S", "W"].map((o, i) => {
        const a = ((i * 90 - 90) * Math.PI) / 180;
        return (
          <text
            key={o}
            x={(r + 8) * Math.cos(a)}
            y={(r + 8) * Math.sin(a) + 3}
            textAnchor="middle"
            fontSize={9}
            fontWeight={o === "N" ? 600 : 400}
            fill="currentColor"
          >
            {o}
          </text>
        );
      })}
    </svg>
  );
}
