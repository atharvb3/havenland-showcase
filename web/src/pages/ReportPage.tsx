import { areaRecord, inUS, keeper, parcelTitle, recordAcres } from "../parcel/source";
import { formatArea, formatLength, fromLandFrame, toLandFrame } from "../parcel/geometry";
import { unitAt } from "../soils/lookup";
import { useEffect, useState } from "react";
import { api, apiUrl } from "../api/client";
import type {
  FitReport,
  FitStatus,
  Land,
  LandTrees,
  Layout,
  ParcelSlope,
  Site,
  SiteFields,
  SoilMap,
} from "../api/types";
import { SoilSection } from "../report/SoilSection";
import { LayoutSection } from "../report/LayoutSection";
import { YearRoundView } from "../components/YearRoundView";
import { TakeoffTable } from "../building/TakeoffTable";
import { layoutAnalysis } from "../report/layout";
import { DEFAULT_ASSUMPTIONS } from "../building/systems";
import { gridHeightAt, loadHeights } from "../terrain/grid";
import { computeSystems, RECS_SOURCE } from "../building/systems";
import {
  annualRainfall,
  placedWellAt,
  scaledSolar,
  solarText,
  wellReading,
} from "../building/siteInputs";
import { siteRows, sourcesOf, type Row } from "../report/rows";
import { BuyerSummary } from "../components/BuyerSummary";
import { InfoTip } from "../components/InfoTip";
import { GLOSSARY, termFor, type TermId } from "../report/glossary";
import { listingNoteOk, usSpelling } from "../report/summary";
import { fitValueUS, squareFeet, usFirst } from "../report/units";
import { siteState, verifyItems, waterRights } from "../report/verify";

/**
 * A one-site land report, made to print (or save as PDF from the browser): the parcel's aerial
 * photo, how it fits each use, every number with its source and date, the land layout's
 * systems, and what to verify in person. Route: /report/<siteId>.
 */

const STATUS: Record<FitStatus, [string, string]> = {
  pass: ["Pass", "bg-good-soft text-good"],
  watch: ["Watch", "bg-warn-soft text-warn"],
  fail: ["Fail", "bg-bad-soft text-bad"],
  unknown: ["Unknown", "bg-tint text-[#56665d]"],
};

