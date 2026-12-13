import { formatArea } from "../parcel/geometry";
import { inUS, recordAcres } from "../parcel/source";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { FitReport, Site, SiteFields } from "../api/types";
import { fitCounts, siteRows, tidyNote } from "../report/rows";
import { markExtremes, markWords, NUMERIC_ROWS, type Better, type Mark } from "../report/compare";
import { floodShort } from "../report/flood";
import { termFor } from "../report/glossary";
import { realtorQuestions } from "../report/summary";
import { InfoTip } from "../components/InfoTip";

/**
 * Saved sites side by side, built for a decision: what each costs and what the county says
 * first, then how each fits each use, then every number with its source, with the best and
 * worst marked where "better" is plain. Ends with the questions to ask about each site.
 * Route: /compare?sites=<id>,<id>,…  (columns follow the order the sites were picked).
 */

interface Column {
  site: Site;
  data: SiteFields | null;
  fit: FitReport | null;
  error?: string;
}

/** One value in a row: its text, whether it's known, where it's from, and its number if any. */
interface Cell {
  text: ReactNode;
  known: boolean;
  source?: string;
  value?: number | null;
}

function idsFromUrl(): string[] {
  const raw = new URLSearchParams(window.location.search).get("sites") ?? "";
  return raw.split(",").filter(Boolean);
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const unknown = (why: string): Cell => ({ text: `unknown (${why})`, known: false });

/** The listing and the county's record: the rows a buyer weighs first. */
const DECISION_ROWS: {
  label: string;
  better?: Better;
  get: (c: Column) => Cell | null;
}[] = [
  {
    label: "Asking price",
    get: ({ site }) =>
      site.listing?.price_usd != null
        ? {
            text: usd(site.listing.price_usd),
            known: true,
            source: `The listing, as entered ${site.listing.entered_at.slice(0, 10)}`,
            value: site.listing.price_usd,
          }
        : unknown("not entered"),
  },
  {
    label: "Price per listed acre",
    better: "lower",
    get: ({ site }) =>
      site.listing_check?.price_per_acre != null
        ? {
            text: usd(site.listing_check.price_per_acre),
            known: true,
            source: "Listing price ÷ listing acres",
            value: site.listing_check.price_per_acre,
          }
        : unknown(site.listing ? "price or acres not entered" : "no listing entered"),
  },
  {
    label: "Price per mapped acre",
    better: "lower",
    get: ({ site }) =>
      site.listing_check?.price_per_mapped_acre != null
        ? {
            text: usd(site.listing_check.price_per_mapped_acre),
            known: true,
            source: "Listing price ÷ the boundary's measured acres",
            value: site.listing_check.price_per_mapped_acre,
          }
        : unknown(site.parcel ? "no listing price entered" : "no boundary"),
  },
  {
    label: "Parcel acres",
    get: ({ site }) => {
      const s = site.parcel_source;
      if (!site.parcel) return unknown("no boundary yet");
      const mapped = `${site.parcel.acres.toLocaleString("en-US", { maximumFractionDigits: 2 })} mapped`;
      return {
        text:
          s?.acres_assessor != null ? (
            <>
              {recordAcres(s.acres_assessor)} {inUS(s) ? "assessor" : "register"}
              <span className="text-muted"> · {mapped}</span>
            </>
          ) : s ? (
            `${mapped} (no ${inUS(s) ? "assessor" : "register"} acreage)`
          ) : (
            `${mapped} (drawn by hand)`
          ),
        known: true,
        source: s ? `${s.source} · ${s.retrieved_at.slice(0, 10)}` : "Drawn in Havenland",
      };
    },
  },
  {
    label: "Listing acres",
    get: ({ site }) =>
      site.listing?.acres != null
        ? {
            text: (
              <>
                {site.listing.acres}
                {site.listing_check?.vs_assessor_pct != null &&
                  Math.abs(site.listing_check.vs_assessor_pct) > 3 && (
                    <span className="text-brass">
                      {" "}
                      ({site.listing_check.vs_assessor_pct > 0 ? "+" : ""}
                      {site.listing_check.vs_assessor_pct}% vs the assessor)
                    </span>
                  )}
              </>
            ),
            known: true,
            source: `The listing, as entered ${site.listing.entered_at.slice(0, 10)}`,
          }
        : unknown("not entered"),
  },
  {
    label: "Zoning",
    get: ({ site }) =>
      site.parcel_source?.zoning
        ? {
            text: <span className="font-mono">{site.parcel_source.zoning}</span>,
            known: true,
            source: site.parcel_source.source,
          }
        : unknown(site.parcel_source ? "the parcel service doesn't give it" : "no parcel record"),
  },
  {
    label: "Septic fields",
    get: ({ fit }) => {
      const c = fit?.uses.flatMap((u) => u.checks).find((x) => x.id === "septic");
      if (!c) return null;
      return {
        text: (
          <>
            <span className="font-medium">
              {c.status === "pass"
                ? "Pass"
                : c.status === "watch"
                  ? "Watch"
                  : c.status === "fail"
                    ? "Fail"
                    : "Unknown"}
              :
            </span>{" "}
            {c.value}
          </>
        ),
        known: c.status !== "unknown",
        source: c.source ?? undefined,
      };
    },
  },
  {
    label: "Flood zone",
    get: ({ data }) => {
      if (!data) return null;
      const h = data.hazards;
      if (!h.value?.flood_zone) {
        return unknown(h.value ? "no FEMA flood map here" : tidyNote(h.note ?? "no data"));
      }
      return {
        text: floodShort(h.value.flood_zone, h.value.flood_zone_subtype, h.value.in_sfha),
        known: true,
        source: `${h.source} · ${h.retrieved_at.slice(0, 10)}`,
      };
    },
  },
];

export function ComparePage() {
  const [sites, setSites] = useState<Site[]>([]);
  const [ids, setIds] = useState<string[]>(idsFromUrl);
  const [cols, setCols] = useState<Record<string, Column>>({});

  useEffect(() => {
    document.title = "Compare sites · Havenland";
    api
      .listSites()
      .then(setSites)
      .catch(() => setSites([]));
  }, []);

  const requested = useRef(new Set<string>());
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("sites", ids.join(","));
    window.history.replaceState(null, "", url);
    for (const id of ids) {
      const site = sites.find((s) => s.id === id);
      if (!site || requested.current.has(id)) continue;
      requested.current.add(id);
      Promise.all([api.siteData(id), api.fit({ lat: site.lat, lon: site.lon, siteId: id })])
        .then(([data, fit]) => setCols((c) => ({ ...c, [id]: { site, data, fit } })))
        .catch((err: unknown) =>
          setCols((c) => ({ ...c, [id]: { site, data: null, fit: null, error: String(err) } })),
        );
    }
  }, [ids, sites]);

  // Columns for picked sites, in the order they were picked; ones still loading show their
  // name with empty cells.
  const shown: Column[] = ids.flatMap((id) => {
    if (cols[id]) return [cols[id]];
    const site = sites.find((s) => s.id === id);
    return site ? [{ site, data: null, fit: null }] : [];
  });
  // The chips: picked ones first, in column order, then the rest.
  const chips = [
    ...ids.flatMap((id) => sites.filter((s) => s.id === id)),
    ...sites.filter((s) => !ids.includes(s.id)),
  ];
  const rowsBySite = shown.map((c) => (c.data ? siteRows(c.data) : null));
  const labels = siteRows({}).map((r) => [r.section, r.label] as const);
  const uses = shown.find((c) => c.fit)?.fit?.uses.map((u) => [u.use, u.title] as const) ?? [];
  const span = shown.length + 1;

  return (
    <div className="min-h-full bg-paper">
      <header className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="shrink-0">
            <a href="/app" className="text-sm text-contour underline">
              ← Havenland
            </a>
            <h1 className="mt-1 font-serif text-3xl">Compare sites</h1>
          </div>
          <div
            className="flex min-w-0 flex-wrap gap-1.5 sm:justify-end"
            role="group"
            aria-label="Sites to compare (columns follow the order you pick them)"
          >
            {chips.map((s) => {
              const at = ids.indexOf(s.id);
              const on = at >= 0;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setIds(on ? ids.filter((i) => i !== s.id) : [...ids, s.id])}
                  aria-pressed={on}
                  title={on ? `Column ${at + 1}: ${s.name} (click to remove)` : `Add ${s.name}`}
                  className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-3 py-1 text-xs sm:max-w-64 pointer-coarse:min-h-11 pointer-coarse:px-4 ${on ? "border-contour bg-contour text-on-contour" : "border-rule bg-card hover:border-contour"}`}
                >
                  {on ? (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-on-contour/90 text-[11px] font-semibold text-contour">
                      {at + 1}
                    </span>
                  ) : (
                    <span aria-hidden>+</span>
                  )}
                  <span className="truncate">{s.name}</span>
                </button>
              );
            })}
            {!sites.length && <span className="text-sm text-muted">No saved sites yet.</span>}
          </div>
        </div>
      </header>

      <main>
        {shown.length === 0 ? (
          <p className="mx-auto max-w-7xl px-4 py-10 text-muted sm:px-6">
            Pick two or more saved sites above to compare them.
          </p>
        ) : (
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
            <div className="relative overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className="w-32 sm:w-48">
                      <span className="sr-only">Measure</span>
                    </th>
                    {shown.map((c, i) => (
                      <th key={c.site.id} className="min-w-56 px-3 pb-3 text-left align-bottom">
                        <div className="font-mono text-[11px] font-normal tracking-[0.2em] text-brass">
                          {i + 1}
                        </div>
                        <div className="font-serif text-xl font-medium break-words">
                          {c.site.name}
                        </div>
                        <div className="font-mono text-[11px] font-normal text-muted">
                          {c.site.lat.toFixed(4)}°, {c.site.lon.toFixed(4)}°
                        </div>
                        <div className="text-xs font-normal text-muted">
                          {c.site.parcel
                            ? `About ${formatArea(c.site.parcel.area_m2)}`
                            : "Parcel not outlined"}
                        </div>
                        <a
                          href={`/report/${c.site.id}`}
                          className="text-xs font-normal text-contour underline"
                        >
                          Land report
                        </a>
                        {c.error && <div className="text-xs text-bad">{c.error}</div>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <SectionHead span={span}>The listing and the county</SectionHead>
                  {DECISION_ROWS.map((r) => {
                    const cells = shown.map((c) => r.get(c));
                    const marks = r.better
                      ? markExtremes(
                          cells.map((x) => x?.value ?? null),
                          r.better,
                        )
                      : cells.map(() => null);
                    return (
                      <ValueRow
                        key={r.label}
                        label={r.label}
                        cells={shown.map((c, j) => ({
                          id: c.site.id,
                          cell: cells[j],
                          mark: marks[j],
                          better: r.better,
                        }))}
                      />
                    );
                  })}

                  <SectionHead span={span}>How it fits</SectionHead>
                  {uses.map(([use, title]) => (
                    <tr key={use} className="border-t border-rule">
                      <td className="sticky left-0 z-[1] bg-paper py-2 pr-3 text-muted">{title}</td>
                      {shown.map((c) => {
                        const u = c.fit?.uses.find((x) => x.use === use);
                        return (
                          <td key={c.site.id} className="px-3 py-2">
                            {u ? (
                              <>
                                <span className="font-mono text-xs tabular-nums" aria-hidden>
                                  <span className="text-good">✓{u.passes}</span>{" "}
                                  <span className="text-warn">!{u.watches}</span>{" "}
                                  <span className="text-bad">✕{u.fails}</span>
                                  {u.unknowns > 0 && (
                                    <span className="text-muted"> ?{u.unknowns}</span>
                                  )}
                                </span>
                                <span className="sr-only">{fitCounts(u)}</span>
                              </>
                            ) : (
                              <span className="text-muted">…</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {uses.length > 0 && (
                    <tr>
                      <td />
                      <td colSpan={shown.length} className="px-3 pt-1 text-[11px] text-muted">
                        ✓ pass · ! watch · ✕ fail · ? unknown
                      </td>
                    </tr>
                  )}

                  {labels.map(([section, label], i) => {
                    const numeric = NUMERIC_ROWS[label];
                    const marks = numeric
                      ? markExtremes(
                          shown.map((c) => (c.data ? numeric.get(c.data) : null)),
                          numeric.better,
                        )
                      : shown.map(() => null);
                    return (
                      <Fragment key={label}>
                        {(i === 0 || labels[i - 1][0] !== section) && (
                          <SectionHead span={span}>{section}</SectionHead>
                        )}
                        <ValueRow
                          label={label}
                          cells={shown.map((c, j) => {
                            const row = rowsBySite[j]?.find((x) => x.label === label);
                            return {
                              id: c.site.id,
                              cell: row
                                ? {
                                    text: row.value,
                                    known: row.known,
                                    source: `${row.source}${row.retrieved ? ` · ${row.retrieved}` : ""}`,
                                  }
                                : null,
                              mark: marks[j],
                              better: numeric?.better,
                            };
                          })}
                        />
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-xs text-muted">
              “Lowest” and “highest” mark the best and worst only where one direction is plainly
              better (price per acre, depth to water, wildfire chance, solar yield, frost-free
              days). Each value shows its source on hover; the land report lists them all. Unknown
              means the source had no answer, never a guess.
            </p>

            <section className="mt-10" aria-labelledby="questions">
              <h2 id="questions" className="font-serif text-2xl">
                Questions for the realtor
              </h2>
              <p className="mt-1 text-sm text-muted">
                From each site's watch, fail and unknown checks: what to ask before you make an
                offer.
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((c, i) => {
                  const qs = c.fit ? realtorQuestions(c.fit, c.site.listing_check) : null;
                  return (
                    <div
                      key={c.site.id}
                      className="rounded-xl border border-rule bg-sheet px-4 py-3.5 shadow-sm"
                    >
                      <div className="font-mono text-[11px] tracking-[0.2em] text-brass">
                        {i + 1}
                      </div>
                      <h3 className="font-serif text-lg leading-tight break-words">
                        {c.site.name}
                      </h3>
                      {qs == null ? (
                        <p className="mt-2 text-sm text-muted">
                          {c.error ? "Couldn't load this site's checks." : "Loading…"}
                        </p>
                      ) : qs.length === 0 ? (
                        <p className="mt-2 text-sm text-muted">
                          No checks flagged. Still verify water rights, zoning, septic and the
                          boundary in person.
                        </p>
                      ) : (
                        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-snug marker:text-muted">
                          {qs.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ol>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function SectionHead({ span, children }: { span: number; children: ReactNode }) {
  return (
    <tr>
      <td
        colSpan={span}
        className="pt-5 pb-1 font-mono text-[11px] tracking-[0.2em] text-brass uppercase"
      >
        {children}
      </td>
    </tr>
  );
}

function ValueRow({
  label,
  cells,
}: {
  label: string;
  cells: { id: string; cell: Cell | null; mark: Mark; better?: Better }[];
}) {
  const term = termFor(label);
  return (
    <tr className="border-t border-rule align-top">
      <td className="sticky left-0 z-[1] bg-paper py-1.5 pr-3 text-muted">
        {label}
        {term && <InfoTip term={term} />}
      </td>
      {cells.map(({ id, cell, mark, better }) => (
        <td
          key={id}
          className={`px-3 py-1.5 ${cell && !cell.known ? "text-muted italic" : ""} ${
            mark === "best" ? "bg-[#e3f0e8]" : mark === "worst" ? "bg-bad-soft" : ""
          }`}
          title={cell?.source ?? ""}
        >
          {cell ? cell.text : <span className="text-muted">…</span>}
          {mark && better && (
            <span
              className={`ml-1.5 inline-block rounded px-1 py-px align-[1px] text-[11px] font-medium tracking-wide not-italic uppercase ${
                mark === "best" ? "bg-[#cfe6d8] text-good" : "bg-bad-soft text-bad"
              }`}
            >
              {mark === "best" ? "Best" : "Worst"} · {markWords(mark, better)}
            </span>
          )}
        </td>
      ))}
    </tr>
  );
}
