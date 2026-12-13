import { useMemo } from "react";
import type { Block, LayoutVersion } from "../api/types";
import { delta, layoutSummary, type SummaryRow } from "../building/summary";
import type { HeightAt, LandEdit } from "../terrain/edits";
import { Sheet } from "./SheetParts";

type SheetProps = Omit<Parameters<typeof Sheet>[0], "children" | "scale">;

const num = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/** A value in US units first, as the rest of the packet. */
function us(v: number, unit: SummaryRow["unit"], signed = false) {
  const sign = signed && v > 0 ? "+" : "";
  if (unit === "m") return `${sign}${num(v * 3.28084)} ft`;
  if (unit === "m²") return `${sign}${num(v * 10.7639)} ft²`;
  if (unit === "m³") return `${sign}${num(v * 1.30795)} yd³`;
  return `${sign}${num(v, unit === "%" || unit === "kW" ? 1 : 0)}${unit ? ` ${unit}` : ""}`;
}

/** Sheet G-003: the saved layout beside each saved version of it. */
export function VersionsSheet({
  blocks,
  edits,
  versions,
  base,
  sheetProps,
}: {
  blocks: Block[];
  edits: LandEdit[];
  versions: LayoutVersion[];
  base: HeightAt | null;
  sheetProps: SheetProps;
}) {
  const shown = versions.slice(0, 4);
  const columns = useMemo(
    () => [
      { name: "This layout", rows: layoutSummary(blocks, edits, base) },
      ...shown.map((v) => ({ name: v.name, rows: layoutSummary(v.layout.blocks, v.layout.land_edits ?? [], base) })),
    ],
    [blocks, edits, base, shown],
  );
  const ref = columns[0].rows;
  const rows = ref.map((_, i) => i).filter((i) => columns.some((c) => c.rows[i].value !== 0));
  return (
    <Sheet {...sheetProps} scale="None">
      <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Options compared</h3>
      <table className="mt-2 w-full text-[10px]">
        <thead>
          <tr className="border-b-2 border-ink"><th className="py-1 text-left font-normal" />{columns.map((c, i) => <th key={i} className="px-2 py-1 text-right font-medium">{c.name}{i > 0 && <span className="block font-normal text-muted">{shown[i - 1].created_at.slice(0, 10)}</span>}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={ref[i].key} className="border-b border-rule">
              <td className="py-0.5 pr-2 text-muted">{ref[i].label}</td>
              {columns.map((c, j) => {
                const r = c.rows[i];
                const d = j ? delta(r.value, ref[i].value) : null;
                return (
                  <td key={j} className="px-2 py-0.5 text-right tabular-nums">
                    {r.value == null ? <span className="text-muted">unknown</span> : us(r.value, r.unit)}
                    {d != null && Math.abs(d) > 1e-6 && <span className="block text-muted">{us(d, r.unit, true)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[9px] leading-snug text-muted">
        The saved layout and the versions kept of it{versions.length > shown.length ? ` (the ${shown.length} newest of ${versions.length})` : ""}, each measured the same way: buildings from their plans, coverage from footprints and surfaces, earthworks on the USGS elevation grid with each edit on the ground the earlier ones left. Changes are against this layout. Costs aren&apos;t compared.
      </p>
    </Sheet>
  );
} // prettier-ignore
