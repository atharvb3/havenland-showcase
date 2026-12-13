import { useMemo, type ReactNode } from "react";
import type { Block } from "../api/types";
import { outsideSize } from "../building/plan";
import { siteEarthworks } from "../terrain/balance";
import {
  editLabel,
  outline,
  pathLand,
  shapesGround,
  type HeightAt,
  type LandEdit,
} from "../terrain/edits";
import { gradingPlan } from "../terrain/grading";
import { DrawingTitle, Sheet } from "./SheetParts";
import { ENG_SCALES, niceBar } from "./scales";

/**
 * Sheet C-102: the grading plan. Existing contours dashed, proposed solid, cut and fill
 * shaded by depth, every earth-moving edit outlined and numbered, with the earthworks
 * tallied beside it. Drawn at an engineering scale like the site plan.
 */

type Pt = [number, number];
const FT = 3.28084;
const YD3 = 1.30795;
const INK = "#1b2a23";
const CUT = [176, 74, 44];
const FILL = [46, 110, 160];
const num = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

type SheetProps = Omit<Parameters<typeof Sheet>[0], "children" | "scale">;

export function GradingSheet({
  base,
  datumM,
  demSource,
  edits,
  blocks,
  boundary,
  topsoil = null,
  sheetProps,
}: {
  base: HeightAt;
  datumM: number;
  demSource: string;
  edits: LandEdit[];
  blocks: Block[];
  boundary: Pt[] | null;
  /** Each edit's topsoil depth from the soil survey, m; without it, a 15 cm working figure. */
  topsoil?: ((e: LandEdit) => number | null) | null;
  sheetProps: SheetProps;
}) {
  const plan = useMemo(() => gradingPlan(base, edits, datumM), [base, edits, datumM]);
  const works = useMemo(() => siteEarthworks(base, edits, topsoil ?? 0.15), [base, edits, topsoil]);
  const depths = [...new Set(works.items.flatMap((x) => (x.topsoilM == null ? [] : [Math.round(x.topsoilM * 100)])))];
  if (!plan)
    return (
      <Sheet {...sheetProps} scale="None">
        <p className="text-sm text-muted">
          The grading plan can&apos;t be drawn: part of the earthworks reaches off the land data.
        </p>
      </Sheet>
    );
  const [x0, z0, x1] = plan.frame;
  const size = x1 - x0;
  const scaleFt = ENG_SCALES.find((ft) => (size * FT) / ft <= 5.7) ?? 1000;
  const inches = (size * FT) / scaleFt;
  const inch = scaleFt / FT; // metres of ground per inch of paper
  const stroke = inch * 0.01;
  const fs = inch * 0.09;
  const moving = edits.filter(shapesGround);
  const deepest = Math.max(plan.maxCutM, plan.maxFillM, 0.1);
  const segs = (a: Float32Array) => {
    let d = "";
    for (let i = 0; i < a.length; i += 6)
      d += `M${a[i].toFixed(2)} ${a[i + 2].toFixed(2)}L${a[i + 3].toFixed(2)} ${a[i + 5].toFixed(2)}`;
    return d;
  };
  // One label per proposed index contour, on the segment nearest the right-hand side.
  const labels = new Map<number, [number, number]>();
  const idx = plan.proposed.index;
  for (let i = 0; i < idx.length; i += 6) {
    const level = Math.round(idx[i + 1]);
    const mx = (idx[i] + idx[i + 3]) / 2;
    const mz = (idx[i + 2] + idx[i + 5]) / 2;
    const prev = labels.get(level);
    const score = (x: number, z: number) => Math.abs(x - (x0 + size * 0.82)) + Math.abs(z - (z0 + size / 2)) * 0.3;
    if (!prev || score(mx, mz) < score(prev[0], prev[1])) labels.set(level, [mx, mz]);
  }
  const cells: ReactNode[] = [];
  for (let row = 0; row < plan.n; row++)
    for (let col = 0; col < plan.n; col++) {
      const dh = plan.change[row * plan.n + col];
      if (Math.abs(dh) < 0.03) continue;
      const [r, g, b] = dh < 0 ? CUT : FILL;
      const a = 0.15 + 0.55 * Math.min(1, Math.abs(dh) / deepest);
      cells.push(
        <rect key={`${row}-${col}`} x={x0 + (col - 0.5) * plan.cell} y={z0 + (row - 0.5) * plan.cell} width={plan.cell * 1.02} height={plan.cell * 1.02} fill={`rgba(${r},${g},${b},${a.toFixed(2)})`} />,
      );
    }
  const ft3 = (m3: number) => `${num(m3 * YD3)} yd³ (${num(m3)} m³)`;
  return (
    <Sheet {...sheetProps} scale={`1″ = ${scaleFt}′-0″`}>
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
        <div className="flex min-h-0 flex-col items-start">
          <div style={{ width: `${inches}in`, height: `${inches}in` }}>
            <svg viewBox={`${x0} ${z0} ${size} ${size}`} className="h-full w-full" aria-label="Grading plan">
              <defs>
                <clipPath id="grading-frame">
                  <rect x={x0} y={z0} width={size} height={size} />
                </clipPath>
              </defs>
              <g clipPath="url(#grading-frame)">
                {cells}
                <path d={segs(plan.existing.minor)} stroke="#7d8a82" strokeWidth={stroke * 0.8} strokeDasharray={`${stroke * 5} ${stroke * 3}`} fill="none" />
                <path d={segs(plan.existing.index)} stroke="#7d8a82" strokeWidth={stroke * 1.6} strokeDasharray={`${stroke * 5} ${stroke * 3}`} fill="none" />
                <path d={segs(plan.proposed.minor)} stroke={INK} strokeWidth={stroke * 0.9} fill="none" />
                <path d={segs(plan.proposed.index)} stroke={INK} strokeWidth={stroke * 2} fill="none" />
                {boundary && <polygon points={boundary.map((p) => p.join(",")).join(" ")} fill="none" stroke={INK} strokeWidth={stroke * 2} strokeDasharray={`${stroke * 12} ${stroke * 4} ${stroke * 2} ${stroke * 4}`} />}
                {blocks.filter((b) => b.plan).map((b) => {
                  const out = outsideSize(b.plan!);
                  const c = Math.cos(b.rotation_y);
                  const s = Math.sin(b.rotation_y);
                  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
                    const lu = (u * out.w) / 2;
                    const lv = (v * out.d) / 2;
                    return `${b.position[0] + lu * c + lv * s},${b.position[2] - lu * s + lv * c}`;
                  });
                  return <polygon key={b.id} points={pts.join(" ")} fill="#d9d4c7" fillOpacity={0.85} stroke={INK} strokeWidth={stroke * 1.5} />;
                })}
                {moving.map((e, i) => {
                  const path = e.shape.kind === "path";
                  const pts: Pt[] = path ? pathLand(e.shape) : outline(e.shape);
                  const at = path ? pts[Math.floor(pts.length / 2)] : ([e.shape.x, e.shape.z] as Pt);
                  return (
                    <g key={e.id}>
                      {path ? (
                        <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={INK} strokeWidth={stroke * 1.2} strokeDasharray={`${stroke * 8} ${stroke * 3}`} />
                      ) : (
                        <polygon points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={INK} strokeWidth={stroke * 1.4} />
                      )}
                      <circle cx={at[0]} cy={at[1]} r={fs * 0.9} fill="white" stroke={INK} strokeWidth={stroke} />
                      <text x={at[0]} y={at[1]} fontSize={fs} textAnchor="middle" dominantBaseline="central" fill={INK}>{i + 1}</text>
                    </g>
                  );
                })}
                {[...labels].map(([level, [x, z]]) => (
                  <text key={level} x={x} y={z} fontSize={fs * 0.85} textAnchor="middle" dominantBaseline="central" fill={INK} stroke="white" strokeWidth={fs * 0.3} paintOrder="stroke">{level}</text>
                ))}
              </g>
              <rect x={x0} y={z0} width={size} height={size} fill="none" stroke={INK} strokeWidth={stroke} />
              {/* North arrow, top left. */}
              <g transform={`translate(${x0 + inch * 0.3} ${z0 + inch * 0.35})`}>
                <path d={`M0 ${-inch * 0.18} L${inch * 0.07} ${inch * 0.08} L0 ${inch * 0.03} L${-inch * 0.07} ${inch * 0.08}Z`} fill={INK} />
                <text y={inch * 0.2} fontSize={fs} textAnchor="middle" dominantBaseline="hanging" fill={INK}>N</text>
              </g>
            </svg>
          </div>
          <DrawingTitle title="Grading plan" scale={`1″ = ${scaleFt}′-0″ (1:${scaleFt * 12})`} barFt={niceBar(scaleFt * 1.6)} inPerFt={1 / scaleFt} />
        </div>
        <div className="min-h-0 overflow-hidden text-[10px]">
          <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Legend</h3>
          <ul className="mt-1 space-y-0.5">
            <Key swatch={<line x1={0} y1={5} x2={24} y2={5} stroke="#7d8a82" strokeWidth={1.2} strokeDasharray="4 2" />}>Existing contour, every {plan.intervalFt} ft</Key>
            <Key swatch={<line x1={0} y1={5} x2={24} y2={5} stroke={INK} strokeWidth={1.4} />}>Proposed contour (heavy every {plan.intervalFt * 5} ft, labelled)</Key>
            <Key swatch={<rect width={24} height={10} fill={`rgb(${CUT.join(",")})`} opacity={0.6} />}>Cut, darker deeper (to {num(plan.maxCutM * FT, 1)} ft)</Key>
            <Key swatch={<rect width={24} height={10} fill={`rgb(${FILL.join(",")})`} opacity={0.6} />}>Fill, darker higher (to {num(plan.maxFillM * FT, 1)} ft)</Key>
          </ul>
          <h3 className="mt-3 font-mono text-[10px] tracking-widest text-muted uppercase">Earthworks</h3>
          <table className="mt-1 w-full">
            <thead className="text-muted">
              <tr><th className="text-left font-normal">#</th><th className="text-left font-normal">Edit</th><th className="text-right font-normal">Cut yd³</th><th className="text-right font-normal">Fill yd³</th></tr>
            </thead>
            <tbody>
              {moving.map((e, i) => {
                const item = works.items.find((x) => x.id === e.id);
                return (
                  <tr key={e.id} className="border-b border-rule">
                    <td>{i + 1}</td>
                    <td className="truncate">{editLabel(e)}</td>
                    <td className="text-right tabular-nums">{item ? num(item.cutM3 * YD3) : "unknown"}</td>
                    <td className="text-right tabular-nums">{item ? num(item.fillM3 * YD3) : "unknown"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="text-muted">Total cut</dt><dd className="text-right">{ft3(works.cutM3)}</dd>
            <dt className="text-muted">Total fill</dt><dd className="text-right">{ft3(works.fillM3)}</dd>
            <dt className="text-muted">{works.netM3 >= 0 ? "Surplus to haul or spread" : "Import"}</dt><dd className="text-right font-medium">{ft3(Math.abs(works.netM3))}</dd>
            <dt className="text-muted">Ground disturbed</dt><dd className="text-right">{num(works.disturbedM2 * 10.7639)} ft² ({num(works.disturbedM2 / 4046.86, 2)} ac)</dd>
            <dt className="text-muted">Topsoil strip{depths.length ? `, ${depths.join(" / ")} cm` : ""}</dt><dd className="text-right">{works.topsoilUnknown.length === works.items.length ? "unknown" : ft3(works.topsoilM3)}</dd>
          </dl>
          <p className="mt-2 text-[9px] leading-snug text-muted">
            Contours from {demSource}, elevations in feet above the elevation data&apos;s datum, not a
            topographic survey. Volumes are bank measure on that grid; each edit is measured on
            the ground the earlier edits left. {topsoil ? `Topsoil depths from the USDA soil survey under each edit${works.topsoilUnknown.length ? ` (none given under ${works.topsoilUnknown.join(", ")})` : ""}, not a test pit.` : "The topsoil depth is a 15 cm working figure; the soil survey wasn't read."} A civil engineer confirms grades, drainage and volumes before work starts.
          </p>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore

function Key({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <svg width={24} height={10} className="shrink-0">
        {swatch}
      </svg>
      <span>{children}</span>
    </li>
  );
}
