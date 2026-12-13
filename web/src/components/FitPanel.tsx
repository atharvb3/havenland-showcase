import { useState } from "react";
import type { FitStatus, SiteFields } from "../api/types";
import { fitCounts } from "../report/rows";
import { termFor } from "../report/glossary";
import { fitValueUS, usFirst } from "../report/units";
import { InfoTip } from "./InfoTip";
import type { FitState } from "./useFit";

const MARK: Record<FitStatus, [string, string, string]> = {
  // Text colours at 4.5:1 or better on the card's paper.
  pass: ["✓", "text-good", "pass"],
  watch: ["!", "text-warn", "watch"],
  fail: ["✕", "text-bad", "fail"],
  unknown: ["?", "text-muted", "unknown"],
};

/**
 * "How it fits": for each intended use, pass / watch / fail checks against this site's data.
 * The checks come from the Site Card (which shares them with the buyer's summary).
 */
export function FitPanel({ fit, data }: { fit: FitState; data?: Partial<SiteFields> | null }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="space-y-2.5 px-5 py-4">
      <h3 className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase">
        How it fits
        {fit.loading && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />}
      </h3>
      {fit.error && <p className="text-xs text-muted">Couldn't check: {fit.error}</p>}
      {fit.data && (
        <p className="flex flex-wrap gap-x-3 text-[11px] text-muted" aria-hidden>
          {(["pass", "watch", "fail", "unknown"] as const).map((s) => (
            <span key={s}>
              <span className={`font-mono font-semibold ${MARK[s][1]}`}>{MARK[s][0]}</span>{" "}
              {MARK[s][2]}
            </span>
          ))}
        </p>
      )}
      {fit.data?.uses.map((u) => (
        <div key={u.use} className="rounded border border-rule bg-card/60">
          <button
            type="button"
            onClick={() => setOpen(open === u.use ? null : u.use)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm pointer-coarse:min-h-11"
            aria-expanded={open === u.use}
          >
            <span>{u.title}</span>
            <span className="flex gap-2.5 font-mono text-xs tabular-nums" aria-hidden>
              {u.passes > 0 && <span className={MARK.pass[1]}>✓{u.passes}</span>}
              {u.watches > 0 && <span className={MARK.watch[1]}>!{u.watches}</span>}
              {u.fails > 0 && <span className={MARK.fail[1]}>✕{u.fails}</span>}
              {u.unknowns > 0 && <span className={MARK.unknown[1]}>?{u.unknowns}</span>}
            </span>
            <span className="sr-only">: {fitCounts(u)}</span>
          </button>
          {open === u.use && (
            <ul className="space-y-2.5 border-t border-rule px-3 py-2.5">
              {u.checks.map((c) => {
                const term = termFor(c.id);
                return (
                  <li key={c.id} className="grid grid-cols-[1rem_1fr] gap-1.5 text-xs leading-snug">
                    <span className={`font-mono font-semibold ${MARK[c.status][1]}`}>
                      <span aria-hidden>{MARK[c.status][0]}</span>
                      <span className="sr-only">{MARK[c.status][2]}:</span>
                    </span>
                    <span>
                      <span className="font-medium">{c.label}</span>
                      {term && <InfoTip term={term} />}: {fitValueUS(c, data)}
                      {c.next_step && (
                        <span className="mt-0.5 block text-ink">
                          <span aria-hidden className="text-contour">
                            →{" "}
                          </span>
                          <span className="sr-only">Next step: </span>
                          {c.next_step}
                        </span>
                      )}
                      <span className="mt-0.5 block text-muted">
                        Rule: {usFirst(c.rule)}
                        {c.source && ` · ${c.source}`}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
      {fit.data && <p className="text-[11px] leading-snug text-muted">{fit.data.note}</p>}
    </section>
  );
}
