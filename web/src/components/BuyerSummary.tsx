import { useState } from "react";
import type { FitReport, ListingCheck, SiteFields } from "../api/types";
import { termFor } from "../report/glossary";
import { buyerSummary, summaryHeadline, type SummaryItem } from "../report/summary";
import { fitValueUS } from "../report/units";
import { tidyNote } from "../report/rows";
import { InfoTip } from "./InfoTip";

/** Status words with their colours (4.5:1 or better on paper); the word carries the meaning. */
const STATUS_TAG: Record<SummaryItem["status"], [string, string]> = {
  fail: ["Act on", "bg-bad-soft text-bad"],
  watch: ["Check", "bg-warn-soft text-warn"],
  unknown: ["Unknown", "bg-tint text-muted"],
  ok: ["Good", "bg-good-soft text-good"],
};

/** "unknown (Overpass was busy…)" → "Overpass was busy…": the reason, without the wrapper. */
function unknownReason(value: string): string {
  const m = /^unknown \((.*)\)$/s.exec(value.trim());
  return tidyNote(m ? m[1] : value);
}

/**
 * The buyer's summary: the few things on this land that need attention, each with what to ask
 * or do next. From the fit checks and the listing check only (rule-based, no model).
 */
export function BuyerSummary({
  fit,
  loading,
  listing,
  data,
  variant = "card",
}: {
  fit: FitReport | null | undefined;
  loading?: boolean;
  listing?: ListingCheck | null;
  data?: Partial<SiteFields> | null;
  variant?: "card" | "report";
}) {
  const report = variant === "report";
  const summary = fit ? buyerSummary(fit, { listing }) : null;
  // The card shows the first few (fails and watches lead); the report shows them all.
  const [all, setAll] = useState(false);
  const FIRST = 4;
  const items = summary ? (report || all ? summary.items : summary.items.slice(0, FIRST)) : [];
  const hidden = summary ? summary.items.length - items.length : 0;

  const heading = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h2
        className={
          report
            ? "font-serif text-xl"
            : "flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase"
        }
      >
        Buyer’s summary
        {!report && loading && (
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />
        )}
      </h2>
      {summary && (
        <span className={report ? "text-sm text-muted" : "text-xs text-muted"}>
          {summaryHeadline(summary)}
        </span>
      )}
    </div>
  );

  return (
    <section
      aria-label="Buyer’s summary"
      className={report ? "mt-8 print:break-inside-avoid" : "space-y-2.5 px-5 py-4"}
    >
      {heading}
      {!summary ? (
        <p className="text-xs text-muted">
          {loading
            ? "Checking the land against what a buyer should know…"
            : "The checks couldn't run, so there's no summary yet."}
        </p>
      ) : summary.items.length === 0 ? (
        <p className={report ? "mt-2 text-sm" : "text-sm"}>
          Every check passed on the public data. Still verify the points below in person.
        </p>
      ) : (
        <ol
          className={
            report ? "mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2 print:grid-cols-2" : "space-y-2.5"
          }
        >
          {items.map((x) => (
            <Item key={x.key} x={x} data={data} report={report} />
          ))}
        </ol>
      )}
      {!report && summary && (hidden > 0 || all) && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          aria-expanded={all}
          className="text-xs text-contour underline underline-offset-2 pointer-coarse:min-h-11"
        >
          {all ? "Show fewer" : `Show ${hidden} more`}
        </button>
      )}
      {summary && summary.moreUnknowns > 0 && (
        <p className={`text-xs text-muted ${report ? "mt-2" : ""}`}>
          {summary.moreUnknowns} more check{summary.moreUnknowns === 1 ? " is" : "s are"} unknown;
          see {report ? "the checks in detail" : "How it fits, below"}.
        </p>
      )}
    </section>
  );
}

function Item({
  x,
  data,
  report,
}: {
  x: SummaryItem;
  data?: Partial<SiteFields> | null;
  report: boolean;
}) {
  const [word, cls] = STATUS_TAG[x.status];
  const value = x.check
    ? x.status === "unknown"
      ? unknownReason(x.check.value)
      : fitValueUS(x.check, data)
    : x.note;
  const term = x.check ? termFor(x.check.id) : null;
  return (
    <li
      className={`grid grid-cols-[4.25rem_1fr] gap-2 text-sm leading-snug ${report ? "print:break-inside-avoid" : ""}`}
    >
      <span
        className={`self-start rounded px-1 py-0.5 text-center text-[11px] font-medium tracking-wide uppercase ${cls}`}
      >
        {word}
      </span>
      <div className="min-w-0">
        <div>
          <span className="font-medium">{x.label}</span>
          {term && <InfoTip term={term} />}
          <span className="text-muted">: {value}</span>
        </div>
        {x.nextStep && (
          <p className="mt-0.5">
            <span aria-hidden className="text-contour">
              →{" "}
            </span>
            <span className="sr-only">Next step: </span>
            {x.nextStep}
          </p>
        )}
        {x.uses.length > 0 && x.status !== "ok" && (
          <p className="mt-0.5 text-[11px] text-muted">For: {x.uses.join(" · ")}</p>
        )}
      </div>
    </li>
  );
}
