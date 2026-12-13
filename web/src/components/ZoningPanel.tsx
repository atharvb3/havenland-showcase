import type { ZStatus } from "../building/zoningCheck";
import { useZoningChecks } from "./useZoningChecks";

const DOT: Record<ZStatus, string> = {
  pass: "#7cc2aa",
  watch: "#f0c27a",
  fail: "#f0806f",
  unknown: "#9a9a9a",
};

/** The layout against the district's cited rules: lot, coverage, height, spacing, ADUs,
 * setbacks line by line, and permits for grading. */
export function ZoningPanel() {
  const { site, result, zoning, checks } = useZoningChecks();
  if (!site) return null;
  return (
    <div className="space-y-1.5 border-t border-white/10 pt-2 text-xs">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Zoning check
      </div>
      {result?.status === "loading" && <p className="text-white/60">Reading the zoning…</p>}
      {result?.status === "error" && <p className="text-white/60">Zoning unknown (no API).</p>}
      {zoning && (
        <p className="text-white/75">
          {zoning.district
            ? `${zoning.district} · ${zoning.jurisdiction ?? zoning.county}`
            : zoning.status === "unzoned"
              ? `Unzoned · ${zoning.jurisdiction}`
              : zoning.status === "no_county_zoning"
                ? `No county zoning found · ${zoning.county}`
                : `Zoning unknown${zoning.county ? ` · ${zoning.county}` : ""}`}
        </p>
      )}
      {zoning?.status === "unknown" && <p className="text-white/55">{zoning.notes[0]}</p>}
      {checks && checks.length > 0 && (
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.id} className="flex items-start gap-2 leading-snug">
              <span
                className="mt-1 h-2 w-2 shrink-0 rounded-full"
                style={{ background: DOT[c.status] }}
                title={c.status}
              />
              <span className="flex-1">
                {c.label}
                <span className="block text-[11px] text-white/60">{c.found}</span>
                {c.rule && (
                  <a
                    href={c.rule.cite.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-white/45 underline decoration-dotted"
                  >
                    {c.rule.cite.section}, p. {c.rule.cite.page}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {checks && checks.length > 0 && (
        <p className="text-[11px] leading-snug text-white/45">
          From the ordinance as Havenland entered it; the county or city decides. Heights are to the
          ridge from the ground floor; coverage counts buildings only.
        </p>
      )}
    </div>
  );
}
