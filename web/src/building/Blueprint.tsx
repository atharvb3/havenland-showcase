import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ftIn } from "./dims";
import {
  BLUEPRINT_MARGIN,
  clearRect,
  deriveWalls,
  hingedAtEnd,
  outsideSize,
  openingSpan,
  sideSegment,
  wallPieces,
  type BuildingPlan,
  type OpeningType,
  type RoomType,
  type Wall,
} from "./plan";
import { moveWall, resizeFootprint, sideAt, snap, updateOpening } from "./edit";
import type { WallRun } from "./remodel";
import type { PowerSymbol } from "./electrical";
import { fixtureKind, footprintOf, roomAt } from "./fixtures";

export type Selection =
  | { kind: "room"; id: string }
  | { kind: "opening"; id: string }
  | { kind: "furniture"; id: string }
  | null;
export type Tool = "select" | OpeningType;

interface Props {
  plan: BuildingPlan;
  selection: Selection;
  tool: Tool;
  /** Building rotation on the land (radians), for the north arrow. */
  rotation: number;
  onSelect: (s: Selection) => void;
  /** Live edits while dragging (preview), and the final edit on release. */
  onPreview: (plan: BuildingPlan) => void;
  onCommit: (plan: BuildingPlan) => void;
  onAddOpening: (roomId: string, side: "n" | "s" | "e" | "w", along: number) => void;
  /**
   * For drawings (the permit packet): the space around the footprint on each side, in metres
   * ([north, east, south, west]), labels in feet and inches first, the overall dimensions left
   * to the caller, and text sized by k (1 at 1/8″ = 1′-0″, so it prints the same size at any
   * scale).
   */
  sheet?: { margins: [number, number, number, number]; k?: number };
  /** Remodel mode: walls taken out (dashed) and put in (marked), on this floor. */
  changes?: { removed: WallRun[]; added: WallRun[] };
  /** The electrical plan's devices on this floor (powerLayout), drawn over the plan. */
  power?: PowerSymbol[];
}

const ROOM_FILL: Record<RoomType, string> = {
  living: "#f3eee3",
  kitchen: "#eef0e6",
  dining: "#f2ece0",
  bedroom: "#e9eef3",
  bath: "#e4eff0",
  hall: "#f1f0ec",
  office: "#ecebf3",
  storage: "#eeece7",
  utility: "#eeece7",
  workshop: "#ebe9e4",
  greenhouse: "#e5f1e1",
  commons: "#f3ece1",
  stair: "#e8e4dc",
  garage: "#e6e6e3",
};

type Drag =
  | { kind: "wall"; wall: Wall; start: BuildingPlan }
  | { kind: "edge"; edge: "e" | "s"; start: BuildingPlan }
  | { kind: "opening"; id: string; start: BuildingPlan; grab: number }
  | { kind: "furniture"; id: string; start: BuildingPlan; grab: [number, number] };

const M = BLUEPRINT_MARGIN;

