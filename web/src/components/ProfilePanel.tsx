import { useEffect, useMemo, useRef, useState } from "react";
import { FT_PER_M } from "../parcel/geometry";
import { useProfileStore, type Profile } from "../store/profile";

/** The map's elevation profile tool: instructions while drawing, then the chart and totals. */
export function ProfilePanel() {
  const { active, points, finished, result } = useProfileStore();
  const { undo, finish, close, start } = useProfileStore.getState();

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      if (e.key === "Escape") close();
      else if (e.key === "Enter") void finish();
      else if (e.key === "Backspace" && !finished) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, finished, undo, finish, close]);

  if (!active) return null;
  return (
    <div className="w-[min(46rem,calc(100vw-2rem))] rounded-xl border border-rule bg-card/95 px-4 py-3 text-sm shadow-lg backdrop-blur">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">Elevation profile</span>
        <div className="flex items-center gap-3 text-xs">
          {finished && (
            <button type="button" onClick={start} className="text-contour underline">
              New route
            </button>
          )}
          <button type="button" onClick={close} className="text-muted hover:text-ink">
            Close (Esc)
          </button>
        </div>
      </div>
      {!finished && (
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="text-xs text-muted">
            Click along a route (a driveway, a road, a path). Double-click or press Enter to finish;
            Backspace undoes the last point.
          </p>
          <button
            type="button"
            disabled={points.length < 2}
            onClick={() => void finish()}
            className="shrink-0 rounded bg-contour px-3 py-1 text-white disabled:opacity-40"
          >
            Show profile
          </button>
        </div>
      )}
      {result?.status === "loading" && (
        <p className="mt-2 text-xs text-muted">Reading the terrain tiles…</p>
      )}
      {result?.status === "error" && (
        <p className="mt-2 text-xs text-red-700">Couldn't read the terrain: {result.message}</p>
      )}
      {result?.status === "done" && <ProfileChart profile={result.profile} />}
    </div>
  );
}

const m = (v: number) => `${Math.round(v).toLocaleString("en-US")} m`;
const ft = (v: number) => `${Math.round(v * FT_PER_M).toLocaleString("en-US")} ft`;
const dist = (v: number) =>
  v >= 1000
    ? `${(v / 1000).toFixed(2)} km (${(v / 1609.344).toFixed(2)} mi)`
    : `${m(v)} (${ft(v)})`;

const W = 680;
const H = 150;
const PAD = { l: 44, r: 8, t: 10, b: 22 };

function ProfileChart({ profile }: { profile: Profile }) {
  const { pts, stats } = profile;
  const hover = useProfileStore((s) => s.hoverD);
  const setHover = useProfileStore.getState().hover;
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(W);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { x, y, line, area, ticks } = useMemo(() => {
    // Some headroom, and never less than 10 m of range, so a flat road doesn't look like a cliff.
    const span = Math.max(10, stats.maxM - stats.minM);
    const lo = stats.minM - span * 0.08;
    const hi = lo + span * 1.16;
    const x = (d: number) => PAD.l + (d / (stats.lengthM || 1)) * (width - PAD.l - PAD.r);
    const y = (h: number) => PAD.t + (1 - (h - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.h).toFixed(1)}`);
    const area = `${line.join("")}L${x(stats.lengthM).toFixed(1)},${H - PAD.b}L${PAD.l},${H - PAD.b}Z`;
    const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
    return { x, y, line: line.join(""), area, ticks };
  }, [pts, stats, width]);

  const at =
    hover == null
      ? null
      : pts.reduce((a, b) => (Math.abs(b.d - hover) < Math.abs(a.d - hover) ? b : a));
  const gradeAt = (d: number) => {
    const i = pts.findIndex((p) => p.d >= d);
    const a = pts[Math.max(0, i - 2)];
    const b = pts[Math.min(pts.length - 1, Math.max(i, 0) + 2)];
    return b.d > a.d ? ((b.h - a.h) / (b.d - a.d)) * 100 : 0;
  };
  // The steepest sustained stretch (20 m window), shaded.
  const steepAt = stats.maxGradeAtM;
  const steepX = steepAt == null ? 0 : x(steepAt);
  const steepW =
    steepAt == null ? 0 : Math.max(3, x(Math.min(stats.lengthM, steepAt + 20)) - steepX);

  return (
    <div className="mt-2">
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${H}`}
        className="h-[150px] w-full touch-none select-none"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * width;
          const d = ((px - PAD.l) / (width - PAD.l - PAD.r)) * stats.lengthM;
          setHover(Math.min(stats.lengthM, Math.max(0, d)));
        }}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Elevation profile: ${dist(stats.lengthM)} long, from ${m(pts[0].h)} to ${m(pts[pts.length - 1].h)}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} stroke="#e4e0d6" />
            <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-muted text-[11px]">
              {Math.round(t).toLocaleString("en-US")}
            </text>
          </g>
        ))}
        <text x={4} y={PAD.t + 4} className="fill-muted text-[11px]">
          m
        </text>
        {steepAt != null && (
          <rect
            x={steepX}
            y={PAD.t}
            width={steepW}
            height={H - PAD.t - PAD.b}
            fill="#94661f"
            opacity={0.14}
          />
        )}
        <path d={area} fill="#2f6fa3" opacity={0.12} />
        <path d={line} fill="none" stroke="#2f6fa3" strokeWidth={2} strokeLinejoin="round" />
        <text x={PAD.l} y={H - 6} className="fill-muted text-[11px]">
          0
        </text>
        <text x={width - PAD.r} y={H - 6} textAnchor="end" className="fill-muted text-[11px]">
          {dist(stats.lengthM)}
        </text>
        {at && (
          <g>
            <line
              x1={x(at.d)}
              x2={x(at.d)}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke="#1b2a23"
              strokeDasharray="3 3"
            />
            <circle cx={x(at.d)} cy={y(at.h)} r={4} fill="#2f6fa3" stroke="#fff" strokeWidth={2} />
          </g>
        )}
      </svg>
      <div className="mt-1 h-4 font-mono text-[11px] text-muted tabular-nums">
        {at
          ? `${dist(at.d)} along · ${m(at.h)} (${ft(at.h)}) · grade here ${gradeAt(at.d).toFixed(1)}%`
          : "Move over the chart to read a point; it's marked on the map."}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
        <Stat k="Length" v={dist(stats.lengthM)} />
        <Stat k="Climb / descent" v={`+${m(stats.gainM)} / −${m(stats.lossM)}`} />
        <Stat
          k="Steepest 20 m"
          v={
            stats.maxGradePct == null
              ? "unknown (route under 20 m)"
              : `${Math.abs(stats.maxGradePct).toFixed(1)}% ${stats.maxGradePct >= 0 ? "up" : "down"}`
          }
          note={stats.maxGradePct == null ? undefined : "shaded"}
        />
        <Stat k="Overall grade" v={`${stats.avgGradePct.toFixed(1)}%`} />
      </dl>
      <p className="mt-2 text-[11px] leading-snug text-muted">
        Heights from Terrain Tiles on AWS Open Data (Mapzen/Tilezen; USGS 3DEP in the US, about 10 m
        detail), read every 5 m or more (300 points at most). Grades are over 20 m stretches. Many
        county rules of thumb keep driveways under 10-15%; check your county's road and fire-access
        standards.
      </p>
    </div>
  );
}

function Stat({ k, v, note }: { k: string; v: string; note?: string }) {
  return (
    <div>
      <dt className="text-muted">
        {k}
        {note && <span className="text-[11px]"> ({note})</span>}
      </dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
