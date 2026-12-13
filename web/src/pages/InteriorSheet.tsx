import { useEffect, useState } from "react";
import { ftIn } from "../building/dims";
import { autoFurniture } from "../building/furnish";
import { roomWalls, type WallView } from "../building/interiorElevations";
import {
  floorName,
  levelPlan,
  SIDE_NAME,
  storeys,
  type BuildingPlan,
  type Furnishing,
} from "../building/plan";
import { schedules } from "../building/schedules";
import { DrawingTitle, Sheet } from "./SheetParts";
import { ARCH_SCALES, niceBar } from "./scales";

/**
 * Sheet A-40x: interior elevations of a building's kitchens, baths and utility rooms, each wall
 * seen from inside: its doors and windows (with their schedule marks), and the fixtures and
 * furniture standing against it at their catalogue heights. Two rooms a sheet.
 */

const IN_PER_M = 39.3701;
const INK = "#1b2a23";
type SheetProps = Omit<Parameters<typeof Sheet>[0], "children" | "scale">;

export const ROOMS_PER_SHEET = 2;
/** Each wall's box on the sheet, inches. */
const BOX_W = 2.3;
const BOX_H = 2.2;
const PAD = 0.25;
const END_WALL = 0.1;

export interface InteriorRoomRef {
  level: number;
  roomId: string;
}