/** The building's floor plan, drawn to scale and editable. Units in the SVG are metres. */
export function Blueprint({ plan, selection, tool, rotation, onSelect, onPreview, onCommit, onAddOpening, sheet, changes, power }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const walls = useMemo(() => deriveWalls(plan), [plan]);
  const { width: W, depth: D } = plan;

  const toPlan = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  const startDrag = (e: ReactPointerEvent, d: Drag) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag(d);
  };

  const onMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const p = toPlan(e);
    if (drag.kind === "wall") {
      const w = drag.wall;
      onPreview(moveWall(drag.start, w.orient, w.at, w.from, w.to, w.orient === "v" ? p.x : p.y));
    } else if (drag.kind === "edge") {
      onPreview(resizeFootprint(drag.start, drag.edge, drag.edge === "e" ? p.x : p.y));
    } else if (drag.kind === "furniture") {
      const x = snap(p.x - drag.grab[0]);
      const y = snap(p.y - drag.grab[1]);
      const room = roomAt(drag.start, x, y);
      onPreview({
        ...drag.start,
        furniture: (drag.start.furniture ?? []).map((f) => (f.id === drag.id ? { ...f, x, y, room: room?.id ?? f.room } : f)),
      });
    } else {
      const o = drag.start.openings.find((x) => x.id === drag.id)!;
      const room = drag.start.rooms.find((r) => r.id === o.room)!;
      const seg = sideSegment(room, o.side);
      const u = (seg.orient === "h" ? p.x : p.y) - seg.from - drag.grab;
      onPreview(updateOpening(drag.start, drag.id, { offset: snap(u) }));
    }
  };

  const onUp = () => {
    if (!drag) return;
    setDrag(null);
    onCommit(plan);
  };

  const onBackgroundDown = (e: ReactPointerEvent) => {
    const p = toPlan(e);
    if (tool !== "select") {
      const hit = sideAt(plan, p.x, p.y, 0.4);
      if (hit) onAddOpening(hit.room.id, hit.side, hit.along);
      return;
    }
    const room = plan.rooms.find((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.d);
    onSelect(room ? { kind: "room", id: room.id } : null);
  };

  const fmt = (v: number) => (Math.round(v * 100) / 100).toString();
  const northDeg = (rotation * 180) / Math.PI;
  const [mN, mE, mS, mW] = sheet?.margins ?? [M, M, M, M];
  const out = outsideSize(plan);
  const t = (out.w - W) / 2; // centreline to outside face
  const ft2 = (m2: number) => Math.round(m2 * 10.764);
  const k = sheet?.k ?? 1;

  return (
    <svg
      ref={svgRef}
      viewBox={`${-mW} ${-mN} ${W + mW + mE} ${D + mN + mS}`}
      className={`h-full w-full touch-none select-none ${tool !== "select" ? "cursor-crosshair" : ""}`}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerDown={onBackgroundDown}
      role="img"
      aria-label={`Floor plan of ${plan.name}, ${fmt(out.w)} by ${fmt(out.d)} metres outside`}
    >
      <defs>
        <pattern id="bp-grid" width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#d9e3ea" strokeWidth="0.01" />
        </pattern>
      </defs>
      {sheet ? (
        <rect x={-mW} y={-mN} width={W + mW + mE} height={D + mN + mS} fill="white" />
      ) : (
        <>
          <rect x={-M} y={-M} width={W + 2 * M} height={D + 2 * M} fill="#f8fafb" />
          <rect x={-M} y={-M} width={W + 2 * M} height={D + 2 * M} fill="url(#bp-grid)" />
        </>
      )}

      {/* Rooms, labelled with their clear size and net area (inside the wall faces). */}
      {plan.rooms.map((r) => {
        const sel = selection?.kind === "room" && selection.id === r.id;
        const c = clearRect(plan, r);
        const net = c.w * c.d;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.d / 2;
        return (
          <g key={r.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={sheet ? "white" : sel ? "#d9ecf6" : ROOM_FILL[r.type]} />
            <text x={cx} y={cy - 0.12 * k} textAnchor="middle" fontSize={0.3 * k} fill="#1b2a23" fontWeight={600}>
              {r.name}
            </text>
            {sheet ? (
              <>
                <text x={cx} y={cy + 0.2 * k} textAnchor="middle" fontSize={0.21 * k} fill="#33413a">
                  {ftIn(c.w)} × {ftIn(c.d)}
                </text>
                <text x={cx} y={cy + 0.46 * k} textAnchor="middle" fontSize={0.19 * k} fill="#56665d">
                  {ft2(net)} ft² ({fmt(net)} m²)
                </text>
              </>
            ) : (
              <>
                <text x={cx} y={cy + 0.26} textAnchor="middle" fontSize={0.22} fill="#56665d">
                  {r.w >= 2.6 ? `${fmt(c.w)} × ${fmt(c.d)} m clear` : `${fmt(c.w)} × ${fmt(c.d)}`}
                </text>
                <text x={cx} y={cy + 0.54} textAnchor="middle" fontSize={0.22} fill="#56665d">
                  {r.w >= 2.6 ? `${net.toFixed(1)} m² (${ft2(net)} ft²)` : `${net.toFixed(1)} m²`}
                </text>
              </>
            )}
          </g>
        );
      })}

      {walls.map((w) => (
        <WallShape key={w.id} wall={w} />
      ))}

      {changes && (
        <g pointerEvents="none">
          {changes.added.map((r, i) => {
            const [x1, y1, x2, y2] = r.orient === "h" ? [r.from, r.at, r.to, r.at] : [r.at, r.from, r.at, r.to];
            return <line key={`a${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#d9822b" strokeOpacity={0.75} strokeWidth={r.exterior ? 0.26 : 0.16} />;
          })}
          {changes.removed.map((r, i) => {
            const [x1, y1, x2, y2] = r.orient === "h" ? [r.from, r.at, r.to, r.at] : [r.at, r.from, r.at, r.to];
            return <line key={`r${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#b3261e" strokeWidth={0.06} strokeDasharray="0.25 0.15" />;
          })}
        </g>
      )}

      {plan.openings.map((o) => {
        const span = openingSpan(plan, o);
        if (!span) return null;
        const sel = selection?.kind === "opening" && selection.id === o.id;
        return (
          <OpeningShape
            key={o.id}
            span={span}
            type={o.type}
            selected={sel}
            // Doors swing into their own room: +y below a north side, +x right of a west side.
            swingInto={o.side === "n" || o.side === "w" ? 1 : -1}
            hingeEnd={hingedAtEnd(o)}
            onDown={(e) => {
              if (tool !== "select") return;
              const p = toPlan(e);
              const along = (span.orient === "h" ? p.x : p.y) - span.from;
              onSelect({ kind: "opening", id: o.id });
              startDrag(e, { kind: "opening", id: o.id, start: plan, grab: along });
            }}
          />
        );
      })}

      {/* Furniture and fixtures placed by hand: outlines with a short name, the front edge heavier. */}
      {plan.furniture?.map((f) => {
        const r = footprintOf(f);
        const fk = fixtureKind(f.kind);
        const sel = selection?.kind === "furniture" && selection.id === f.id;
        const q = ((Math.round(f.rot / (Math.PI / 2)) % 4) + 4) % 4; // 0 faces S, 1 E, 2 N, 3 W
        const front = q === 0 ? [r.x0, r.y1, r.x1, r.y1] : q === 2 ? [r.x0, r.y0, r.x1, r.y0] : q === 1 ? [r.x1, r.y0, r.x1, r.y1] : [r.x0, r.y0, r.x0, r.y1];
        const small = Math.min(r.x1 - r.x0, r.y1 - r.y0);
        return (
          <g key={f.id} className={tool === "select" && !sheet ? "cursor-move" : undefined}
            onPointerDown={(e) => {
              if (tool !== "select" || sheet) return;
              const p = toPlan(e);
              onSelect({ kind: "furniture", id: f.id });
              startDrag(e, { kind: "furniture", id: f.id, start: plan, grab: [p.x - f.x, p.y - f.y] });
            }}>
            <rect x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={f.kind === "rug" ? "none" : sel ? "#cfe6f2" : "#f4f1ea"} fillOpacity={0.55} stroke={sel ? "#1f6f9c" : "#857d6f"} strokeWidth={(sel ? 0.03 : 0.015) * (sheet ? k : 1)} strokeDasharray={f.kind === "rug" ? "0.08 0.06" : undefined} />
            <line x1={front[0]} y1={front[1]} x2={front[2]} y2={front[3]} stroke="#857d6f" strokeWidth={0.035 * (sheet ? k : 1)} />
            {small > 0.35 && (
              <text x={f.x} y={f.y} fontSize={Math.min(0.16, small * 0.35) * (sheet ? k : 1)} textAnchor="middle" dominantBaseline="central" fill="#5b5448" pointerEvents="none">{fk.short}</text>
            )}
          </g>
        );
      })}

      {power && (
        <g pointerEvents="none">
          {power.map((s, i) => <PowerMark key={i} s={s} k={k} />)}
        </g>
      )}

      {/* Drag handles: interior walls move, the east and south outside walls resize. */}
      {tool === "select" &&
        walls
          .filter((w) => !w.exterior)
          .map((w) => (
            <rect
              key={`h-${w.id}`}
              {...(w.orient === "v"
                ? { x: w.at - 0.18, y: w.from, width: 0.36, height: w.to - w.from }
                : { x: w.from, y: w.at - 0.18, width: w.to - w.from, height: 0.36 })}
              fill="transparent"
              className={w.orient === "v" ? "cursor-col-resize" : "cursor-row-resize"}
              onPointerDown={(e) => startDrag(e, { kind: "wall", wall: w, start: plan })}
            >
              <title>Drag to move this wall</title>
            </rect>
          ))}
      {tool === "select" && (
        <>
          <rect x={W - 0.2} y={0} width={0.4} height={D} fill="transparent" className="cursor-col-resize"
            onPointerDown={(e) => startDrag(e, { kind: "edge", edge: "e", start: plan })}>
            <title>Drag to change the building's width</title>
          </rect>
          <rect x={0} y={D - 0.2} width={W} height={0.4} fill="transparent" className="cursor-row-resize"
            onPointerDown={(e) => startDrag(e, { kind: "edge", edge: "s", start: plan })}>
            <title>Drag to change the building's depth</title>
          </rect>
        </>
      )}

      {/* Overall dimensions, to the outside face of the walls. */}
      {!sheet && (
        <g stroke="#56665d" strokeWidth={0.02} fill="#56665d" fontSize={0.26}>
          <line x1={-t} y1={-0.95} x2={W + t} y2={-0.95} />
          <line x1={-t} y1={-1.1} x2={-t} y2={-0.8} />
          <line x1={W + t} y1={-1.1} x2={W + t} y2={-0.8} />
          <text x={W / 2} y={-1.1} textAnchor="middle" stroke="none">{fmt(out.w)} m ({ftIn(out.w)}) outside</text>
          <line x1={-0.95} y1={-t} x2={-0.95} y2={D + t} />
          <line x1={-1.1} y1={-t} x2={-0.8} y2={-t} />
          <line x1={-1.1} y1={D + t} x2={-0.8} y2={D + t} />
          <text x={-1.1} y={D / 2} textAnchor="middle" stroke="none" transform={`rotate(-90 ${-1.1} ${D / 2})`}>
            {fmt(out.d)} m ({ftIn(out.d)}) outside
          </text>
        </g>
      )}

      {/* North arrow: true north on the land, given the building's rotation. */}
      <g transform={`translate(${W + mE - 0.6 * k} ${-mN + 0.6 * k}) rotate(${northDeg}) scale(${k})`}>
        <circle r={0.4} fill="white" stroke="#56665d" strokeWidth={0.02} />
        <path d="M 0 -0.32 L 0.12 0.12 L 0 0.04 L -0.12 0.12 Z" fill="#1b2a23" />
        <text y={-0.42} textAnchor="middle" fontSize={0.22} fill="#1b2a23" transform={`rotate(${-northDeg} 0 -0.5)`}>N</text>
      </g>
    </svg>
  );
} // prettier-ignore

const POWER_INK = "#1f4e8c";

/** One electrical device in the usual plan symbols: a duplex receptacle (circle, two lines along
 *  the wall; GFI or WP beside it), S for a switch, a ceiling light (circle with a cross), SD. */
export function PowerMark({ s, k = 1 }: { s: PowerSymbol; k?: number }) {
  const w = 0.016 * k;
  if (s.kind === "switch")
    return (
      <text
        x={s.x}
        y={s.y}
        fontSize={0.2 * k}
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
        fill={POWER_INK}
      >
        S
      </text>
    );
  if (s.kind === "light") {
    const r = 0.13 * k;
    return (
      <g stroke={POWER_INK} strokeWidth={w} fill="white">
        <circle cx={s.x} cy={s.y} r={r} />
        <line x1={s.x - r * 0.7} y1={s.y - r * 0.7} x2={s.x + r * 0.7} y2={s.y + r * 0.7} />
        <line x1={s.x - r * 0.7} y1={s.y + r * 0.7} x2={s.x + r * 0.7} y2={s.y - r * 0.7} />
      </g>
    );
  }
  if (s.kind === "smoke")
    return (
      <g>
        <circle cx={s.x} cy={s.y} r={0.15 * k} fill="white" stroke={POWER_INK} strokeWidth={w} />
        <text
          x={s.x}
          y={s.y}
          fontSize={0.11 * k}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          fill={POWER_INK}
        >
          SD
        </text>
      </g>
    );
  const r = 0.08 * k;
  const tag = s.kind === "gfci" ? "GFI" : s.kind === "outdoor" ? "WP" : null;
  return (
    <g transform={`translate(${s.x} ${s.y}) rotate(${s.rot})`} stroke={POWER_INK} strokeWidth={w}>
      <circle r={r} fill="white" />
      <line x1={-r * 1.6} y1={-r * 0.45} x2={r * 1.6} y2={-r * 0.45} />
      <line x1={-r * 1.6} y1={r * 0.45} x2={r * 1.6} y2={r * 0.45} />
      {tag && (
        <text
          y={r * 2.6}
          fontSize={0.1 * k}
          textAnchor="middle"
          dominantBaseline="central"
          stroke="none"
          fill={POWER_INK}
          transform={`rotate(${-s.rot} 0 ${r * 2.6})`}
        >
          {tag}
        </text>
      )}
    </g>
  );
}

function WallShape({ wall: w }: { wall: Wall }) {
  const t = w.thickness;
  return (
    <g fill={w.exterior ? "#1b2a23" : "#4c5a53"}>
      {wallPieces(w).map(([a, b], i) =>
        w.orient === "h" ? (
          <rect key={i} x={a} y={w.at - t / 2} width={b - a} height={t} />
        ) : (
          <rect key={i} x={w.at - t / 2} y={a} width={t} height={b - a} />
        ),
      )}
    </g>
  );
}

function OpeningShape({
  span,
  type,
  selected,
  swingInto,
  hingeEnd = false,
  onDown,
}: {
  span: { orient: "h" | "v"; at: number; from: number; to: number };
  type: OpeningType;
  selected: boolean;
  swingInto: number;
  /** Hinges on the span's end jamb: the leaf and swing are mirrored along the wall. */
  hingeEnd?: boolean;
  onDown: (e: ReactPointerEvent) => void;
}) {
  const len = span.to - span.from;
  const stroke = selected ? "#1c8a64" : "#2b5f8a";
  // Draw along +x at the origin, then rotate/translate onto the wall.
  const transform =
    span.orient === "h"
      ? `translate(${span.from} ${span.at})`
      : `translate(${span.at} ${span.from}) rotate(90)`;
  const dir = span.orient === "h" ? swingInto : -swingInto;
  return (
    <g transform={transform} onPointerDown={onDown} className="cursor-grab">
      <rect x={0} y={-0.14} width={len} height={0.28} fill="transparent" />
      {type === "window" && (
        <>
          <rect x={0} y={-0.07} width={len} height={0.14} fill="#eaf4fb" stroke={stroke} strokeWidth={0.02} />
          <line x1={0} y1={0} x2={len} y2={0} stroke={stroke} strokeWidth={0.02} />
        </>
      )}
      {type === "glass_door" && (
        <>
          <rect x={0} y={-0.05} width={len} height={0.1} fill="#eaf4fb" stroke={stroke} strokeWidth={0.02} />
          <line x1={len / 2} y1={-0.05} x2={len / 2} y2={0.05} stroke={stroke} strokeWidth={0.02} />
        </>
      )}
      {type === "garage_door" && (
        <>
          {/* An overhead door: the wall's gap, with the door's line dashed across it. */}
          <line x1={0} y1={0} x2={len} y2={0} stroke={stroke} strokeWidth={0.03} strokeDasharray="0.15 0.1" />
          <line x1={0} y1={-0.07} x2={0} y2={0.07} stroke={stroke} strokeWidth={0.02} />
          <line x1={len} y1={-0.07} x2={len} y2={0.07} stroke={stroke} strokeWidth={0.02} />
        </>
      )}
      {type === "door" && (
        <g transform={hingeEnd ? `translate(${len} 0) scale(-1 1)` : undefined}>
          <line x1={0} y1={0} x2={0} y2={dir * len} stroke={stroke} strokeWidth={0.03} />
          <path
            d={`M ${len} 0 A ${len} ${len} 0 0 ${dir > 0 ? 1 : 0} 0 ${dir * len}`}
            fill="none"
            stroke={stroke}
            strokeWidth={0.015}
            strokeDasharray="0.06 0.04"
          />
        </g>
      )}
      {selected && <rect x={-0.04} y={-0.18} width={len + 0.08} height={0.36} fill="none" stroke="#1c8a64" strokeWidth={0.03} />}
    </g>
  );
} // prettier-ignore