interface Bundle {
  site: Site;
  data: SiteFields;
  fit: FitReport | null;
  layout: Layout | null;
}

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function ReportPage({ siteId }: { siteId: string }) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [land, setLand] = useState<Land | null | "loading">("loading");
  const [slope, setSlope] = useState<ParcelSlope | null>(null);
  const [soils, setSoils] = useState<SoilMap | null>(null);
  // The land's heights and mapped trees, for the layout's earthworks and fire zones.
  const [ground, setGround] = useState<{
    heightAt: (x: number, z: number) => number | null;
    source: string;
  } | null>(null);
  const [trees, setTrees] = useState<LandTrees | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const site = await api.site(siteId);
        const [data, fit, layout] = await Promise.all([
          api.siteData(siteId),
          api.fit({ lat: site.lat, lon: site.lon, siteId }).catch(() => null),
          api.getLayout({ kind: "site", id: siteId, frame: "land" }).catch(() => null),
        ]);
        if (cancelled) return;
        setBundle({ site, data, fit, layout });
        document.title = `${site.name} · Havenland land report`;
        if (site.boundary) {
          api
            .parcelSlope(siteId)
            .then((x) => !cancelled && setSlope(x))
            .catch(() => !cancelled && setSlope(null));
        }
        api
          .soilMap({ lat: site.lat, lon: site.lon, siteId })
          .then((m) => !cancelled && setSoils(m))
          .catch(() => !cancelled && setSoils(null));
        api
          .land(site.lat, site.lon)
          .then((l) => {
            if (cancelled) return;
            setLand(l);
            if (!layout?.blocks.length) return;
            loadHeights(l)
              .then((h) => {
                if (cancelled) return;
                const heightAt = gridHeightAt(h, l.dem.n, l.radius_m, l.dem.center_m);
                setGround({ heightAt, source: l.dem.source });
              })
              .catch(() => !cancelled && setGround(null));
          })
          .catch(() => !cancelled && setLand(null));
        if (layout?.blocks.some((b) => b.plan)) {
          api
            .landTrees(site.lat, site.lon)
            .then((t) => !cancelled && setTrees(t))
            .catch(() => !cancelled && setTrees(null));
        }
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  if (error) {
    return <Shell>Couldn't load this site: {error}</Shell>;
  }
  if (!bundle) {
    return <Shell>Gathering the data… (a site seen before loads in a second)</Shell>;
  }

  const { site, data, fit, layout } = bundle;
  const rows = siteRows(data);
  const sections = [...new Set(rows.map((r) => r.section))];
  const kw = (layout?.blocks ?? [])
    .filter((b) => b.type === "solar_row")
    .reduce((s, b) => s + (b.kw ?? 0), 0);
  // One rainfall for the stats and the year-round view: NOAA normals, else ERA5 (labelled).
  const rain = annualRainfall(data.growing, data.climate_10yr);
  // PVWatts scales linearly with capacity at a site: 10 kW yield × kW / 10.
  const solarYield = scaledSolar(kw, data.solar_10kw);
  // The report reads the land layout, which is in metres around the site point.
  const well = layout?.blocks.some((b) => b.type === "well")
    ? wellReading(data.groundwater, placedWellAt(layout.blocks, site, true))
    : null;
  const systems = layout?.blocks.length
    ? computeSystems({
        blocks: layout.blocks,
        precipMmYear: rain.mmYear,
        solarKwhYear: solarYield.state === "known" ? solarYield.annualKwh : null,
      })
    : null;
  const analysis = layout?.blocks.length
    ? layoutAnalysis({
        blocks: layout.blocks,
        boundary:
          ground && site.boundary
            ? site.boundary.map((p) => toLandFrame(p, site.lat, site.lon))
            : null,
        heightAt: ground?.heightAt ?? null,
        trees: trees?.trees.length ? trees.trees : null,
        hddF: data.growing.value?.heating_degree_days ?? null,
        assumptions: DEFAULT_ASSUMPTIONS,
        soilAt: soils ? (x, z) => unitAt(soils, fromLandFrame(x, z, site.lat, site.lon)) : null,
      })
    : null;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="paper min-h-full bg-[#e9ece6] py-4 sm:py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <a
          href={`/app#site=${site.id}`}
          className="py-2 text-sm text-contour underline pointer-coarse:py-3"
        >
          ← Back to the site
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded bg-contour px-4 py-1.5 text-sm text-white shadow-sm pointer-coarse:min-h-11"
        >
          Print or save as PDF
        </button>
      </div>

      <main className="mx-auto max-w-[860px] bg-sheet px-5 py-8 sm:px-12 sm:py-12 shadow-[0_1px_2px_rgba(0,0,0,.06),0_12px_40px_rgba(27,42,35,.10)] print:max-w-none print:px-0 print:py-0 print:shadow-none">
        <header className="border-b border-ink pb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <div className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
              Havenland · Land report
            </div>
            <div className="font-mono text-[11px] text-muted">prepared {today}</div>
          </div>
          <h1 className="mt-2 font-serif text-3xl leading-tight font-medium break-words sm:text-4xl">
            {site.name}
          </h1>
          <div className="mt-1 font-mono text-xs text-muted tabular-nums">
            {site.lat.toFixed(5)}°, {site.lon.toFixed(5)}°
          </div>
          <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm leading-snug sm:grid-cols-2 print:grid-cols-2">
            <Fact label="Parcel">
              {site.parcel ? (
                <>
                  About {formatArea(site.parcel.area_m2)}, {formatLength(site.parcel.perimeter_m)}{" "}
                  around{" "}
                  <span className="text-muted">
                    {site.parcel_source
                      ? `(${keeper(site.parcel_source)}'s mapped outline, not a survey)`
                      : "(drawn in Havenland, not a survey)"}
                  </span>
                </>
              ) : (
                <span className="text-muted">
                  No boundary yet: outline it in Havenland (Parcel → Look up parcel or Draw).
                </span>
              )}
            </Fact>
            {site.parcel_source && (
              <Fact label={inUS(site.parcel_source) ? "County record" : "Land register"}>
                <span className="font-mono text-[13px]">{parcelTitle(site.parcel_source)}</span>
                {site.parcel_source.acres_assessor != null &&
                  `, ${recordAcres(site.parcel_source.acres_assessor)} acres on ${areaRecord(site.parcel_source)}`}
                {site.parcel_source.zoning && (
                  <>
                    , zoned <span className="font-mono">{site.parcel_source.zoning}</span>
                    <InfoTip term="zoning" />
                  </>
                )}
                {site.parcel_source.land_use &&
                  `, assessed as ${site.parcel_source.land_use.toLowerCase()}`}{" "}
                <span className="text-muted">
                  ({site.parcel_source.source}, {site.parcel_source.retrieved_at.slice(0, 10)})
                </span>
              </Fact>
            )}
            {site.listing && (
              <Fact label="Listing">
                {site.listing.price_usd != null
                  ? `$${Math.round(site.listing.price_usd).toLocaleString("en-US")}`
                  : "price not entered"}
                , {site.listing.acres != null ? `${site.listing.acres} acres` : "acres not entered"}
                {site.listing_check?.price_per_acre != null &&
                  `, $${site.listing_check.price_per_acre.toLocaleString("en-US")} per listed acre`}{" "}
                <span className="text-muted">
                  (as entered {site.listing.entered_at.slice(0, 10)})
                </span>
                {site.listing_check?.notes.map((n) => (
                  <div key={n} className={listingNoteOk(n) ? "text-contour" : "text-brass"}>
                    {usSpelling(n)}
                  </div>
                ))}
              </Fact>
            )}
            {slope && (
              <Fact label="Slope">
                {Math.round(slope.shares[0] * 100)}% gentle (under 8°),{" "}
                {Math.round(slope.shares[1] * 100)}% moderate, {Math.round(slope.shares[2] * 100)}%
                steep, {Math.round(slope.shares[3] * 100)}% very steep (over 25°); about{" "}
                {formatArea(slope.buildable_m2)} under 15°{" "}
                <span className="text-muted">
                  ({slope.source}, {slope.retrieved_at.slice(0, 10)})
                </span>
              </Fact>
            )}
          </dl>
          <p className="mt-4 text-[11px] leading-snug text-muted">
            Every number comes from a public data source, named beside it with the date it was
            retrieved. Missing data says unknown.
          </p>
        </header>

        <BuyerSummary fit={fit} listing={site.listing_check} data={data} variant="report" />

        <section className="mt-8 grid gap-8 sm:grid-cols-[1.1fr_1fr] print:grid-cols-[1.1fr_1fr] print:break-inside-avoid">
          <figure>
            {land === "loading" ? (
              <div className="flex aspect-square items-center justify-center bg-rule/40 text-xs text-muted">
                Loading the aerial photo…
              </div>
            ) : land?.imagery ? (
              <div className="relative">
                <img
                  src={apiUrl(land.imagery.url)}
                  alt={`Aerial photo of the 1.2 km square around ${site.name}`}
                  className="aspect-square w-full object-cover"
                />
                {site.boundary && (
                  // The photo is the land square in the same frame as the 3D view, north up.
                  <svg
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    aria-label="Parcel boundary"
                  >
                    <polygon
                      points={site.boundary
                        .map((p) => {
                          const [x, z] = toLandFrame(p, site.lat, site.lon);
                          const r = land.radius_m;
                          return `${(x + r) / (2 * r)},${(z + r) / (2 * r)}`;
                        })
                        .join(" ")}
                      fill="rgba(224,165,72,0.12)"
                      stroke="#e0a548"
                      strokeWidth={2.5}
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </div>
            ) : (
              <div className="flex aspect-square items-center justify-center bg-rule/40 text-xs text-muted">
                No aerial photo here
              </div>
            )}
            {land && land !== "loading" && land.imagery && (
              <figcaption className="mt-1.5 text-[11px] leading-snug text-muted">
                1.2 × 1.2 km around the site, north up
                {site.boundary ? ", with the drawn parcel boundary" : ""}. {land.imagery.source},
                retrieved {land.retrieved_at.slice(0, 10)}.
              </figcaption>
            )}
          </figure>
          <div>
            <h2 className="font-serif text-xl">How it fits</h2>
            {fit ? (
              <ul className="mt-3 space-y-3">
                {fit.uses.map((u) => (
                  <li key={u.use} className="border-b border-rule pb-3">
                    <div className="font-medium">{u.title}</div>
                    <div className="font-mono text-[11px] text-muted tabular-nums">
                      {u.passes} pass · {u.watches} watch · {u.fails} fail
                      {u.unknowns ? ` · ${u.unknowns} unknown` : ""}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {u.checks.map((c) => (
                        <span
                          key={c.id}
                          className={`rounded px-1.5 py-0.5 text-[11px] ${STATUS[c.status][1]}`}
                          title={`${fitValueUS(c, data)}. Rule: ${usFirst(c.rule)}`}
                        >
                          {c.label}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Fit checks unavailable.</p>
            )}
            {fit && <p className="mt-3 text-[11px] leading-snug text-muted">{fit.note}</p>}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="font-serif text-xl">The land, by the numbers</h2>
          <table className="mt-3 w-full border-collapse text-sm">
            <tbody>
              {sections.map((sec) => (
                <SectionRows key={sec} name={sec} rows={rows.filter((r) => r.section === sec)} />
              ))}
            </tbody>
          </table>
        </section>

        {soils && <SoilSection site={site} map={soils} />}

        {fit && (
          <section className="mt-10 print:break-before-page">
            <h2 className="font-serif text-xl">The checks in detail</h2>
            <div className="mt-3 grid gap-x-8 gap-y-5 sm:grid-cols-2 print:grid-cols-2">
              {fit.uses.map((u) => (
                <div key={u.use} className="print:break-inside-avoid">
                  <h3 className="font-medium">{u.title}</h3>
                  <ul className="mt-1.5 space-y-1.5">
                    {u.checks.map((c) => (
                      <li key={c.id} className="text-xs leading-snug">
                        <span
                          className={`mr-1.5 inline-block w-14 rounded px-1 text-center text-[11px] ${STATUS[c.status][1]}`}
                        >
                          {STATUS[c.status][0]}
                        </span>
                        <span className="font-medium">{c.label}:</span> {fitValueUS(c, data)}
                        {c.next_step && <span className="block pl-[4.1rem]">→ {c.next_step}</span>}
                        <span className="block pl-[4.1rem] text-[11px] text-muted">
                          Rule: {usFirst(c.rule)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {systems && (
          <section className="mt-10 print:break-inside-avoid">
            <h2 className="font-serif text-xl">The plan on this land</h2>
            <p className="mt-1 text-sm text-muted">
              From the saved land layout: {layout!.blocks.length} blocks, updated{" "}
              {layout!.updated_at.slice(0, 10)}.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 print:grid-cols-3">
              <Stat
                label="Rain off the roofs"
                value={systems.harvestLYear == null ? "unknown" : gal(systems.harvestLYear)}
                unit={
                  systems.harvestLYear == null
                    ? undefined
                    : `a year (${fmt(systems.harvestLYear / 1000, 1)} m³)`
                }
                note={`${squareFeet(systems.roofM2)} of roof × ${rain.mmYear == null ? "unknown rainfall" : `${fmt(rain.mmYear / 25.4, 1)} in (${fmt(rain.mmYear)} mm) a year`} × 0.8 runoff. Rainfall: ${rain.label}${rain.retrieved ? `, ${rain.retrieved}` : ""}`}
              />
              <Stat
                label="Water need"
                value={systems.people ? gal(systems.needLYear) : "no bedrooms"}
                unit={
                  systems.people ? `a year (${fmt(systems.needLYear / 1000, 1)} m³)` : undefined
                }
                note={`${systems.people} people at 40 gal (150 L) a day (assumed)`}
              />
              <Stat
                label="Roofs cover"
                value={systems.waterCoverage == null ? "—" : `${fmt(systems.waterCoverage * 100)}%`}
                note="of the water need"
              />
              <Stat
                label="Storage"
                value={systems.storageL ? gal(systems.storageL) : "no tanks"}
                unit={systems.storageL ? `(${fmt(systems.storageL / 1000, 1)} m³)` : undefined}
                note={systems.storageDays != null ? `${fmt(systems.storageDays)} days of use` : ""}
              />
              <Stat
                label="Solar"
                value={solarText(solarYield, (n) => fmt(n))}
                note={
                  systems.solarKw
                    ? `${fmt(systems.solarKw, 1)} kW, ${solarYield.state === "known" || solarYield.state === "unknown" ? solarYield.source : "NREL PVWatts"}`
                    : ""
                }
              />
              <Stat
                label="Solar covers"
                value={systems.solarCoverage == null ? "—" : `${fmt(systems.solarCoverage * 100)}%`}
                note={`of ${systems.homes} home${systems.homes === 1 ? "" : "s"}' use, ${fmt(systems.demandKwhYear)} kWh/yr: the average US home of each one's size (${RECS_SOURCE}, assumed)`}
              />
              {well && (
                <Stat
                  label="Well, water level"
                  value={well.known ? `≈ ${fmt(well.depthFt)} ft` : "unknown"}
                  unit={well.known ? `(${fmt(well.depthM)} m) down` : undefined}
                  note={
                    well.known
                      ? `A nearby well's reading, not a test of this site: ${well.name ?? "a monitored well"}, ${fmt(well.distanceKm, 1)} km from the ${well.from}, ${well.measured ?? "date unknown"} (${well.source})`
                      : well.why
                  }
                />
              )}
            </div>
            {layout!.blocks.some((b) => b.plan) && (
              <div className="mt-6 print:break-inside-avoid">
                <h3 className="font-medium">Materials and rough cost</h3>
                <div className="mt-2 overflow-x-auto print:overflow-visible">
                  <TakeoffTable plans={layout!.blocks.filter((b) => b.plan).map((b) => b.plan!)} />
                </div>
              </div>
            )}
            {data.growing.value?.monthly && (systems.people > 0 || systems.solarKw > 0) && (
              <div className="mt-6 print:break-inside-avoid">
                <h3 className="font-medium">Year round, month by month</h3>
                <div className="mt-2 max-w-[500px]">
                  <YearRoundView
                    siteId={siteId}
                    blocks={layout!.blocks}
                    monthly={data.growing.value.monthly}
                    solar={solarYield}
                    wellLiftM={well?.known ? well.depthM : null}
                    assumptions={DEFAULT_ASSUMPTIONS}
                    theme="light"
                    source={`${data.growing.value.station} (${data.growing.source})`}
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {analysis && (
          <LayoutSection
            analysis={analysis}
            landSource={ground?.source ?? null}
            treeSource={trees?.trees.length ? trees.source : null}
            hdd={{
              value: data.growing.value?.heating_degree_days ?? null,
              source: data.growing.source,
              station: data.growing.value?.station ?? null,
            }}
          />
        )}

        <section className="mt-10 bg-brass-soft/60 px-4 py-5 sm:px-6 print:break-inside-avoid">
          <h2 className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
            Verify in person
          </h2>
          <ul className="mt-3 grid gap-x-8 gap-y-2 text-xs leading-snug sm:grid-cols-2 print:grid-cols-2">
            {verifyItems(site, data.nearby.value?.town).map((x) => (
              <li key={x.key}>
                <span className="font-medium">{x.key}.</span>{" "}
                <span className="text-muted">{x.text}</span>
                {x.term && <InfoTip term={x.term} />}
              </li>
            ))}
          </ul>
        </section>

        <Glossary terms={termsUsed(rows, site, data)} />

        <footer className="mt-10 border-t border-rule pt-4 text-[11px] leading-relaxed text-muted">
          <div className="font-mono tracking-widest uppercase">Sources</div>
          <ul className="mt-1 gap-8 sm:columns-2 print:columns-2">
            {sourcesOf(data).map((s) => (
              <li key={s.source}>
                {s.source}
                {s.retrieved && ` · ${s.retrieved}`}
              </li>
            ))}
          </ul>
          <p className="mt-2">
            Made with Havenland, from free public data. A first look, not a survey, appraisal, or
            engineering report.
          </p>
        </footer>
      </main>
    </div>
  );
}

function SectionRows({ name, rows }: { name: string; rows: ReturnType<typeof siteRows> }) {
  return (
    <>
      <tr>
        <th
          colSpan={3}
          className="pt-4 pb-1 text-left font-mono text-[11px] font-normal tracking-[0.2em] text-brass uppercase"
        >
          {name}
        </th>
      </tr>
      {rows.map((r) => (
        <tr key={r.label} className="border-t border-rule align-top print:break-inside-avoid">
          <td className="w-28 py-1.5 pr-3 text-muted sm:w-44 print:w-44">
            {r.label}
            {termFor(r.label) && <InfoTip term={termFor(r.label)!} />}
          </td>
          <td className={`py-1.5 sm:pr-3 print:pr-3 ${r.known ? "" : "text-muted italic"}`}>
            {r.value}
            {/* Phones: the source sits under the value instead of in a third column. */}
            <div className="mt-0.5 text-[11px] leading-snug text-muted not-italic sm:hidden print:hidden">
              {r.source}
              {r.retrieved && ` · ${r.retrieved}`}
            </div>
          </td>
          <td className="hidden w-56 py-1.5 text-right text-[11px] leading-snug text-muted sm:table-cell print:table-cell">
            {r.source}
            {r.retrieved && <div>{r.retrieved}</div>}
          </td>
        </tr>
      ))}
    </>
  );
}

function Stat({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  note: string;
}) {
  return (
    <div className="border-t-2 border-contour pt-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="font-serif text-2xl">{value}</div>
      {unit && <div className="text-[11px] text-muted">{unit}</div>}
      {note && <div className="text-[11px] leading-snug text-muted">{note}</div>}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center p-8 text-sm text-muted">
      {children}
    </main>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-mono text-[11px] tracking-[0.2em] text-brass uppercase">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

/** Water volumes: US gallons first, cubic metres after. */
function gal(litres: number): string {
  return `${fmt(litres / 3.785411784)} gal`;
}

/** The glossary terms this report uses (its rows, its county record, its water law). */
function termsUsed(rows: Row[], site: Site, data: SiteFields): TermId[] {
  const ids = new Set<TermId>();
  for (const r of rows) {
    const t = termFor(r.label);
    if (t && r.known) ids.add(t);
  }
  if (data.hazards.value?.wildfire_hazard_index != null) ids.add("wildfire_hazard_potential");
  if (data.growing.value?.heating_degree_days != null) ids.add("degree_days");
  if (site.parcel_source?.zoning) ids.add("zoning");
  const water = waterRights(siteState(site.parcel_source?.state, data.nearby.value?.town)).term;
  if (water) ids.add(water);
  return [...ids];
}

/** The meanings of the report's technical words, printed (the ⓘ buttons don't print). */
function Glossary({ terms }: { terms: TermId[] }) {
  if (!terms.length) return null;
  return (
    <section className="mt-10 print:break-inside-avoid">
      <h2 className="font-serif text-xl">Words used in this report</h2>
      <dl className="mt-3 grid gap-x-8 gap-y-3 text-xs leading-snug sm:grid-cols-2 print:grid-cols-2">
        {terms.map((id) => {
          const t = GLOSSARY[id];
          return (
            <div key={id} className="print:break-inside-avoid">
              <dt className="font-medium">{t.term}</dt>
              <dd className="text-muted">
                {t.definition}
                {t.link && (
                  <>
                    {" "}
                    <a
                      href={t.link.url}
                      className="text-contour underline"
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {t.link.label}
                    </a>
                    <span className="hidden print:inline"> ({t.link.url})</span>
                  </>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
