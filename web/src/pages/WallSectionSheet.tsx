import { ftIn } from "../building/dims";
import { FLOOR_DEPTH, storeys, type BuildingPlan } from "../building/plan";
import { ASSEMBLY, wallSection, type PartKind, type Pt } from "../building/wallSection";
import { DrawingTitle, Sheet } from "./SheetParts";
import { DETAIL_SCALES, niceBar } from "./scales";

/**
 * Sheet A-30x: a building's typical exterior wall section, footing to roof, on its own heights,
 * with numbered keynotes citing the IRC sections each layer answers to, and the site's notes
 * for the foundation.
 */

const IN_PER_M = 39.3701;
const INK = "#1b2a23";
type SheetProps = Omit<Parameters<typeof Sheet>[0], "children" | "scale">;

/** The site's facts for the foundation, worded on the packet page (soil, winters, radon). */
export interface SiteNotes {
  soil: string;
  winter: string;
  radon: string;
  radonZone: number | null;
  /** The code footing depth for frost where a state sets one by county, else who sets it. */
  frostLine: string;
  designAfi: string;
}

const FILL: Record<PartKind, string> = {
  concrete: "url(#ws-concrete)",
  gravel: "url(#ws-gravel)",
  earth: "url(#ws-earth)",
  wood: "#e9dcc0",
  insulation: "url(#ws-batt)",
  gypsum: "#f4f2ee",
  sheathing: "#d9c7a0",
  siding: "#c9b892",
  roofing: "#56665d",
};

/** The drawing's box on the sheet, inches. */
const BOX_W = 4.6;
const BOX_H = 6.3;

/** "standing_seam" → "Standing seam", to start a keynote. */
const matName = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");

