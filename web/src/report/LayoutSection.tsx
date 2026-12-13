import { ZONES } from "../building/defensible";
import type { LayoutAnalysis } from "./layout";

/**
 * The land report's "building on this land" part: well and septic setbacks, the earthworks
 * each building's pad would take, the mapped trees in each defensible-space zone, and the heat
 * the buildings need. Each names its source or rule, and says unknown when it can't know.
 */

const CHIP: Record<"pass" | "watch" | "fail", string> = {
  pass: "bg-good-soft text-good",
  watch: "bg-warn-soft text-warn",
  fail: "bg-bad-soft text-bad",
};

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const m3 = (v: number) => `${fmt(v, v < 10 ? 1 : 0)} m³`;

export function LayoutSection({
  analysis,
  landSource,
  treeSource,
  hdd,
}: {
  analysis: LayoutAnalysis;
  landSource: string | null;
  treeSource: string | null;
  hdd: { value: number | null; source: string; station: string | null };
}) {
  const { setbacks, earthworks, fire, heating } = analysis;
  return (
    <section className="mt-10 print:break-inside-avoid">
      <h2 className="font-serif text-xl">Building on this land</h2>
      <p className="mt-1 text-sm text-muted">
        The saved layout&apos;s buildings, well and septic, measured on the land.
      </p>
      <div className="mt-4 grid gap-x-8 gap-y-6 text-sm sm:grid-cols-2 print:grid-cols-2">
        {earthworks.length > 0 && (
          <div>
            <h3 className="font-medium">Earthworks for level pads</h3>
            <table className="mt-1.5 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-rule text-left text-[11px] tracking-wide text-muted uppercase">
                  <th className="py-1 font-normal">Building</th>
                  <th className="py-1 text-right font-normal">Fall</th>
                  <th className="py-1 text-right font-normal">Cut = fill</th>
                  <th className="py-1 text-right font-normal">Deepest</th>
                  <th className="py-1 pl-3 font-normal">Soil (house)</th>
                </tr>
              </thead>
              <tbody>
                {earthworks.map((e, i) => (
                  <tr key={i} className="border-b border-rule">
                    <td className="py-1">{e.name}</td>
                    {e.pad ? (
                      <>
                        <td className="py-1 text-right tabular-nums">{fmt(e.pad.reliefM, 1)} m</td>
                        <td className="py-1 text-right tabular-nums">{m3(e.pad.cutM3)}</td>
                        <td className="py-1 text-right tabular-nums">
                          {fmt(e.pad.maxCutM, 1)} / {fmt(e.pad.maxFillM, 1)} m
                        </td>
                      </>
                    ) : (
                      <td colSpan={3} className="py-1 text-right text-muted italic">
                        unknown (no land heights here)
                      </td>
                    )}
                    <td className="py-1 pl-3">
                      {e.soil ? (
                        <>
                          <span className="font-mono">{e.soil.symbol}</span>{" "}
                          {e.soil.ratings.dwelling.rating?.toLowerCase() ?? "not rated"}
                          {e.soil.ratings.dwelling.reasons.length > 0 && (
                            <span className="block text-[11px] text-muted">
                              {e.soil.ratings.dwelling.reasons.join(", ").toLowerCase()}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted italic">unknown</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              A pad at the footprint&apos;s mean height plus 1.5 m around, where cut and fill
              balance; deepest cut / fill. From {landSource ?? "the land's elevation grid"}. Soil:
              the map unit under the building&apos;s centre, NRCS&apos;s rating for a house without
              a basement (SSURGO).
            </p>
          </div>
        )}

        {fire.buildings > 0 && (
          <div>
            <h3 className="font-medium">Defensible space</h3>
            {fire.counts ? (
              <ul className="mt-1.5 space-y-1 text-xs">
                {ZONES.map((z, i) => (
                  <li key={z.id} className="flex items-baseline gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: z.color }}
                    />
                    <span className="flex-1">
                      {z.label} <span className="text-muted">({z.range})</span>: {z.advice}
                    </span>
                    <span className="tabular-nums">
                      {fire.counts![i]} tree{fire.counts![i] === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-muted italic">
                Tree counts unknown (no tree map here).
              </p>
            )}
            <p className="mt-1 text-[11px] leading-snug text-muted">
              CAL FIRE and NFPA Firewise zones out from the walls of {fire.buildings} building
              {fire.buildings === 1 ? "" : "s"}; each tree counted in the innermost zone its crown
              reaches.{treeSource ? ` Trees: ${treeSource}.` : ""}
            </p>
          </div>
        )}

        {setbacks && (
          <div>
            <h3 className="font-medium">Well and septic setbacks</h3>
            <ul className="mt-1.5 space-y-1.5">
              {setbacks.map((c) => (
                <li key={c.id} className="text-xs leading-snug">
                  <span
                    className={`mr-1.5 inline-block w-12 rounded px-1 text-center text-[11px] capitalize ${CHIP[c.status]}`}
                  >
                    {c.status}
                  </span>
                  <span className="font-medium">{c.label}:</span> {c.value}
                  <span className="block pl-[3.6rem] text-[11px] text-muted">{c.rule}</span>
                </li>
              ))}
              {setbacks.length === 0 && (
                <li className="text-xs text-muted">Nothing to measure yet.</li>
              )}
            </ul>
          </div>
        )}

        {heating && (
          <div>
            <h3 className="font-medium">Heat the buildings need</h3>
            <div className="mt-1.5 font-serif text-2xl tabular-nums">
              {heating.kwhYear == null ? "unknown" : `${fmt(heating.kwhYear)} kWh/yr`}
            </div>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              {fmt(heating.env.ua)} W/K of heat loss ({fmt(heating.env.wallM2)} m² wall,{" "}
              {fmt(heating.env.windowM2, 1)} m² glass, {fmt(heating.env.ceilingM2)} m² ceiling, air
              changes) ×{" "}
              {hdd.value == null
                ? "heating degree days (unknown here)"
                : `${fmt(hdd.value)} °F heating degree days`}
              {hdd.station ? ` at ${hdd.station}` : ""} ({hdd.source}). Default assumptions: a
              tight, well-insulated new build. A first sizing, not an energy model.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
