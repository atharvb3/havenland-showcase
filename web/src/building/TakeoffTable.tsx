import { ftIn } from "./dims";
import { outsideSize, type BuildingPlan } from "./plan";
import { COST, SLAB_M, SQFT_PER_M2, takeoff } from "./takeoff";

/**
 * The materials takeoff as a table: one column per building (and a total when there are
 * several), the quantities a builder prices from, and a rough cost at the sourced US median.
 */

const fmt = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export function TakeoffTable({ plans }: { plans: BuildingPlan[] }) {
  const rows = plans.map(takeoff);
  const total = (f: (t: (typeof rows)[number]) => number) => rows.reduce((s, t) => s + f(t), 0);
  const many = plans.length > 1;
  const priced = rows.filter((t) => t.costUsd != null);
  const gables = rows.some((t) => t.gableM2 > 0);
  const lines: [string, (t: (typeof rows)[number]) => number, string, number][] = [
    ["Floor, gross (outside face)", (t) => t.floorM2, "m²", 1],
    ["Floor, net (rooms, clear)", (t) => t.netFloorM2, "m²", 1],
    ["Slab (3½ in)", (t) => t.slabM3, "m³", 1],
    ...(rows.some((t) => t.basementWallM3 > 0)
      ? [
          [
            "Basement walls (8 in)",
            (t: (typeof rows)[number]) => t.basementWallM3,
            "m³",
            1,
          ] as (typeof lines)[number],
        ]
      : []),
    [
      gables ? "Exterior wall, net (with gable ends)" : "Exterior wall, net",
      (t) => t.extWallNetM2,
      "m²",
      0,
    ],
    ["Interior wall, one face", (t) => t.intWallM2, "m²", 0],
    ["Windows", (t) => t.windowM2, "m²", 1],
    ["Roofing (sloped, with overhang)", (t) => t.roofM2, "m²", 0],
    ["Drywall and paint", (t) => t.liningM2, "m²", 0],
    ["Ceiling insulation", (t) => t.ceilingM2, "m²", 0],
  ];
  return (
    <div className="text-xs">
      <table className="w-full border-collapse tabular-nums">
        <thead>
          <tr className="border-b border-rule text-left text-[11px] tracking-wide text-muted uppercase">
            <th className="py-1 font-normal">Quantity</th>
            {plans.map((p, i) => (
              <th key={i} className="py-1 text-right font-normal">
                {p.name}
              </th>
            ))}
            {many && <th className="py-1 text-right font-normal">Total</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map(([label, f, unit, d]) => (
            <tr key={label} className="border-b border-rule/60">
              <td className="py-0.5">{label}</td>
              {rows.map((t, i) => (
                <td key={i} className="py-0.5 text-right">
                  {fmt(f(t), d)} {unit}
                  {unit === "m²" && label.startsWith("Floor") && (
                    <span className="text-muted"> ({fmt(f(t) * SQFT_PER_M2)} ft²)</span>
                  )}
                </td>
              ))}
              {many && (
                <td className="py-0.5 text-right font-medium">
                  {fmt(total(f), d)} {unit}
                  {unit === "m²" && label.startsWith("Floor") && (
                    <span className="text-muted"> ({fmt(total(f) * SQFT_PER_M2)} ft²)</span>
                  )}
                </td>
              )}
            </tr>
          ))}
          <tr className="border-b border-rule/60">
            <td className="py-0.5">Windows · doors (outside / inside)</td>
            {rows.map((t, i) => (
              <td key={i} className="py-0.5 text-right">
                {t.windows} · {t.extDoors} / {t.intDoors}
              </td>
            ))}
            {many && (
              <td className="py-0.5 text-right font-medium">
                {total((t) => t.windows)} · {total((t) => t.extDoors)} / {total((t) => t.intDoors)}
              </td>
            )}
          </tr>
          <tr>
            <td className="py-1 font-medium">Rough cost</td>
            {rows.map((t, i) => (
              <td key={i} className="py-1 text-right">
                {t.costUsd == null ? "not priced" : `$${fmt(Math.round(t.costUsd / 1000) * 1000)}`}
              </td>
            ))}
            {many && (
              <td className="py-1 text-right font-medium">
                {priced.length
                  ? `$${fmt(Math.round(priced.reduce((s, t) => s + t.costUsd!, 0) / 1000) * 1000)}`
                  : "—"}
              </td>
            )}
          </tr>
        </tbody>
      </table>
      <p className="mt-1.5 text-[11px] leading-snug text-muted">
        Measured off the plans. Gross floor area, slab and exterior walls are to the outside face of
        the exterior walls (
        {plans
          .map((p) => {
            const o = outsideSize(p);
            return `${ftIn(o.w)} × ${ftIn(o.d)}`;
          })
          .join("; ")}{" "}
        outside); exterior wall area runs full height round the outside, plus any gable or shed-end
        triangles up to the roof, less windows and doors. Rooms, interior walls, ceilings and
        linings are measured inside the wall faces; roofing is the sloped surface out to the eaves.
        Slab at the IRC R506.1 minimum of 3½ in ({Math.round(SLAB_M * 1000)} mm); footings, framing
        and finishes aren&apos;t counted. Cost: gross floor area (
        {fmt(total((t) => (t.costUsd == null ? 0 : t.floorM2 * SQFT_PER_M2)))} ft² of finished
        space) × ${COST.usdPerSqft}/ft², the {COST.source}. {COST.regions}; greenhouses and glass
        buildings aren&apos;t priced. A first look, not a builder&apos;s bid.
      </p>
    </div>
  );
}