export function WallSectionSheet({
  plan,
  site,
  sheetProps,
}: {
  plan: BuildingPlan;
  site: SiteNotes;
  sheetProps: SheetProps;
}) {
  const ws = wallSection(plan);
  const { x0, x1, y0, y1 } = ws.bounds;
  const rail = 0.9; // metres right of the drawing for the keynote tags, at 1:r
  const sc =
    DETAIL_SCALES.find(([r]) => ((x1 - x0) * IN_PER_M) / r + 0.9 <= BOX_W && ((y1 - y0) * IN_PER_M) / r <= BOX_H) ??
    DETAIL_SCALES[DETAIL_SCALES.length - 1];
  const [r, label] = sc;
  const mPerIn = r / IN_PER_M;
  const fs = 0.085 * mPerIn;
  const sw = 0.008 * mPerIn;
  const scale = `${label} (1:${r})`;
  const pitch = plan.roof.pitch_deg;
  const flat = plan.roof.type === "flat" || pitch <= 0;
  const basement = plan.basement != null;
  const multi = storeys(plan) > 1;
  const m = plan.materials;

  // Keynotes, top down; only those whose part is drawn.
  const notes: [string, string][] = (
    [
      ["roof", `${matName(m.roof)} roofing over underlayment (IRC R905) on 7/16 in roof sheathing.`],
      ["truss", flat ? "Roof joists; a low-slope roof drains at ¼ in per foot at least (R905)." : `Roof trusses or rafters at ${pitch}° (${(12 * Math.tan((pitch * Math.PI) / 180)).toFixed(1)}:12), heel on the double top plate; sized by the truss maker or IRC R802.`],
      ["fascia", `${ftIn(plan.roof.overhang)} overhang: 2×6 fascia and a vented soffit.`],
      ["ceiling", "Ceiling insulation, drawn to show its place: its R-value is the energy code's for the site's climate zone (IRC N1102.1, Table N1102.1.3). Vent the attic (R806), with baffles at the eave."],
      ["plates", "Double top plate (R602.3.2)."],
      ...(multi ? [["floor", `Floor framing between storeys, ${ftIn(FLOOR_DEPTH)} with the ceiling below: rim board, 2×10 joists, ¾ in subfloor (R502).`]] : []),
      ["siding", `${matName(m.exterior)} on a ¾ in rainscreen gap (furring), flashed at every opening (R703.4).`],
      ["wrb", "Water-resistive barrier (R703.2) over 7/16 in wood structural panel sheathing (bracing per R602.10)."],
      ["wall", `2×6 studs at 16 in on centre (Table R602.3(5)) with cavity insulation per N1102; ½ in gypsum board inside (R702.3). Walls ${ftIn(plan.wall_height)} floor to ceiling.`],
      ...(basement ? [["floor0", "Ground floor framing over the basement: rim board, joists, subfloor (R502)."]] : []),
      ["sill", "2×6 pressure-treated sill plate (R317.1) on a sill gasket; ½ in anchor bolts embedded 7 in, at most 6 ft apart and within 12 in of each plate end (R403.1.6)."],
      ["foundation", basement ? "8 in concrete basement wall (R404.1), damp-proofed outside below grade (R406.1)." : "8 in concrete stem wall (R404.1), its top at least 6 in above finished grade (R404.1.6)."],
      ...(basement ? [["damp", "Damp-proofing from the footing to finished grade (R406.1)."]] : []),
      ["slab", `3½ in concrete ${basement ? "basement floor" : "slab"} (R506.1) on a 6-mil vapor retarder (R506.2.3) over 4 in of gravel or sand (R506.2.2).`],
      ["footing", "Concrete footing at least 6 in thick (R403.1.1) on undisturbed soil, at least 12 in below grade and below the frost line the building department sets (R403.1.4); its width per Table R403.1(1) for the soil."],
      ...(basement ? [["drain", "Footing drain in gravel, to daylight or a sump (R405.1)."]] : []),
    ] as [string, string][]
  ).filter(([k]) => ws.anchors[k]);

  // Tags on a rail right of the drawing, each at its anchor's height, nudged apart.
  const gap = fs * 2.1;
  const tags = notes
    .map(([k], i) => ({ k, n: i + 1, a: ws.anchors[k] as Pt }))
    .sort((p, q) => q.a[1] - p.a[1]);
  const placed = tags.reduce<(typeof tags[number] & { y: number })[]>(
    (out, t) => [...out, { ...t, y: Math.min(t.a[1], (out.at(-1)?.y ?? Infinity) - gap) }],
    [],
  );
  const yMin = Math.min(y0, ...placed.map((t) => t.y - gap));
  const w = x1 - x0 + rail;
  const h = y1 - yMin;
  const railX = x1 + rail * 0.55;

  return (
    <Sheet {...sheetProps} scale={scale}>
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
        <div className="flex min-h-0 flex-col">
          <svg viewBox={`${x0} ${-y1} ${w} ${h}`} style={{ width: `${w / mPerIn}in`, height: `${h / mPerIn}in` }} role="img" aria-label={`Typical wall section of ${plan.name}`}>
            <defs>
              <pattern id="ws-concrete" width={0.06} height={0.06} patternUnits="userSpaceOnUse">
                <rect width={0.06} height={0.06} fill="#d4d6d2" />
                <circle cx={0.015} cy={0.02} r={0.004} fill="#8d938e" />
                <circle cx={0.045} cy={0.048} r={0.003} fill="#8d938e" />
                <path d="M0.035 0.01 l0.008 0.006 l-0.009 0.003 z" fill="#8d938e" />
              </pattern>
              <pattern id="ws-gravel" width={0.04} height={0.04} patternUnits="userSpaceOnUse">
                <rect width={0.04} height={0.04} fill="#ece6d8" />
                <circle cx={0.01} cy={0.012} r={0.006} fill="none" stroke="#9a9078" strokeWidth={0.002} />
                <circle cx={0.03} cy={0.03} r={0.007} fill="none" stroke="#9a9078" strokeWidth={0.002} />
              </pattern>
              <pattern id="ws-earth" width={0.12} height={0.12} patternUnits="userSpaceOnUse">
                <rect width={0.12} height={0.12} fill="#efe9dc" />
                <path d="M0 0.12 L0.12 0 M-0.03 0.03 L0.03 -0.03 M0.09 0.15 L0.15 0.09" stroke="#b9ab8c" strokeWidth={0.003} />
              </pattern>
              <pattern id="ws-batt" width={0.14} height={0.06} patternUnits="userSpaceOnUse">
                <rect width={0.14} height={0.06} fill="#fbeee6" />
                <path d="M0 0.03 Q0.0175 0 0.035 0.03 T0.07 0.03 T0.105 0.03 T0.14 0.03" fill="none" stroke="#c98f7b" strokeWidth={0.003} />
              </pattern>
            </defs>
            <g transform="scale(1 -1)">
              {ws.parts.map((p, i) => (
                <polygon key={i} points={p.pts.map((q) => q.join(",")).join(" ")} fill={FILL[p.kind]} stroke={p.kind === "earth" ? "none" : INK} strokeWidth={sw * 0.6} />
              ))}
              {ws.lines.map((l, i) => (
                <polyline key={i} points={l.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={l.kind === "damp" ? "#1b2a23" : "#2e6ea0"} strokeWidth={l.kind === "damp" ? sw * 2 : sw * 1.2} strokeDasharray={l.kind === "vapor" ? `${sw * 4} ${sw * 2}` : undefined} />
              ))}
              {/* Anchor bolt with its washer and nut. */}
              <line x1={ws.bolt.x} y1={ws.bolt.y0} x2={ws.bolt.x} y2={ws.bolt.y1} stroke={INK} strokeWidth={0.0127} />
              <line x1={ws.bolt.x} y1={ws.bolt.y0} x2={ws.bolt.x + 0.05} y2={ws.bolt.y0} stroke={INK} strokeWidth={0.0127} />
              {ws.drain && <circle cx={ws.drain[0]} cy={ws.drain[1]} r={0.05} fill="white" stroke={INK} strokeWidth={sw} />}
              {/* Finished grade. */}
              <line x1={x0} y1={ws.grade} x2={ASSEMBLY.siding + ASSEMBLY.rainscreen} y2={ws.grade} stroke={INK} strokeWidth={sw * 2.5} />
              {/* Break line where the section stops inside. */}
              <path d={`M${x1} ${y0} V${(y0 + y1) / 2 - 0.08} l0.04 0.04 l-0.08 0.08 l0.04 0.04 V${y1}`} fill="none" stroke={INK} strokeWidth={sw} />
              {/* Leaders to the keynote tags. */}
              {placed.map((t) => (
                <polyline key={t.k} points={`${t.a[0]},${t.a[1]} ${railX - fs * 1.2},${t.y} ${railX - fs * 0.75},${t.y}`} fill="none" stroke={INK} strokeWidth={sw * 0.7} />
              ))}
              {placed.map((t) => (
                <circle key={`d-${t.k}`} cx={t.a[0]} cy={t.a[1]} r={sw * 1.8} fill={INK} />
              ))}
            </g>
            {placed.map((t) => (
              <g key={`t-${t.k}`}>
                <circle cx={railX} cy={-t.y} r={fs * 0.75} fill="white" stroke={INK} strokeWidth={sw} />
                <text x={railX} y={-t.y} fontSize={fs} textAnchor="middle" dominantBaseline="central" fill={INK} fontWeight={600}>{t.n}</text>
              </g>
            ))}
            {ws.levels.map((l) => (
              <text key={l.label} x={x1 - 0.05} y={-l.y - fs * 0.4} fontSize={fs * 0.9} textAnchor="end" fill="#56665d">{l.label} {ftIn(l.y)}</text>
            ))}
            <text x={x0 + 0.05} y={-ws.grade - fs * 0.4} fontSize={fs * 0.9} fill="#56665d">Finished grade {ftIn(ws.grade)}</text>
          </svg>
          <DrawingTitle title="Typical exterior wall section" scale={scale} barFt={niceBar((r / 12) * 1.6)} inPerFt={12 / r} />
        </div>
        <div className="min-h-0 space-y-2 overflow-hidden text-[9.5px] leading-tight">
          <div>
            <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Keynotes</h3>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
              {notes.map(([k, text]) => <li key={k}>{text}</li>)}
            </ol>
          </div>
          <div>
            <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">From the site</h3>
            <ul className="mt-0.5 space-y-0.5">
              <li>Soil: {site.soil}.</li>
              <li>Winter: {site.winter}.</li>
              <li>Frost line: {site.frostLine}.</li>
              <li>Radon: {site.radon}.{site.radonZone === 1 ? " Zone 1: radon-resistant construction per IRC Appendix F (gas-permeable layer under the slab, sealed slab, vent pipe) is advised." : ""}</li>
            </ul>
          </div>
          <div className="text-muted">
            <h3 className="font-mono text-[10px] tracking-widest uppercase">Notes</h3>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
              <li>A typical section to start from, on this plan&apos;s heights and roof: the assembly matches the plans&apos; 200 mm ({ftIn(0.2)}) exterior walls. The builder, the truss maker and the building department set the final one.</li>
              <li>Levels are above the ground floor&apos;s finished floor. Grade is drawn 6 in under the foundation&apos;s top, the least R404.1.6 allows; the site plan&apos;s pad sets the real one.</li>
              <li>Footing width and the ceiling insulation&apos;s depth are drawn to show their place; the code tables cited size them.</li>
            </ol>
          </div>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore
