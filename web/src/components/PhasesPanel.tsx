import { useMemo } from "react";
import { COST } from "../building/takeoff";
import { phaseOf, phaseTotals } from "../building/phases";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { useViewStore } from "../store/view";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const PHASES = [1, 2, 3, 4, 5];

/** A phase picker for a block or a land edit. */
export function PhaseSelect({ value, onChange }: { value: number | null | undefined; onChange: (p: number | null) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-white/70" title="Which stage of the project it's built in">Phase</span>
      <select value={value ?? 1} onChange={(e) => onChange(Number(e.target.value) === 1 ? null : Number(e.target.value))} className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]" aria-label="Phase">
        {PHASES.map((p) => <option key={p} value={p}>{p === 1 ? "1 (first)" : p}</option>)}
      </select>
    </label>
  );
} // prettier-ignore

/** In the layout panel, once anything is in a later phase: each phase's quantities. */
export function PhasesPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const base = useGroundStore((s) => s.base);
  const limit = useViewStore((s) => s.phaseLimit);
  const setLimit = useViewStore((s) => s.setPhaseLimit);
  const phased = blocks.some((b) => phaseOf(b) > 1) || edits.some((e) => phaseOf(e) > 1);
  const totals = useMemo(() => (phased ? phaseTotals(blocks, edits, base) : []), [phased, blocks, edits, base]);
  if (!phased) return null;
  const rows: [string, (t: (typeof totals)[number]) => string][] = [
    ["Buildings", (t) => (t.buildings ? `${t.buildings}, ${fmt(t.floorM2)} m²` : "–")],
    ["Rough building cost", (t) => (t.buildingUsd == null ? (t.buildings ? "not priced" : "–") : `$${fmt(Math.round(t.buildingUsd / 1000) * 1000)}${t.unpriced ? "+" : ""}`)],
    ["Earth cut / fill", (t) => (t.cutM3 + t.fillM3 > 0.5 ? `${fmt(t.cutM3)} / ${fmt(t.fillM3)} m³` : "–")],
    ["Driveway", (t) => (t.driveM ? `${fmt(t.driveM)} m` : "–")],
    ["Gravel and paving", (t) => (t.hardM2 ? `${fmt(t.hardM2)} m²` : "–")],
    ["Fencing", (t) => (t.fenceM ? `${fmt(t.fenceM)} m` : "–")],
    ["Well, septic", (t) => [t.wells && `${t.wells} well${t.wells > 1 ? "s" : ""}`, t.septic && "septic"].filter(Boolean).join(", ") || "–"],
    ["Solar", (t) => (t.solarKw ? `${fmt(t.solarKw, 1)} kW` : "–")],
  ];
  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Phases</div>
      <table className="w-full text-[11px]">
        <thead className="text-white/50"><tr><th className="text-left font-normal" />{totals.map((t) => <th key={t.phase} className="text-right font-normal">{t.phase}</th>)}</tr></thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label} className="border-t border-white/10"><td className="pr-1 text-white/60">{label}</td>{totals.map((t) => <td key={t.phase} className="text-right tabular-nums">{cell(t)}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-white/60">Show</span>
        {totals.map((t) => (
          <button key={t.phase} type="button" onClick={() => setLimit(limit === t.phase ? null : t.phase)} className={`rounded px-1.5 py-0.5 ${limit === t.phase ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 hover:bg-white/20"}`}>
            up to {t.phase}
          </button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-white/45">Buildings priced at ${COST.usdPerSqft}/ft², the {COST.source}; &quot;+&quot; where some aren&apos;t priced. Earthworks, gravel and fencing are quantities: there&apos;s no cited unit price for them yet, so their cost is unknown.</p>
    </div>
  );
} // prettier-ignore