export function InteriorSheet({
  plan,
  rooms,
  sheetProps,
}: {
  plan: BuildingPlan;
  rooms: InteriorRoomRef[];
  sheetProps: SheetProps;
}) {
  // Furniture as placed by hand, or the automatic layout where a floor has none placed.
  const [auto, setAuto] = useState<Record<number, Furnishing[]>>({});
  const levels = [...new Set(rooms.map((r) => r.level))];
  useEffect(() => {
    let live = true;
    for (const k of levels) {
      const lv = levelPlan(plan, k);
      if (lv.furniture) continue;
      autoFurniture(lv)
        .then((f) => live && setAuto((a) => ({ ...a, [k]: f })))
        .catch(() => live && setAuto((a) => ({ ...a, [k]: [] })));
    }
    return () => {
      live = false;
    };
  }, [plan, levels.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const marks = new Map<string, string>();
  const s = schedules(plan);
  for (const o of [...s.doors, ...s.windows]) marks.set(o.id, o.mark);
  const multi = storeys(plan) > 1;
  const views = rooms.flatMap(({ level, roomId }) => {
    const lv = levelPlan(plan, level);
    const room = lv.rooms.find((r) => r.id === roomId);
    if (!room) return [];
    const furniture = lv.furniture ?? auto[level] ?? [];
    return [{ level, room, walls: roomWalls(lv, room, furniture), placed: !!lv.furniture }];
  });
  const longest = Math.max(1, ...views.flatMap((v) => v.walls.map((w) => w.length)));
  const sc =
    ARCH_SCALES.find(([r]) => ((longest + 2 * (PAD + END_WALL)) * IN_PER_M) / r <= BOX_W && ((plan.wall_height + 2 * PAD) * IN_PER_M) / r <= BOX_H) ??
    ARCH_SCALES[ARCH_SCALES.length - 1];
  const [r, label] = sc;
  const mPerIn = r / IN_PER_M;
  const fs = 0.075 * mPerIn;
  const sw = 0.008 * mPerIn;
  const scale = `${label} (1:${r})`;

  const wallSvg = (w: WallView, title: string) => {
    const x0 = -END_WALL - PAD;
    const width = w.length + 2 * (END_WALL + PAD);
    const top = w.height + PAD;
    const height = top + PAD + fs * 1.2;
    return (
      <div key={w.side} className="min-w-0">
        <svg viewBox={`${x0} ${-top} ${width} ${height}`} style={{ width: `${width / mPerIn}in`, height: `${height / mPerIn}in` }} role="img" aria-label={title}>
          <g transform="scale(1 -1)">
            <rect x={0} y={0} width={w.length} height={w.height} fill="#faf8f3" />
            {/* The walls at each end, cut. */}
            <rect x={-END_WALL} y={0} width={END_WALL} height={w.height} fill={INK} />
            <rect x={w.length} y={0} width={END_WALL} height={w.height} fill={INK} />
            {w.openings.map((o) => (
              <rect key={o.id} x={o.u0} y={o.sill} width={o.u1 - o.u0} height={o.head - o.sill} fill={o.type === "door" || o.type === "garage_door" ? "#e8dfcf" : "#dce9ef"} stroke={INK} strokeWidth={sw} />
            ))}
            {w.fixtures.map((f) => (
              <rect key={f.id} x={f.u0} y={0} width={f.u1 - f.u0} height={f.h} fill="#ece6d8" stroke={INK} strokeWidth={sw * 1.2} />
            ))}
            <line x1={-END_WALL} y1={0} x2={w.length + END_WALL} y2={0} stroke={INK} strokeWidth={sw * 2.5} />
            <line x1={0} y1={w.height} x2={w.length} y2={w.height} stroke={INK} strokeWidth={sw * 1.5} />
          </g>
          {w.fixtures.map((f) => (
            <text key={`l-${f.id}`} x={(f.u0 + f.u1) / 2} y={-f.h / 2} fontSize={fs * 0.85} textAnchor="middle" dominantBaseline="central" fill={INK}>{f.label}</text>
          ))}
          {w.openings.map((o) => {
            const mark = marks.get(o.id);
            if (!mark) return null;
            const cx = (o.u0 + o.u1) / 2;
            const cy = -(o.head + Math.min(0.18, (w.height - o.head) / 2));
            return (
              <g key={`m-${o.id}`}>
                <circle cx={cx} cy={cy} r={fs * 0.75} fill="white" stroke={INK} strokeWidth={sw} />
                <text x={cx} y={cy} fontSize={fs * 0.8} textAnchor="middle" dominantBaseline="central" fill={INK} fontWeight={600}>{mark}</text>
              </g>
            );
          })}
          <text x={w.length / 2} y={PAD * 0.75} fontSize={fs} textAnchor="middle" fill={INK}>{ftIn(w.length)}</text>
          <text x={w.length - 0.05} y={-w.height + fs * 1.1} fontSize={fs * 0.85} textAnchor="end" fill="#56665d">ceiling {ftIn(w.height)}</text>
        </svg>
        <div className="mt-0.5 text-[9px] leading-tight">{title}</div>
      </div>
    );
  };

  return (
    <Sheet {...sheetProps} scale={scale}>
      <div className="flex h-full flex-col gap-3">
        {views.map((v) => (
          <div key={`${v.level}-${v.room.id}`}>
            <h3 className="font-mono text-[10px] tracking-widest uppercase">
              {v.room.name}
              {multi ? `, ${floorName(v.level).toLowerCase()}` : ""}
              <span className="ml-2 tracking-normal text-muted normal-case">{v.placed ? "furniture and fixtures as placed" : "the automatic layout (nothing placed by hand)"}</span>
            </h3>
            <div className="mt-1 grid grid-cols-4 gap-3">
              {v.walls.map((w) => wallSvg(w, `${SIDE_NAME[w.side][0].toUpperCase()}${SIDE_NAME[w.side].slice(1)} wall, seen from inside`))}
            </div>
          </div>
        ))}
        <div className="mt-auto flex items-end justify-between gap-6">
          <DrawingTitle title="Interior elevations" scale={scale} barFt={niceBar((r / 12) * 1.2)} inPerFt={12 / r} />
          <ol className="max-w-[60%] list-decimal space-y-0.5 pl-4 text-[9px] leading-tight text-muted">
            <li>Each wall as seen standing in the room, face to face of the walls at its ends (drawn cut, dark), finished floor to ceiling.</li>
            <li>Doors and windows carry their marks from the door and window schedules on the floor plan sheets; sills and heads as scheduled.</li>
            <li>Fixtures and furniture against the wall, at their catalogue heights; cabinets above counters, tile and trim are the designer&apos;s. Receptacles, switches and lights: the electrical plan.</li>
          </ol>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore
