import { keeper, parcelTitle } from "../parcel/source";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { api, apiUrl } from "../api/client";
import type { Block, Land, Layout, LayoutVersion, Site, SiteFields, SoilMap } from "../api/types";
import { Blueprint, PowerMark } from "../building/Blueprint";
import { electrical, powerLayout, type PowerSymbol } from "../building/electrical";
import { anchorBolts, footingRing } from "../building/foundation";
import { DIM_CONVENTION, ftIn, markPoint, planDimChains, type DimChain } from "../building/dims";
import {
  EXTERIOR_WALL,
  floorName,
  grossFloorArea,
  levelPlans,
  storeys,
  INTERIOR_WALL,
  outsideSize,
  planWarnings,
  type BuildingPlan,
  type Side,
} from "../building/plan";
import { MARK_ORDER, schedules } from "../building/schedules";
import { remodelDiff } from "../building/remodel";
import { SEPTIC, septicParts } from "../building/septic";
import { buildingFootprint, buildingToLine, setbackChecks } from "../building/setbacks";
import { frameOf, inFrame, siteDetailFrame, type Frame } from "../building/siteFrame";
import { HOMESTEAD_LABEL, homesteadFootprint } from "../building/sizes";
import { elevation, roofPlan, section, type Shape, type View } from "../building/elevations";
import { formatArea, fromLandFrame, toLandFrame } from "../parcel/geometry";
import { unitAt } from "../soils/lookup";
import { siteRows } from "../report/rows";
import { gridHeightAt, loadHeights } from "../terrain/grid";
import {
  outline,
  pathLand,
  shapesGround,
  type EasementEdit,
  type NoteEdit,
} from "../terrain/edits";
import { surveyTopsoil } from "../soils/topsoil";
import { DrawingTitle, Sheet } from "./SheetParts";
import { ARCH_SCALES, ENG_SCALES, niceBar } from "./scales";
import { GradingSheet } from "./GradingSheet";
import { VersionsSheet } from "./VersionsSheet";
import { InteriorSheet, ROOMS_PER_SHEET, type InteriorRoomRef } from "./InteriorSheet";
import { WallSectionSheet, type SiteNotes } from "./WallSectionSheet";
import { INTERIOR_ROOMS } from "../building/interiorElevations";
import { hasGrading } from "../terrain/grading";

/**
 * A permit-prep drawing set for a licensed professional to review: a cover with the sheet
 * index, the site plan with setbacks, a floor plan per building with its door, window and
 * room schedules, and the site conditions a plan reviewer asks about, each with its source.
 * Route: /packet/<siteId>. Everything comes from the saved site, its land layout and the
 * public data on the Site Card; nothing is a survey or an engineered design.
 */

type Pt = [number, number];

const fmt = (n: number, d = 1) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const FT_PER_M = 3.28084;
const IN_PER_M = 39.3701;
const ft2 = (m2: number) => Math.round(m2 * 10.7639).toLocaleString("en-US");

/**
 * Print: US Letter landscape, one sheet per page. A sheet fills the page box (the title block
 * on the bottom edge); drawings with a stated scale are sized in inches, true to scale when
 * printed at 100%, and every scaled drawing has a bar for prints at other sizes.
 */
const PRINT_CSS = `
@page { size: letter landscape; margin: 0.25in; }
@media print {
  html, body { background: white !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

interface Bundle {
  site: Site;
  data: SiteFields;
  layout: Layout | null;
}

export function PacketPage({ siteId }: { siteId: string }) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heightAt, setHeightAt] = useState<((x: number, z: number) => number | null) | null>(null);
  // The elevation grid's datum and source, for the grading plan's contours.
  const [dem, setDem] = useState<{ center: number; source: string } | null>(null);
  // Saved versions of the land layout, compared on their own sheet.
  const [versions, setVersions] = useState<LayoutVersion[]>([]);
  // The soil survey, so the drain field is rated by the soil under it.
  const [soils, setSoils] = useState<SoilMap | null>(null);
  // Phones: whole sheets zoomed to the window, or full size to scroll sideways.
  const [fit, setFit] = useState(false);
  const zoom = useSheetZoom();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const site = await api.site(siteId);
        const [data, layout] = await Promise.all([
          api.siteData(siteId),
          api.getLayout({ kind: "site", id: siteId, frame: "land" }).catch(() => null),
        ]);
        if (cancelled) return;
        setBundle({ site, data, layout });
        api
          .listVersions({ kind: "site", id: siteId, frame: "land" })
          .then((v) => !cancelled && setVersions(v))
          .catch(() => {});
        document.title = `${site.name} · Havenland permit packet`;
        // The soil survey: the drain field's soil, and the topsoil depth under earthworks.
        if (
          layout?.blocks.some((b) => b.type === "septic") ||
          layout?.land_edits?.some(shapesGround)
        ) {
          api
            .soilMap({ lat: site.lat, lon: site.lon, siteId })
            .then((m) => !cancelled && setSoils(m))
            .catch(() => {});
        }
        api
          .land(site.lat, site.lon)
          .then((l: Land) => loadHeights(l).then((h) => ({ l, h })))
          .then(({ l, h }) => {
            if (!cancelled) {
              const f = gridHeightAt(h, l.dem.n, l.radius_m, l.dem.center_m);
              setHeightAt(() => f);
              setDem({ center: l.dem.center_m, source: l.dem.source });
            }
          })
          .catch(() => {});
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  if (error)
    return <main className="p-8 text-sm text-muted">Couldn&apos;t load this site: {error}</main>;
  if (!bundle) return <main className="p-8 text-sm text-muted">Gathering the drawings…</main>;

  const { site, data, layout } = bundle;
  const blocks = layout?.blocks ?? [];
  const buildings = blocks.filter((b) => b.plan);
  const boundary = site.boundary?.map((p) => toLandFrame(p, site.lat, site.lon)) ?? null;
  const soilRating = mainSoil(data)?.septic_rating ?? null;
  const setbacks =
    blocks.some((b) => b.type === "well" || b.type === "septic") || (boundary && buildings.length)
      ? setbackChecks({
          blocks,
          boundary,
          heightAt,
          septicRating: soilRating,
          soilAt: soils
            ? (x: number, z: number) => unitAt(soils, fromLandFrame(x, z, site.lat, site.lon))
            : null,
        })
      : [];
  const today = new Date().toISOString().slice(0, 10);
  const edits = layout?.land_edits ?? [];
  const notes = edits.filter((e): e is NoteEdit => e.type === "note");
  const easements = edits.filter((e): e is EasementEdit => e.type === "easement");
  // The detail view: the placed blocks and 25 m around, out to nearby property lines, and out
  // to any notes pinned on the land (with room for the north arrow) so their markers show.
  const detailFrame = notes.reduce<Frame>(
    (f, n) => [
      Math.min(f[0], n.shape.x - 20),
      Math.min(f[1], n.shape.z - 20),
      Math.max(f[2], n.shape.x + 20),
      Math.max(f[3], n.shape.z + 20),
    ],
    siteDetailFrame(blocks, boundary),
  );
  // The site plan at the largest engineering scale that fits its space on the sheet.
  const frameFt =
    Math.max(detailFrame[2] - detailFrame[0], detailFrame[3] - detailFrame[1]) * FT_PER_M;
  const siteFt = ENG_SCALES.find((ft) => frameFt / ft <= 5.7) ?? ENG_SCALES[ENG_SCALES.length - 1];
  const siteScale = { ft: siteFt, inches: frameFt / siteFt };
  // A floor plan sheet for each storey of each building.
  const planSheets = buildings.flatMap((b) =>
    levelPlans(b.plan!).map((lv, k, all) => ({ b, lv, k, n: all.length })),
  );
  // A wall section for each framed building (a glass greenhouse has none), and interior
  // elevations of the kitchens, baths and utility rooms, two rooms a sheet.
  const framed = buildings.filter((b) => b.plan!.materials.exterior !== "glass");
  const interiorSheets = buildings.flatMap((b) => {
    const refs: InteriorRoomRef[] = levelPlans(b.plan!).flatMap((lv, level) =>
      lv.rooms.filter((r) => INTERIOR_ROOMS.includes(r.type)).map((r) => ({ level, roomId: r.id })),
    );
    const parts = Math.ceil(refs.length / ROOMS_PER_SHEET);
    return Array.from({ length: parts }, (_, i) => ({
      b,
      refs: refs.slice(i * ROOMS_PER_SHEET, (i + 1) * ROOMS_PER_SHEET),
      part: parts > 1 ? ` (${i + 1} of ${parts})` : "",
    }));
  });
  const grading = hasGrading(edits, heightAt) && dem ? 1 : 0;
  const sheets: [string, string][] = [
    ["G-001", "Cover and sheet index"],
    ["C-101", "Site plan and setbacks"],
    ...(grading ? [["C-102", "Grading plan and earthworks"] as [string, string]] : []),
    ...planSheets.map(({ b, k, n }, i): [string, string] => [
      `A-${101 + i}`,
      `${b.plan!.name}: ${n > 1 ? `${floorName(k).toLowerCase()} plan` : "floor plan"} and schedules`,
    ]),
    ...buildings.map((b, i): [string, string] => [
      `A-${201 + i}`,
      `${b.plan!.name}: elevations, section, roof plan`,
    ]),
    ...framed.map((b, i): [string, string] => [
      `A-${301 + i}`,
      `${b.plan!.name}: typical wall section`,
    ]),
    ...interiorSheets.map(({ b, part }, i): [string, string] => [
      `A-${401 + i}`,
      `${b.plan!.name}: interior elevations${part}`,
    ]),
    ...buildings.map((b, i): [string, string] => [
      `S-${101 + i}`,
      `${b.plan!.name}: foundation plan`,
    ]),
    ...planSheets.map(({ b, k, n }, i): [string, string] => [
      `E-${101 + i}`,
      `${b.plan!.name}: ${n > 1 ? `${floorName(k).toLowerCase()} ` : ""}electrical plan`,
    ]),
    ...(versions.length ? [["G-003", "Options compared"] as [string, string]] : []),
    ["G-002", "Site conditions"],
  ];
  const where = [
    `${site.lat.toFixed(5)}°, ${site.lon.toFixed(5)}°`,
    site.parcel_source ? parcelTitle(site.parcel_source) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const no = (num: string) => sheets.findIndex(([n]) => n === num);
  const sheet = (i: number, scale: string) => ({
    number: sheets[i][0],
    title: sheets[i][1],
    of: `${i + 1} of ${sheets.length}`,
    scale,
  });
  const tb = { project: site.name, where, date: today };

  return (
    <div className="paper min-h-full bg-[#e9ece6] py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[1060px] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <a
          href={`/app#site=${site.id}`}
          className="py-2 text-sm text-contour underline pointer-coarse:py-3"
        >
          ← Back to the site
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded bg-contour px-4 py-1.5 text-sm text-white pointer-coarse:min-h-11"
        >
          Print or save as PDF
        </button>
      </div>
      <style>{PRINT_CSS}</style>
      <h1 className="sr-only">Permit-prep drawing set: {site.name}</h1>
      <SmallScreenNote fit={fit} onFit={setFit} />

      {/* Sheets keep their paper layout at every screen size: under the sheet width they scroll
          sideways at full size, or zoom out to show whole sheets. Print ignores both. */}
      <main
        className="relative overflow-x-auto pb-2 print:overflow-visible print:pb-0"
        aria-label="Permit-prep drawing set"
      >
        <div
          className="mx-auto box-content w-[1060px] px-4 [zoom:var(--sheet-zoom,1)] print:w-auto print:px-0 print:[zoom:1]"
          style={{ "--sheet-zoom": fit ? zoom : 1 } as CSSProperties}
        >
          <Sheet {...sheet(0, "None")} {...tb}>
            <div className="flex h-full flex-col justify-between">
              <div>
                <div className="font-mono text-[11px] tracking-[0.3em] text-brass uppercase">
                  Permit-prep drawing set
                </div>
                <p className="mt-3 font-serif text-5xl leading-tight">{site.name}</p>
                <p className="mt-2 font-mono text-sm text-muted">
                  {site.lat.toFixed(5)}°, {site.lon.toFixed(5)}°
                  {site.parcel &&
                    ` · parcel about ${formatArea(site.parcel.area_m2)}, ${site.parcel_source ? `${keeper(site.parcel_source)}'s mapped outline` : "drawn"}, not surveyed`}
                  {site.parcel_source &&
                    ` · ${parcelTitle(site.parcel_source)}${site.parcel_source.zoning ? `, zoned ${site.parcel_source.zoning}` : ""}`}
                </p>
                <p className="mt-6 max-w-xl text-sm leading-relaxed">
                  {buildings.length} building{buildings.length === 1 ? "" : "s"}
                  {blocks.some((b) => b.type === "well") && ", a well"}
                  {blocks.some((b) => b.type === "septic") && ", an on-site septic system"}
                  {blocks.some((b) => b.type === "solar_row") && ", ground-mounted solar"}
                  {blocks.some((b) => b.type === "tank") && ", water storage"}
                  {blocks.some((b) => b.type === "cistern") && ", a buried cistern"}
                  {blocks.some((b) => b.type === "barn") && ", a barn"}
                  {blocks.some((b) => b.type === "garden") && ", garden beds"}
                  {blocks.some((b) => b.type === "driveway") && ", a driveway"}.{" "}
                  {layout?.updated_at
                    ? `Prepared from the Havenland layout saved ${layout.updated_at.slice(0, 10)}.`
                    : "No layout is saved for this site yet: the sheets show the land and the parcel only."}
                </p>
              </div>
              <div className="grid grid-cols-[minmax(0,26rem)_minmax(0,1fr)] gap-8">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ink text-left font-mono text-[10px] tracking-widest uppercase">
                      <th className="py-1 font-normal">Sheet</th>
                      <th className="py-1 font-normal">Title</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheets.map(([n, t]) => (
                      <tr key={n} className="border-b border-rule">
                        <td className="py-1 font-mono">{n}</td>
                        <td className="py-1">{t}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <GeneralNotes />
              </div>
              <p className="max-w-2xl border-l-2 border-brass pl-3 text-[11px] leading-snug text-muted">
                A concept set for a licensed architect, engineer or designer to review, complete and
                stamp. It is not a permit application, a survey, a structural or septic design, or a
                code review. Parcel lines are as drawn in Havenland; site data comes from the public
                sources named on sheet {sheets[sheets.length - 1][0]}.
              </p>
            </div>
          </Sheet>

          <Sheet {...sheet(1, `1″ = ${siteScale.ft}′-0″`)} {...tb}>
            <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
              <div className="flex min-h-0 flex-col items-start">
                <div style={{ width: `${siteScale.inches}in`, height: `${siteScale.inches}in` }}>
                  <SitePlan
                    blocks={blocks}
                    boundary={boundary}
                    frame={detailFrame}
                    scaleFt={siteScale.ft}
                    notes={notes}
                    easements={easements}
                  />
                </div>
                <DrawingTitle
                  title="Site plan"
                  scale={`1″ = ${siteScale.ft}′-0″ (1:${siteScale.ft * 12})`}
                  barFt={niceBar(siteScale.ft * 1.6)}
                  inPerFt={1 / siteScale.ft}
                />
              </div>
              <div className="min-h-0 overflow-hidden text-[10px]">
                <div className="mb-2 grid grid-cols-[9rem_minmax(0,1fr)] gap-4">
                  {boundary ? (
                    <div>
                      <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">
                        Key plan
                      </h3>
                      <div className="h-28">
                        <SitePlan
                          blocks={blocks}
                          boundary={boundary}
                          frame={frameOf(boundary, 10)}
                          detail={detailFrame}
                        />
                      </div>
                      <p className="text-[9px] leading-tight text-muted">
                        The whole parcel, not to scale, north up; the red box is the site plan.
                      </p>
                    </div>
                  ) : (
                    <div />
                  )}
                  <SiteLegend blocks={blocks} boundary={!!boundary} />
                </div>
                <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">
                  Setbacks
                </h3>
                {setbacks.length ? (
                  <ul className="mt-0.5 text-[9.5px] leading-tight">
                    {setbacks.map((c) => (
                      <li
                        key={c.id}
                        className={`border-b border-rule py-0.5 ${c.id === "septic-soil" ? "bg-[#fbeee9] px-1" : ""}`}
                      >
                        <div className="flex justify-between gap-2">
                          <span>{c.label}</span>
                          <span
                            className={`shrink-0 font-medium ${c.status === "fail" ? "text-bad" : c.status === "watch" ? "text-warn" : ""}`}
                          >
                            {c.status === "pass"
                              ? "Meets"
                              : c.status === "watch"
                                ? "Check"
                                : "Fails"}
                          </span>
                        </div>
                        <div className="text-muted">
                          {c.value} · {c.rule}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-muted">No well, septic system or parcel line to check.</p>
                )}
                {notes.length > 0 && (
                  <>
                    <h3 className="mt-2 font-mono text-[10px] tracking-widest text-muted uppercase">
                      Notes on the land
                    </h3>
                    <ol className="mt-0.5 list-none text-[9.5px] leading-tight">
                      {notes.map((n, i) => (
                        <li key={n.id} className="flex gap-1.5 border-b border-rule py-0.5">
                          <span className="font-medium">N{i + 1}</span>
                          <span className="whitespace-pre-line">{n.text.trim() || "(empty)"}</span>
                          {n.photo && (
                            <img
                              src={apiUrl(n.photo)}
                              alt=""
                              className="ml-auto h-12 w-16 shrink-0 rounded object-cover"
                            />
                          )}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                <p className="mt-1.5 text-[9px] leading-snug text-muted">
                  Havenland&apos;s rules of thumb, in the range many county codes use; the county
                  health department and the zoning district set the real distances.
                  &ldquo;Meets&rdquo; is a distance only. Drain field nominal (
                  {ftIn(2 * SEPTIC.field.halfW)} × {ftIn(2 * SEPTIC.field.halfD)}) until a
                  percolation test sizes it.
                  {soilRating &&
                    ` NRCS rates the soil at the site point "${soilRating}" for septic fields (sheet ${sheets[sheets.length - 1][0]}).`}
                </p>
              </div>
            </div>
          </Sheet>

          {grading > 0 && (
            <GradingSheet
              base={heightAt!}
              datumM={dem!.center}
              demSource={dem!.source}
              edits={edits}
              blocks={blocks}
              boundary={boundary}
              topsoil={soils ? surveyTopsoil(soils, site.lat, site.lon) : null}
              sheetProps={{ ...sheet(2, ""), ...tb }}
            />
          )}

          {planSheets.map(({ b, lv, k }, i) => (
            <BuildingSheet
              key={`${b.id}-${k}`}
              plan={lv}
              full={b.plan!}
              baseline={b.baseline_plan ?? null}
              level={k}
              rotation={b.rotation_y}
              sheetProps={{ ...sheet(no(`A-${101 + i}`), ""), ...tb }}
            />
          ))}

          {buildings.map((b, i) => (
            <ElevationSheet
              key={`elev-${b.id}`}
              plan={b.plan!}
              sheetProps={{ ...sheet(no(`A-${201 + i}`), ""), ...tb }}
            />
          ))}

          {framed.map((b, i) => (
            <WallSectionSheet
              key={`ws-${b.id}`}
              plan={b.plan!}
              site={siteNotes(data)}
              sheetProps={{ ...sheet(no(`A-${301 + i}`), ""), ...tb }}
            />
          ))}

          {interiorSheets.map(({ b, refs }, i) => (
            <InteriorSheet
              key={`ie-${b.id}-${i}`}
              plan={b.plan!}
              rooms={refs}
              sheetProps={{ ...sheet(no(`A-${401 + i}`), ""), ...tb }}
            />
          ))}

          {buildings.map((b, i) => (
            <FoundationSheet
              key={`s-${b.id}`}
              plan={b.plan!}
              rotation={b.rotation_y}
              data={data}
              sheetProps={{
                ...sheet(no(`S-${101 + i}`), ""),
                ...tb,
              }}
            />
          ))}

          {planSheets.map(({ b, lv, k }, i) => (
            <ElectricalSheet
              key={`e-${b.id}-${k}`}
              plan={lv}
              full={b.plan!}
              level={k}
              rotation={b.rotation_y}
              sheetProps={{
                ...sheet(no(`E-${101 + i}`), ""),
                ...tb,
              }}
            />
          ))}

          {versions.length > 0 && (
            <VersionsSheet
              blocks={blocks}
              edits={edits}
              versions={versions}
              base={heightAt}
              sheetProps={{ ...sheet(sheets.length - 2, ""), ...tb }}
            />
          )}

          <Sheet {...sheet(sheets.length - 1, "None")} {...tb}>
            <SiteConditions data={data} />
          </Sheet>
        </div>
      </main>
    </div>
  );
}

/** The soil component that covers most of the map unit at the site point. */
/** The site's facts for a foundation: its main soil, how hard its winters freeze, its radon zone. */
function siteNotes(data: SiteFields): SiteNotes {
  const soil = mainSoil(data);
  const climate = data.climate_10yr?.value;
  const radon = data.radon?.value;
  const frost = data.frost?.value;
  return {
    soil: soil ? `${soil.component ?? soil.map_unit ?? "unnamed"}, ${soil.drainage?.toLowerCase() ?? "drainage unknown"}${soil.hydrologic_group ? `, hydrologic group ${soil.hydrologic_group}` : ""} (NRCS SSURGO)` : "unknown",
    winter: climate?.freezing_index_f_days != null ? `air freezing index ${Math.round(climate.freezing_index_f_days)} °F-days a winter, the coldest of ${climate.freezing_winters} winters ${Math.round(climate.freezing_index_max_f_days ?? 0)} (ERA5)` : "freezing index unknown",
    radon: radon ? `EPA zone ${radon.zone} (${radon.county}, ${radon.state})` : "unknown",
    radonZone: radon?.zone ?? null,
    frostLine: frost?.code_depth_ft != null ? `${frost.code_depth_ft} ft (${Math.round(frost.code_depth_ft * 12)} in) minimum footing depth${frost.code_zone ? `, ${frost.code_zone}` : ""} (${frost.code_rule}, ${frost.code_county})` : "set by the building department",
    designAfi: frost?.design_afi_f_days != null ? `${frost.design_afi_f_days.toLocaleString()} °F-days, the 100-year winter at ${frost.station} (NOAA NCEI 1981-2010)` : "unknown",
  };
} // prettier-ignore

function mainSoil(data: SiteFields) {
  const s = data.soil?.value;
  return s && s.length
    ? [...s].sort((a, b) => (b.pct_of_map_unit ?? 0) - (a.pct_of_map_unit ?? 0))[0]
    : null;
}

/** The drawing set's conventions, stated once on the cover. */
function GeneralNotes() {
  return (
    <div className="text-[11px] leading-snug">
      <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">General notes</h3>
      <ol className="mt-1 list-decimal space-y-0.5 pl-4">
        <li>{DIM_CONVENTION}</li>
        <li>
          Exterior walls {Math.round(EXTERIOR_WALL * 1000)} mm ({ftIn(EXTERIOR_WALL)}) and interior
          walls {Math.round(INTERIOR_WALL * 1000)} mm ({ftIn(INTERIOR_WALL)}), centred on the plan
          grid. Gross floor area is to the outside face of the exterior walls.
        </li>
        <li>
          Units: feet and inches first, metres in parentheses where both are given. Areas in ft²
          (m²).
        </li>
        <li>{MARK_ORDER}. Door and window sizes are rough openings.</li>
        <li>
          Floor plans are drawn to the scale in each title block when printed on US Letter,
          landscape, at 100%; use the scale bar on prints at any other size.
        </li>
      </ol>
    </div>
  );
}

/** The sheet's width plus the frame's side padding, in CSS pixels. */
const SHEET_FRAME = 1060 + 32;

/** The zoom that fits a whole sheet across the window (1 when it already fits). */
function useSheetZoom(): number {
  const [zoom, setZoom] = useState(() => Math.min(1, window.innerWidth / SHEET_FRAME));
  useEffect(() => {
    const onResize = () => setZoom(Math.min(1, window.innerWidth / SHEET_FRAME));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return zoom;
}

/**
 * Under the sheet width (phones, small tablets): say how to read the set, and offer whole-sheet
 * view. The drawings are made for paper, so they don't reflow.
 */
function SmallScreenNote({ fit, onFit }: { fit: boolean; onFit: (fit: boolean) => void }) {
  return (
    <div className="mx-4 mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-rule bg-sheet px-4 py-3 text-sm min-[1100px]:hidden print:hidden">
      <p className="min-w-0 flex-1 basis-56 text-muted">
        {fit
          ? "Whole sheets, zoomed out. Pinch to zoom in, or switch back to full size to read."
          : "These sheets are drawn for landscape paper. Swipe sideways to read across each one."}
      </p>
      <button
        type="button"
        onClick={() => onFit(!fit)}
        aria-pressed={fit}
        className="min-h-11 rounded border border-contour bg-card px-3 text-contour"
      >
        {fit ? "Full size" : "Show whole sheets"}
      </button>
    </div>
  );
}

/** Fills for the homestead blocks' footprints on the site plan. */
const HOMESTEAD_FILL: Record<string, string> = {
  barn: "#cdbfae",
  garden: "#a9c48a",
  cistern: "#c4d6df",
  driveway: "#d8d1c3",
};

const C = {
  ink: "#1b2a23",
  septic: "#7a5195",
  sewer: "#8a5a2b",
  water: "#2a78d6",
  solar: "#c98500",
  line: "#93351f",
};

/** What the site plan's symbols mean (only the ones on it). */
function SiteLegend({ blocks, boundary }: { blocks: Block[]; boundary: boolean }) {
  const has = (t: string) => blocks.some((b) => b.type === t);
  const items: [ReactNode, string][] = [
    ...(boundary ? [[<line key="l" x1={0} y1={6} x2={22} y2={6} stroke={C.ink} strokeWidth={1.5} strokeDasharray="8 3 2 3" />, "Property line (as drawn, not surveyed)"] as [ReactNode, string]] : []),
    ...(blocks.some((b) => b.plan) ? [[<rect key="b" x={3} y={1} width={16} height={10} fill="#d9d4c7" stroke={C.ink} />, "Building, outside face of walls"] as [ReactNode, string]] : []),
    ...(boundary && blocks.some((b) => b.plan) ? [[<line key="d" x1={0} y1={6} x2={22} y2={6} stroke={C.line} strokeWidth={1} strokeDasharray="3 2" />, "Building to property line, shortest"] as [ReactNode, string]] : []),
    ...(has("septic") ? [
      [<rect key="t" x={6} y={2} width={10} height={8} fill={C.septic} />, "Septic tank"] as [ReactNode, string],
      [<rect key="f" x={3} y={1} width={16} height={10} fill="none" stroke={C.septic} strokeDasharray="3 2" />, "Drain field (nominal)"] as [ReactNode, string],
      [<line key="s" x1={0} y1={6} x2={22} y2={6} stroke={C.sewer} strokeWidth={1.2} strokeDasharray="5 2" />, "Sewer: building to tank to field"] as [ReactNode, string],
    ] : []),
    ...(has("well") ? [[<circle key="w" cx={11} cy={6} r={3.5} fill={C.water} />, "Well"] as [ReactNode, string]] : []),
    ...(has("tank") ? [[<circle key="k" cx={11} cy={6} r={5} fill="none" stroke={C.water} />, "Water tank"] as [ReactNode, string]] : []),
    ...(has("solar_row") ? [[<rect key="p" x={1} y={3} width={20} height={6} fill={C.solar} fillOpacity={0.5} stroke={C.ink} strokeWidth={0.5} />, "Ground-mounted solar row"] as [ReactNode, string]] : []),
    ...Object.keys(HOMESTEAD_FILL).filter(has).map((t): [ReactNode, string] => [<rect key={t} x={3} y={2} width={16} height={8} fill={HOMESTEAD_FILL[t]} stroke={C.ink} strokeWidth={0.6} strokeDasharray={t === "cistern" ? "2 1.5" : undefined} />, `${HOMESTEAD_LABEL[t]}${t === "cistern" ? ", lid outline" : ""}`]),
  ];
  return (
    <div>
      <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Legend</h3>
      <ul className="mt-0.5 grid grid-cols-1 gap-y-0.5 text-[9.5px]">
        {items.map(([icon, label]) => (
          <li key={label} className="flex items-center gap-2">
            <svg width={22} height={12} viewBox="0 0 22 12" aria-hidden className="shrink-0">{icon}</svg>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
} // prettier-ignore

/**
 * The site plan in metres east and south of the site point, north up: the frame it shows, and
 * (on the key plan) the detail frame outlined. With a scale (1″ = scaleFt feet) it has its
 * north arrow and scale bar, labels, the sewer route and each building's shortest distance to
 * the property line; the key plan is just the outline.
 */
function SitePlan({
  blocks,
  boundary,
  frame,
  detail = null,
  scaleFt = null,
  notes = [],
  easements = [],
}: {
  blocks: Block[];
  boundary: Pt[] | null;
  frame: Frame;
  detail?: Frame | null;
  scaleFt?: number | null;
  notes?: NoteEdit[];
  easements?: EasementEdit[];
}) {
  const key = detail != null;
  const box = frame;
  const size = Math.max(box[2] - box[0], box[3] - box[1]);
  // Text and line sizes in metres, so they print at a fixed size: 1/10 in text, 1/100 in lines.
  const inch = scaleFt ? scaleFt / FT_PER_M : size / 6; // metres of ground per inch of paper
  const fs = inch * 0.1;
  const stroke = key ? size / 300 : inch * 0.01;
  const corners = (cx: number, cz: number, hw: number, hd: number, rot: number) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ]
      .map(([u, v]) => `${cx + u * c + v * s},${cz - u * s + v * c}`)
      .join(" ");
  };
  const local = (b: Block, u: number, v: number): Pt => {
    const c = Math.cos(b.rotation_y);
    const s = Math.sin(b.rotation_y);
    return [b.position[0] + u * c + v * s, b.position[2] - u * s + v * c];
  };
  const buildings = blocks.filter((b) => b.plan);
  const label = (x: number, y: number, t: string, color = C.ink, size = fs) => (
    <text x={x} y={y} fontSize={size} textAnchor="middle" dominantBaseline="middle" fill={color} stroke="white" strokeWidth={size * 0.25} paintOrder="stroke">
      {t}
    </text>
  );
  return (
    <svg viewBox={`${box[0]} ${box[1]} ${size} ${size}`} className="h-full w-full" aria-label={key ? "Key plan" : "Site plan"}>
      {boundary && (
        <polygon points={boundary.map((p) => p.join(",")).join(" ")} fill="none" stroke={C.ink} strokeWidth={stroke * 2} strokeDasharray={`${stroke * 12} ${stroke * 4} ${stroke * 2} ${stroke * 4}`} />
      )}
      {/* Sewer: from the nearest building's wall to the tank, then to the field. */}
      {!key && blocks.filter((b) => b.type === "septic").map((b) => {
        const p = septicParts(b.position[0], b.position[2], b.rotation_y);
        const near = buildings
          .map((h) => ({ h, d: Math.hypot(h.position[0] - p.tank.x, h.position[2] - p.tank.z) }))
          .sort((a, c) => a.d - c.d)[0]?.h;
        const fieldEdge = local(b, 0, SEPTIC.field.centerZ + SEPTIC.field.halfD);
        return (
          <g key={`sewer-${b.id}`} stroke={C.sewer} strokeWidth={stroke * 1.4} strokeDasharray={`${stroke * 6} ${stroke * 3}`} fill="none">
            {near && <line x1={near.position[0]} y1={near.position[2]} x2={p.tank.x} y2={p.tank.z} />}
            <line x1={p.tank.x} y1={p.tank.z} x2={fieldEdge[0]} y2={fieldEdge[1]} />
          </g>
        );
      })}
      {/* Driveways first, under everything else. */}
      {[...blocks].sort((a, c) => Number(c.type === "driveway") - Number(a.type === "driveway")).map((b) => {
        const [x, , z] = b.position;
        if (b.plan) {
          const out = outsideSize(b.plan);
          return (
            <g key={b.id}>
              <polygon points={corners(x, z, out.w / 2, out.d / 2, b.rotation_y)} fill="#d9d4c7" stroke={C.ink} strokeWidth={stroke * 1.5} />
              {!key && label(x, z - fs * 0.6, b.plan.name, C.ink, fs)}
              {!key && label(x, z + fs * 0.6, `${ftIn(out.w)} × ${ftIn(out.d)}`, C.ink, fs * 0.85)}
            </g>
          );
        }
        if (b.type === "septic") {
          const p = septicParts(x, z, b.rotation_y);
          return (
            <g key={b.id}>
              <polygon points={corners(p.field.x, p.field.z, p.field.halfW, p.field.halfD, p.field.rotY)} fill="white" fillOpacity={0.6} stroke={C.septic} strokeWidth={stroke} strokeDasharray={`${stroke * 4}`} />
              <polygon points={corners(p.tank.x, p.tank.z, p.tank.halfW, p.tank.halfD, p.tank.rotY)} fill={C.septic} />
              {!key && label(p.field.x, p.field.z, "Drain field", C.septic)}
              {!key && label(p.tank.x, p.tank.z + p.tank.halfD + fs, "Septic tank", C.septic)}
            </g>
          );
        }
        if (b.type === "well") {
          return (
            <g key={b.id}>
              <circle cx={x} cy={z} r={key ? size / 150 : inch * 0.04} fill={C.water} />
              {!key && label(x, z + fs * 1.3, "Well", C.water)}
            </g>
          );
        }
        if (b.type === "tank") {
          // One label for a group of tanks side by side, on the first of them.
          const group = blocks.filter((o) => o.type === "tank" && Math.hypot(o.position[0] - x, o.position[2] - z) < 10);
          const first = group[0] === b;
          const cx = group.reduce((a, o) => a + o.position[0], 0) / group.length;
          return (
            <g key={b.id}>
              <circle cx={x} cy={z} r={1.5} fill="none" stroke={C.water} strokeWidth={stroke} />
              {!key && first && label(cx, z + 1.5 + fs * 0.8, group.length > 1 ? `${group.length} water tanks` : "Water tank", C.water, fs * 0.8)}
            </g>
          );
        }
        const foot = homesteadFootprint(b.type);
        if (foot) {
          return (
            <g key={b.id}>
              <polygon points={corners(x, z, foot.halfW, foot.halfD, b.rotation_y)} fill={HOMESTEAD_FILL[b.type]} stroke={C.ink} strokeWidth={stroke * (b.type === "barn" ? 1.5 : 0.6)} strokeDasharray={b.type === "cistern" ? `${stroke * 3} ${stroke * 2}` : undefined} />
              {!key && b.type !== "driveway" && label(x, z, HOMESTEAD_LABEL[b.type], C.ink, fs * 0.85)}
            </g>
          );
        }
        if (b.type === "solar_row") {
          return (
            <g key={b.id}>
              <polygon points={corners(x, z, 5.5, 1, b.rotation_y)} fill={C.solar} fillOpacity={0.5} stroke={C.ink} strokeWidth={stroke * 0.5} />
              {!key && label(x, z + 1 + fs * 0.9, `Solar row${b.kw ? `, ${b.kw} kW` : ""}`, C.ink, fs * 0.85)}
            </g>
          );
        }
        return null;
      })}
      {/* Each building's shortest distance to the property line. */}
      {!key && boundary && buildings.map((b) => {
        const gap = buildingToLine(buildingFootprint(b), boundary);
        if (!gap) return null;
        const [fx, fz] = gap.from;
        const [tx, tz] = gap.to;
        const t = Math.min(0.5, (fs * 4) / Math.max(gap.d, 1e-6));
        // A line beyond this view (over LINE_IN_VIEW_M away) is drawn on the key plan.
        const beyond = !inFrame([box[0], box[1], box[0] + size, box[1] + size], gap.to);
        return (
          <g key={`line-${b.id}`}>
            <line x1={fx} y1={fz} x2={tx} y2={tz} stroke={C.line} strokeWidth={stroke} strokeDasharray={`${stroke * 4} ${stroke * 2}`} />
            <circle cx={tx} cy={tz} r={stroke * 2.5} fill={C.line} />
            {label(fx + (tx - fx) * t, fz + (tz - fz) * t - fs * 0.7, `${Math.round(gap.d * FT_PER_M)} ft to line${beyond ? " (see key plan)" : ""}`, C.line, fs * 0.85)}
          </g>
        );
      })}
      {detail && (
        <rect x={detail[0]} y={detail[1]} width={detail[2] - detail[0]} height={detail[3] - detail[1]} fill="none" stroke="#c4513c" strokeWidth={stroke * 3} />
      )}
      {/* Easements: the strip's outline, dashed, and what it's for along it. */}
      {!key && easements.map((e) => {
        const pts = pathLand(e.shape);
        const mid = pts[Math.floor(pts.length / 2)];
        return (
          <g key={e.id}>
            <polygon points={outline(e.shape).map((p) => p.join(",")).join(" ")} fill="#c9a227" fillOpacity={0.12} stroke="#8a6d10" strokeWidth={stroke} strokeDasharray={`${stroke * 6} ${stroke * 3}`} />
            {mid && label(mid[0], mid[1], `${e.purpose === "access" ? "Access" : "Utility"} easement, ${ftIn(e.shape.w)} wide`, "#6b5408", fs * 0.8)}
          </g>
        );
      })}
      {/* Notes pinned on the land, numbered as listed beside the plan. */}
      {!key && notes.map((n, i) => (
        <g key={n.id}>
          <circle cx={n.shape.x} cy={n.shape.z} r={fs * 0.95} fill="#fff8e0" stroke={C.ink} strokeWidth={stroke} />
          <text x={n.shape.x} y={n.shape.z} fontSize={fs * 0.8} textAnchor="middle" dominantBaseline="central" fill={C.ink}>N{i + 1}</text>
        </g>
      ))}
      {/* North arrow, bottom left (the scale bar is under the drawing). */}
      {!key && (
        <g transform={`translate(${box[0] + inch * 0.35} ${box[1] + size - inch * 0.2})`} fill={C.ink}>
          <path d={`M0,${-inch * 0.55} L${inch * 0.12},${-inch * 0.2} L0,${-inch * 0.28} L${-inch * 0.12},${-inch * 0.2} Z`} />
          <text y={-inch * 0.6} fontSize={fs * 1.2} textAnchor="middle">N</text>
        </g>
      )}
    </svg>
  );
} // prettier-ignore

/** Where the dimension chains sit, out from the outside face of the wall, at 1/8″ scale. */
const LEVEL_OUT = (level: number) => 0.65 + 0.4 * level;
const MARK_OUT = 0.45;

/**
 * A building's floor plan at a stated architectural scale, with its dimension chains, door
 * and window marks, scale bar and notes, and its door, window and room schedules.
 */
function BuildingSheet({
  plan,
  full,
  baseline,
  level,
  rotation,
  sheetProps,
}: {
  /** The floor drawn (a single-storey view of `full`). */
  plan: BuildingPlan;
  full: BuildingPlan;
  /** Remodel mode: the building as it stands. */
  baseline?: BuildingPlan | null;
  level: number;
  rotation: number;
  sheetProps: Omit<Parameters<typeof Sheet>[0], "children">;
}) {
  // Marks run through the whole building; this sheet lists its own floor's.
  const multi = storeys(full) > 1;
  const here = (o: { storey?: string }) => !multi || o.storey === floorName(level);
  const all = schedules(full);
  const s = { doors: all.doors.filter(here), windows: all.windows.filter(here), rooms: all.rooms.filter(here) };
  const chains = planDimChains(plan);
  const diff = baseline ? remodelDiff(baseline, full) : null;
  const changes = diff ? { removed: diff.wallsRemoved.filter((w) => w.level === level), added: diff.wallsAdded.filter((w) => w.level === level) } : undefined;
  const warnings = planWarnings(full).filter(
    (w) => !multi || w.startsWith(`${floorName(level)}:`) || (level === 0 && !/^(Ground floor|Floor \d+):/.test(w)),
  );
  const out = outsideSize(plan);
  const t = EXTERIOR_WALL / 2;
  // Margins round the footprint (from the wall centrelines) for the marks and chains, and the
  // largest scale whose drawing fits the sheet's plan area (6 × 6 in).
  const margin = (side: Side, k: number) => {
    const levels = chains.filter((c) => c.side === side).map((c) => c.level);
    return t + (levels.length ? LEVEL_OUT(Math.max(...levels)) + 0.4 : MARK_OUT + 0.35) * k;
  };
  const fit = ARCH_SCALES.map(([r, label]) => {
    const k = r / 96; // drawing sizes are set for 1/8″ scale, and stay the same on paper
    const m: [number, number, number, number] = [margin("n", k), margin("e", k), margin("s", k), margin("w", k)];
    const wM = plan.width + m[1] + m[3];
    const hM = plan.depth + m[0] + m[2];
    return { r, label, k, m, wIn: (wM * IN_PER_M) / r, hIn: (hM * IN_PER_M) / r, wM, hM };
  });
  const sc = fit.find((f) => f.wIn <= 6 && f.hIn <= 6) ?? fit[fit.length - 1];
  const { k, m } = sc;
  const noop = () => {};
  const fs = 0.2 * k;
  // Along-the-side position and distance out from the wall line -> plan x, y.
  const at = (side: Side, along: number, outM: number): Pt =>
    side === "n" ? [along, -outM] : side === "s" ? [along, plan.depth + outM] : side === "w" ? [-outM, along] : [plan.width + outM, along];
  const chainSvg = (c: DimChain, ci: number) => {
    const line = t + LEVEL_OUT(c.level) * k;
    const from = t + (c.level === 1 ? MARK_OUT + 0.3 : LEVEL_OUT(c.level - 1) + 0.12) * k;
    const vertical = c.side === "e" || c.side === "w";
    const [a, b] = [at(c.side, c.stops[0], line), at(c.side, c.stops[c.stops.length - 1], line)];
    return (
      <g key={`chain-${ci}`} stroke="#1b2a23" strokeWidth={0.012 * k}>
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
        {c.stops.map((p) => {
          const [x0, y0] = at(c.side, p, from);
          const [x1, y1] = at(c.side, p, line + 0.08 * k);
          const [tx, ty] = at(c.side, p, line);
          return (
            <g key={p}>
              <line x1={x0} y1={y0} x2={x1} y2={y1} strokeWidth={0.008 * k} />
              <line x1={tx - 0.07 * k} y1={ty + 0.07 * k} x2={tx + 0.07 * k} y2={ty - 0.07 * k} strokeWidth={0.025 * k} />
            </g>
          );
        })}
        {c.stops.slice(0, -1).map((p, i) => {
          const len = c.stops[i + 1] - p;
          const txt = c.kind === "overall" ? `${ftIn(len)} (${fmt(len, 2)} m)` : ftIn(len);
          // Short segments put their text a step further out, so neighbours don't collide.
          const short = len < txt.length * fs * 0.5 && i % 2 === 1;
          const [x, y] = at(c.side, (p + c.stops[i + 1]) / 2, line + (0.07 + (short ? 0.2 : 0)) * k);
          return (
            <text key={i} x={x} y={y} fontSize={fs} textAnchor="middle" stroke="none" fill="#1b2a23"
              dominantBaseline={c.side === "n" || c.side === "w" ? "auto" : "hanging"}
              transform={vertical ? `rotate(-90 ${x} ${y})` : undefined}>
              {txt}
            </text>
          );
        })}
      </g>
    );
  };
  return (
    <Sheet {...sheetProps} scale={`${sc.label} (1:${sc.r})`}>
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
        <div className="flex min-h-0 flex-col">
          <div className="relative" style={{ width: `${sc.wIn}in`, height: `${sc.hIn}in` }}>
            <Blueprint plan={plan} selection={null} tool="select" rotation={rotation} onSelect={noop} onPreview={noop} onCommit={noop} onAddOpening={noop} sheet={{ margins: m, k }} changes={changes} />
            <svg viewBox={`${-m[3]} ${-m[0]} ${sc.wM} ${sc.hM}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
              {chains.map(chainSvg)}
              {[...s.doors, ...s.windows].map((o) => {
                const p = markPoint(plan, o.id, MARK_OUT * k);
                if (!p) return null;
                return (
                  <g key={o.id}>
                    <circle cx={p[0]} cy={p[1]} r={0.2 * k} fill="white" stroke="#1b2a23" strokeWidth={0.02 * k} />
                    <text x={p[0]} y={p[1]} fontSize={0.16 * k} textAnchor="middle" dominantBaseline="central" fontWeight={600} fill="#1b2a23">
                      {o.mark}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <DrawingTitle title={`${multi ? `${floorName(level)} plan` : "Floor plan"}${diff ? ", remodel" : ""}`} scale={`${sc.label} (1:${sc.r})`} barFt={niceBar((sc.r / 12) * 2.2)} inPerFt={12 / sc.r} />
        </div>
        <div className="min-h-0 space-y-2 overflow-hidden text-[9.5px] leading-tight">
          <Schedule
            title="Door schedule"
            head={["Mark", "Type", "W × H", "Between", "Wall"]}
            rows={s.doors.map((d) => [d.mark, d.operation === "sliding" ? "Sliding glass" : d.operation === "overhead" ? "Overhead sectional" : `Hinged, ${d.hand}`, `${ftIn(d.width)} × ${ftIn(d.height)}`, d.rooms, d.side])}
          />
          <Schedule
            title="Window schedule"
            head={["Mark", "W × H", "Sill", "Room", "Wall"]}
            rows={s.windows.map((w) => [w.mark, `${ftIn(w.width)} × ${ftIn(w.height)}`, ftIn(w.sill), w.room, w.side])}
          />
          <Schedule
            title="Room schedule (clear, inside the wall faces)"
            head={["Room", "Clear size", "Net area", "Floor", "Ceiling"]}
            rows={s.rooms.map((r) => [r.name, `${ftIn(r.w)} × ${ftIn(r.d)}`, `${ft2(r.areaM2)} ft² (${fmt(r.areaM2)} m²)`, r.floor, ftIn(r.ceilingM)])}
            foot={[
              ["Net floor area, rooms", `${ft2(s.rooms.reduce((a, r) => a + r.areaM2, 0))} ft² (${fmt(s.rooms.reduce((a, r) => a + r.areaM2, 0))} m²)`],
              [`Gross floor area, outside face (${ftIn(out.w)} × ${ftIn(out.d)})`, `${ft2(out.w * out.d)} ft² (${fmt(out.w * out.d)} m²)`],
              ...(multi ? [[`Gross floor area, all ${storeys(full)} storeys`, `${ft2(grossFloorArea(full))} ft² (${fmt(grossFloorArea(full))} m²)`] as [string, string]] : []),
            ]}
          />
          <div className="text-muted">
            <h3 className="font-mono text-[10px] tracking-widest uppercase">Notes</h3>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
              <li>{DIM_CONVENTION}</li>
              {diff && <li>Remodel: existing walls to come out are dashed red; new walls are marked orange. {diff.removedM.interior.toFixed(1)} m of interior wall out, {diff.addedM.interior.toFixed(1)} m in. Removal of any wall is subject to a structural engineer&apos;s review.</li>}
              <li>{MARK_ORDER}. Hinged doors swing into the room named second; hand (LH/RH) as seen from the side the door swings away from. Set the hinge jamb in the designer.</li>
              <li>Sizes are rough openings; frames and hardware per the builder. Walls {Math.round(EXTERIOR_WALL * 1000)} mm ({ftIn(EXTERIOR_WALL)}) exterior, {Math.round(INTERIOR_WALL * 1000)} mm ({ftIn(INTERIOR_WALL)}) interior; walls {ftIn(plan.wall_height)} high; roof {plan.roof.type}, {plan.roof.pitch_deg}°.</li>
            </ol>
          </div>
          {warnings.length > 0 && (
            <div className="border-l-2 border-[#8a6116] pl-2 text-[#5c4210]">
              <h3 className="font-mono text-[10px] tracking-widest uppercase">For the designer to resolve</h3>
              <ul className="mt-0.5 list-disc pl-4">
                {warnings.map((w) => <li key={w}>{w}.</li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore

const ELEV_FILL: Record<Shape["kind"], string> = {
  roof: "#d6d0c2",
  wall: "#f5f2ea",
  window: "#dce9ef",
  glass_door: "#dce9ef",
  door: "#e8dfcf",
  garage_door: "#e4e2dc",
};
const ELEV_VIEWS: View[] = ["south", "north", "east", "west"];
/** Each drawing's box on the sheet, inches: the drawing, and a column for its level marks. */
const ELEV_W = 2.55;
/** Three rows (two of elevations, the section) share the sheet's height. */
const ELEV_H = 1.6;
const LEVEL_COL = 1.0;
const ROOF_W = 2.6;
const ROOF_H = 3.4;

/**
 * A building's four exterior elevations, a section and its roof plan, at one architectural scale, with
 * levels (floor, wall plate, ridge) in feet and inches above the finished floor.
 */
function ElevationSheet({
  plan,
  sheetProps,
}: {
  plan: BuildingPlan;
  sheetProps: Omit<Parameters<typeof Sheet>[0], "children">;
}) {
  const els = ELEV_VIEWS.map((v) => elevation(plan, v));
  const roof = roofPlan(plan);
  const rx = roof.faces.flat().map((p) => p[0]);
  const rz = roof.faces.flat().map((p) => p[1]);
  const roofW = Math.max(...rx) - Math.min(...rx);
  const roofD = Math.max(...rz) - Math.min(...rz);
  const sec = section(plan);
  const wide = Math.max(...els.map((e) => e.uMax - e.uMin)) + 0.6;
  const tall = Math.max(...els.map((e) => e.top), sec.top) + 0.6;
  // One scale for all six: the largest the elevations (2 × 2, left), the section (under them,
  // across both columns) and the roof plan (right column) fit.
  const fits = (r: number, m: number, max: number) => (m * IN_PER_M) / r <= max;
  const sc = ARCH_SCALES.find(([r]) => fits(r, wide, ELEV_W) && fits(r, tall, ELEV_H) && fits(r, sec.uMax - sec.uMin + 0.6, 2 * ELEV_W) && fits(r, roofW + 0.6, ROOF_W) && fits(r, roofD + 0.6, ROOF_H)) ?? ARCH_SCALES[ARCH_SCALES.length - 1];
  const [r, scaleLabel] = sc;
  const mPerIn = r / IN_PER_M; // metres of building per inch of paper
  const fs = 0.09 * mPerIn;
  const sw = 0.01 * mPerIn;
  const scale = `${scaleLabel} (1:${r})`;
  const title = (v: View) => `${v[0].toUpperCase()}${v.slice(1)} elevation`;
  const m = plan.materials;
  return (
    <Sheet {...sheetProps} scale={scale}>
      <div className="grid h-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)] grid-rows-[auto_auto_auto] content-start gap-x-5 gap-y-3">
        {els.map((e, i) => {
          const pad = 0.3;
          const head = Math.max(pad, fs * 1.2); // room for the top level's text
          const x0 = e.uMin - pad;
          const w = e.uMax - e.uMin + 2 * pad + LEVEL_COL * mPerIn;
          const h = e.top + pad + head;
          const levels: [number, string][] = [
            [0, "Floor 0′-0″"],
            [e.wallHeight, `Plate ${ftIn(e.wallHeight)}`],
            ...(e.ridge - e.wallHeight > 0.05 ? [[e.ridge, `${plan.roof.type === "shed" ? "High edge" : "Ridge"} ${ftIn(e.ridge)}`] as [number, string]] : []),
          ];
          return (
            <div key={e.view} className="min-w-0" style={{ gridColumn: (i % 2) + 1, gridRow: Math.floor(i / 2) + 1 }}>
              <svg viewBox={`${x0} ${-(e.top + head)} ${w} ${h}`} style={{ width: `${w / mPerIn}in`, height: `${h / mPerIn}in` }} role="img" aria-label={title(e.view)}>
                {e.shapes.map((s, i) => (
                  <g key={i}>
                    <polygon points={s.pts.map(([u, y]) => `${u},${-y}`).join(" ")} fill={ELEV_FILL[s.kind]} stroke={s.kind === "roof" ? ELEV_FILL.roof : "none"} strokeWidth={sw * 0.8} />
                    {s.edges.map(([a, b], j) => (
                      <line key={j} x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} stroke="#1b2a23" strokeWidth={s.kind === "roof" || s.kind === "wall" ? sw * 1.4 : sw} strokeLinecap={s.kind === "roof" ? "round" : "butt"} />
                    ))}
                  </g>
                ))}
                {/* Grade, drawn level: the site's slope and the foundation are the designer's. */}
                <line x1={x0} y1={0} x2={e.uMax + pad} y2={0} stroke="#1b2a23" strokeWidth={sw * 2.5} />
                {levels.map(([y, label]) => (
                  <g key={label} fill="#1b2a23">
                    <line x1={e.uMax + pad * 0.5} y1={-y} x2={e.uMax + pad + 0.25 * mPerIn} y2={-y} stroke="#1b2a23" strokeWidth={sw * 0.7} strokeDasharray={`${sw * 4} ${sw * 2}`} />
                    <path d={`M${e.uMax + pad} ${-y} l${fs * 0.45} ${-fs * 0.6} h${-fs * 0.9} Z`} />
                    <text x={e.uMax + pad + 0.28 * mPerIn} y={-y} fontSize={fs} dominantBaseline="middle">{label}</text>
                  </g>
                ))}
              </svg>
              <DrawingTitle title={title(e.view)} scale={scale} barFt={niceBar((r / 12) * 1.2)} inPerFt={12 / r} />
            </div>
          );
        })}
        {(() => {
          const pad = 0.3;
          const head = Math.max(pad, fs * 1.2);
          const x0 = sec.uMin - pad;
          const w = sec.uMax - sec.uMin + 2 * pad + LEVEL_COL * mPerIn;
          const h = sec.top + head + 0.15 + pad;
          const POCHE = { wall: "#1b2a23", roof: "#3b4a43", slab: "#56665d" } as const;
          return (
            <div className="min-w-0" style={{ gridColumn: "1 / span 2", gridRow: 3 }}>
              <svg viewBox={`${x0} ${-(sec.top + head)} ${w} ${h}`} style={{ width: `${w / mPerIn}in`, height: `${h / mPerIn}in` }} role="img" aria-label="Building section">
                <line x1={x0} y1={0.15} x2={sec.uMax + pad} y2={0.15} stroke="#1b2a23" strokeWidth={sw * 2.5} />
                <line x1={sec.ceiling[0][0]} y1={-sec.ceiling[0][1]} x2={sec.ceiling[1][0]} y2={-sec.ceiling[1][1]} stroke="#1b2a23" strokeWidth={sw} />
                {sec.shapes.map((s, i) => (
                  <polygon key={i} points={s.pts.map(([u, y]) => `${u},${-y}`).join(" ")} fill={POCHE[s.kind]} />
                ))}
                {sec.rooms.map((rm) => (
                  <g key={rm.name + rm.u0} fill="#1b2a23" textAnchor="middle">
                    <text x={(rm.u0 + rm.u1) / 2} y={-(rm.y + sec.wallHeight * 0.55)} fontSize={fs}>{rm.name}</text>
                    <text x={(rm.u0 + rm.u1) / 2} y={-(rm.y + sec.wallHeight * 0.55) + fs * 1.3} fontSize={fs * 0.85} fill="#56665d">ceiling {ftIn(sec.wallHeight)}</text>
                  </g>
                ))}
                {([...sec.levels.map((l) => [l.y, sec.levels.length > 1 ? `${l.name} ${ftIn(l.y)}` : "Floor 0′-0″"]), [sec.ceiling[0][1], `Plate ${ftIn(sec.ceiling[0][1])}`]] as [number, string][]).map(([y, label]) => (
                  <g key={label} fill="#1b2a23">
                    <line x1={sec.uMax + pad * 0.5} y1={-y} x2={sec.uMax + pad + 0.25 * mPerIn} y2={-y} stroke="#1b2a23" strokeWidth={sw * 0.7} strokeDasharray={`${sw * 4} ${sw * 2}`} />
                    <path d={`M${sec.uMax + pad} ${-y} l${fs * 0.45} ${-fs * 0.6} h${-fs * 0.9} Z`} />
                    <text x={sec.uMax + pad + 0.28 * mPerIn} y={-y} fontSize={fs} dominantBaseline="middle">{label}</text>
                  </g>
                ))}
              </svg>
              <DrawingTitle title={`Section, ${sec.cut.axis === "x" ? "north–south through the middle, looking west" : "east–west through the middle, looking north"}`} scale={scale} barFt={niceBar((r / 12) * 1.2)} inPerFt={12 / r} />
            </div>
          );
        })()}
        <div className="min-w-0 space-y-4" style={{ gridColumn: 3, gridRow: "1 / span 3" }}>
          <div>
          <svg viewBox={`${Math.min(...rx) - 0.3} ${Math.min(...rz) - 0.3} ${roofW + 0.6 + 0.4 * mPerIn} ${roofD + 0.6}`} style={{ width: `${(roofW + 0.6) / mPerIn + 0.4}in`, height: `${(roofD + 0.6) / mPerIn}in` }} role="img" aria-label="Roof plan">
            <polygon points={roof.walls.map((p) => p.join(",")).join(" ")} fill="none" stroke="#1b2a23" strokeWidth={sw} strokeDasharray={`${sw * 5} ${sw * 3}`} />
            {roof.faces.map((f, i) => (
              <polygon key={i} points={f.map((p) => p.join(",")).join(" ")} fill={ELEV_FILL.roof} fillOpacity={0.55} stroke="#1b2a23" strokeWidth={sw * 1.4} strokeLinejoin="round" />
            ))}
            <g transform={`translate(${Math.max(...rx) + 0.3 + 0.2 * mPerIn} ${Math.min(...rz) + 0.25 * mPerIn})`} fill="#1b2a23">
              <path d={`M0,${-0.2 * mPerIn} L${0.06 * mPerIn},0 L0,${-0.06 * mPerIn} L${-0.06 * mPerIn},0 Z`} />
              <text y={0.13 * mPerIn} fontSize={fs} textAnchor="middle">N</text>
            </g>
          </svg>
          <DrawingTitle title="Roof plan" scale={scale} barFt={niceBar((r / 12) * 1.2)} inPerFt={12 / r} />
          </div>
        <div className="min-w-0 text-[9.5px] leading-snug text-muted">
          <h3 className="font-mono text-[10px] tracking-widest uppercase">Notes</h3>
          <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
            <li>Roof: {plan.roof.type}{plan.roof.type === "flat" ? "" : `, ${plan.roof.pitch_deg}° (${(12 * Math.tan((plan.roof.pitch_deg * Math.PI) / 180)).toFixed(1)}:12)`}, {ftIn(plan.roof.overhang)} overhang, {matName(m.roof)}. Walls: {matName(m.exterior)}, trim {matName(m.trim)}.</li>
            <li>Levels are above the finished floor. Grade is drawn level; the site&apos;s slope, the foundation and the floor&apos;s height above grade are the designer&apos;s (see the site plan&apos;s pad earthworks).</li>
            <li>Openings as scheduled on the floor plan sheet; the roof plan is north up, dashed where the walls run under the eaves.</li>
          </ol>
        </div>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore

/** "standing_seam" → "standing seam". */
const matName = (key: string) => key.replace(/_/g, " ");

/**
 * Sheet E-10x: one floor's electrical plan, the code minimums placed (powerLayout), with the
 * counts by room. A layout for the electrician to start from, not circuits.
 */
/** The footing width drawn: a 16 in strip, shown for its place; IRC Table R403.1(1) sizes it. */
const FOOTING_DRAWN_M = 0.406;

/**
 * Sheet S-10x: a building's foundation plan: the perimeter footing under the outside walls,
 * the slab (or the basement), the sill's anchor bolts (IRC R403.1.6), and notes from the site:
 * its soil, how hard its winters freeze, its radon zone.
 */
function FoundationSheet({
  plan,
  rotation,
  data,
  sheetProps,
}: {
  plan: BuildingPlan;
  rotation: number;
  data: SiteFields;
  sheetProps: Omit<Parameters<typeof Sheet>[0], "children">;
}) {
  const fit = ARCH_SCALES.map(([r, label]) => {
    const k = r / 96;
    const pad = 1.2 * k;
    const wM = plan.width + 2 * pad;
    const hM = plan.depth + 2 * pad;
    return { r, label, k, pad, wM, hM, wIn: (wM * IN_PER_M) / r, hIn: (hM * IN_PER_M) / r };
  });
  const sc = fit.find((f) => f.wIn <= 6 && f.hIn <= 6) ?? fit[fit.length - 1];
  const { k, pad } = sc;
  const bolts = anchorBolts(plan);
  const ring = footingRing(plan, FOOTING_DRAWN_M);
  const t = EXTERIOR_WALL / 2;
  const site = siteNotes(data);
  const bsmt = plan.basement;
  const northDeg = (rotation * 180) / Math.PI;
  return (
    <Sheet {...sheetProps} scale={`${sc.label} (1:${sc.r})`}>
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
        <div className="flex min-h-0 flex-col">
          <svg viewBox={`${-pad} ${-pad} ${sc.wM} ${sc.hM}`} style={{ width: `${sc.wIn}in`, height: `${sc.hIn}in` }} role="img" aria-label={`Foundation plan of ${plan.name}`}>
            <rect x={-pad} y={-pad} width={sc.wM} height={sc.hM} fill="white" />
            {/* The slab (or basement floor) inside the walls. */}
            <rect x={t} y={t} width={plan.width - 2 * t} height={plan.depth - 2 * t} fill={bsmt ? "#eef1f4" : "#f3f1ec"} />
            {/* The footing, dashed, either side of the wall. */}
            {[ring.outer, ring.inner].map((r, i) => (
              <rect key={i} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill="none" stroke="#1b2a23" strokeWidth={0.012 * k} strokeDasharray={`${0.1 * k} ${0.06 * k}`} />
            ))}
            {/* The foundation wall (stem wall, or the basement's), solid. */}
            <path d={`M ${-t} ${-t} H ${plan.width + t} V ${plan.depth + t} H ${-t} Z M ${t} ${t} V ${plan.depth - t} H ${plan.width - t} V ${t} Z`} fill="#9aa39d" fillRule="evenodd" stroke="#1b2a23" strokeWidth={0.015 * k} />
            {bolts.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={0.05 * k} fill="white" stroke="#1b2a23" strokeWidth={0.012 * k} />
            ))}
            <text x={plan.width / 2} y={plan.depth / 2} fontSize={0.22 * k} textAnchor="middle" fill="#33413a">
              {bsmt ? `Basement floor, ${ftIn(bsmt.depth)} below the highest ground` : "Concrete slab on ground, 3½ in min."}
            </text>
            {/* Overall, to the outside face. */}
            <g stroke="#1b2a23" strokeWidth={0.01 * k} fill="#1b2a23" fontSize={0.18 * k}>
              <line x1={-t} y1={-t - 0.6 * k} x2={plan.width + t} y2={-t - 0.6 * k} />
              <text x={plan.width / 2} y={-t - 0.68 * k} textAnchor="middle" stroke="none">{ftIn(plan.width + 2 * t)} outside</text>
              <line x1={-t - 0.6 * k} y1={-t} x2={-t - 0.6 * k} y2={plan.depth + t} />
              <text x={-t - 0.68 * k} y={plan.depth / 2} textAnchor="middle" stroke="none" transform={`rotate(-90 ${-t - 0.68 * k} ${plan.depth / 2})`}>{ftIn(plan.depth + 2 * t)} outside</text>
            </g>
            <g transform={`translate(${plan.width + pad - 0.6 * k} ${-pad + 0.6 * k}) rotate(${northDeg}) scale(${k})`}>
              <circle r={0.4} fill="white" stroke="#56665d" strokeWidth={0.02} />
              <path d="M 0 -0.32 L 0.12 0.12 L 0 0.04 L -0.12 0.12 Z" fill="#1b2a23" />
            </g>
          </svg>
          <DrawingTitle title="Foundation plan" scale={`${sc.label} (1:${sc.r})`} barFt={niceBar((sc.r / 12) * 2.2)} inPerFt={12 / sc.r} />
        </div>
        <div className="min-h-0 space-y-2 overflow-hidden text-[9.5px] leading-tight">
          <div>
            <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Legend</h3>
            <ul className="mt-0.5 space-y-0.5">
              <li>Solid grey: foundation wall under the outside walls{bsmt ? " (the basement's, 8 in poured concrete)" : ""}.</li>
              <li>Dashed: the perimeter footing, drawn {ftIn(FOOTING_DRAWN_M)} wide to show its place.</li>
              <li>Circles: ½ in anchor bolts for the sill plate, {bolts.length} in all.</li>
            </ul>
          </div>
          <div>
            <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">From the site</h3>
            <ul className="mt-0.5 space-y-0.5">
              <li>Soil: {site.soil}.</li>
              <li>Winter: {site.winter}.</li>
              <li>Radon: {site.radon}.</li>
              <li>Frost line: {site.frostLine}.</li>
              <li>Design air freezing index: {site.designAfi}.</li>
            </ul>
          </div>
          <div className="text-muted">
            <h3 className="font-mono text-[10px] tracking-widest uppercase">Notes</h3>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
              <li>Footings bear on undisturbed soil at least 12 in below grade (IRC R403.1.4) and below the frost line the building department sets (R403.1.4.1).</li>
              <li>Footing width and depth per IRC Table R403.1(1) for the storeys carried and the soil&apos;s bearing value (R401.4); a geotechnical report sets them where the soil is unknown or expansive.</li>
              <li>Anchor bolts ½ in, embedded at least 7 in, no more than 6 ft apart and within 12 in of each plate end (IRC R403.1.6). Positions here are a layout to start from.</li>
              <li>{bsmt ? "Basement walls damp-proofed (R406.1) and drained at the footing (R405.1)." : "Slab at least 3½ in (R506.1) on a 4 in base of gravel or sand with a vapor retarder (R506.2)."}</li>
              {site.radonZone === 1 && <li>EPA radon zone 1: radon-resistant construction per IRC Appendix F (gas-permeable layer, sealed slab, vent pipe) is advised.</li>}
            </ol>
          </div>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore

function ElectricalSheet({
  plan,
  full,
  level,
  rotation,
  sheetProps,
}: {
  plan: BuildingPlan;
  full: BuildingPlan;
  level: number;
  rotation: number;
  sheetProps: Omit<Parameters<typeof Sheet>[0], "children">;
}) {
  const multi = storeys(full) > 1;
  const power = powerLayout(full, level);
  const e = electrical(full);
  const rooms = e.rooms.filter((r) => r.storey === level);
  const fit = ARCH_SCALES.map(([r, label]) => {
    const k = r / 96;
    const pad = EXTERIOR_WALL / 2 + 0.9 * k;
    const m: [number, number, number, number] = [pad, pad, pad, pad];
    const wM = plan.width + 2 * pad;
    const hM = plan.depth + 2 * pad;
    return { r, label, k, m, wIn: (wM * IN_PER_M) / r, hIn: (hM * IN_PER_M) / r };
  });
  const sc = fit.find((f) => f.wIn <= 6 && f.hIn <= 6) ?? fit[fit.length - 1];
  const noop = () => {};
  const n = (k: PowerSymbol["kind"]) => power.filter((s) => s.kind === k).length;
  return (
    <Sheet {...sheetProps} scale={`${sc.label} (1:${sc.r})`}>
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-5">
        <div className="flex min-h-0 flex-col">
          <div className="relative" style={{ width: `${sc.wIn}in`, height: `${sc.hIn}in` }}>
            <Blueprint plan={plan} selection={null} tool="select" rotation={rotation} onSelect={noop} onPreview={noop} onCommit={noop} onAddOpening={noop} sheet={{ margins: sc.m, k: sc.k }} power={power} />
          </div>
          <DrawingTitle title={`${multi ? `${floorName(level)} ` : ""}electrical plan`} scale={`${sc.label} (1:${sc.r})`} barFt={niceBar((sc.r / 12) * 2.2)} inPerFt={12 / sc.r} />
        </div>
        <div className="min-h-0 space-y-2 overflow-hidden text-[9.5px] leading-tight">
          <div>
            <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">Legend</h3>
            <svg viewBox="0 0 3.2 1.25" style={{ width: "2.2in" }} aria-hidden>
              <PowerMark s={{ kind: "receptacle", x: 0.2, y: 0.2, rot: 0, room: "" }} />
              <text x={0.5} y={0.2} fontSize={0.13} dominantBaseline="central">Duplex receptacle</text>
              <PowerMark s={{ kind: "gfci", x: 1.85, y: 0.15, rot: 0, room: "" }} />
              <text x={2.15} y={0.2} fontSize={0.13} dominantBaseline="central">Ground-fault</text>
              <PowerMark s={{ kind: "switch", x: 0.2, y: 0.62, rot: 0, room: "" }} />
              <text x={0.5} y={0.62} fontSize={0.13} dominantBaseline="central">Switch</text>
              <PowerMark s={{ kind: "light", x: 1.85, y: 0.62, rot: 0, room: "" }} />
              <text x={2.15} y={0.62} fontSize={0.13} dominantBaseline="central">Ceiling light</text>
              <PowerMark s={{ kind: "smoke", x: 0.2, y: 1.04, rot: 0, room: "" }} />
              <text x={0.5} y={1.04} fontSize={0.13} dominantBaseline="central">Smoke alarm</text>
              <PowerMark s={{ kind: "outdoor", x: 1.85, y: 0.99, rot: 0, room: "" }} />
              <text x={2.15} y={1.04} fontSize={0.13} dominantBaseline="central">Weatherproof</text>
            </svg>
          </div>
          <Schedule
            title="Devices by room"
            head={["Room", "Receptacles", "Switches", "Lights"]}
            rows={rooms.map((r) => [r.room, String(r.receptacles), String(r.switches), String(r.lights)])}
            foot={[
              ["Smoke alarms on this floor", String(n("smoke"))],
              ...(n("outdoor") ? [["Outdoor receptacles (front and back)", String(n("outdoor"))] as [string, string]] : []),
            ]}
          />
          <div className="text-muted">
            <h3 className="font-mono text-[10px] tracking-widest uppercase">Notes</h3>
            <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
              <li>Wall receptacles so no point along a wall is more than 6 ft from one (NEC 210.52(A)): one per 12 ft of wall outside doorways; at least one in each bath and laundry, and one in a hall of 10 ft or more.</li>
              <li>Ground-fault protection in baths, kitchens, garages and laundries, and outdoors (NEC 210.8(A)); outdoor receptacles front and back, weatherproof (210.52(E)).</li>
              <li>A switched light at each room&apos;s entry (IRC E3903); a stair&apos;s light switched at each floor. Smoke alarms in each bedroom and on each storey (IRC R314.3), interconnected.</li>
              <li>Kitchen counter receptacles (every 4 ft of counter) and appliance circuits aren&apos;t drawn: the plan has no counters yet. Circuits, panel and loads by the electrician.</li>
            </ol>
          </div>
        </div>
      </div>
    </Sheet>
  );
} // prettier-ignore

function Schedule({
  title,
  head,
  rows,
  foot = [],
}: {
  title: string;
  head: string[];
  rows: string[][];
  /** Summary lines under the table: a label across the first columns, and a value. */
  foot?: [string, string][];
}) {
  return (
    <div>
      <h3 className="font-mono text-[10px] tracking-widest text-muted uppercase">{title}</h3>
      <table className="mt-0.5 w-full">
        <thead>
          <tr className="border-b border-ink text-left">
            {head.map((h) => (
              <th key={h} className="py-0.5 pr-1 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.join("|")} className="border-b border-rule">
              {r.map((c, i) => (
                <td key={i} className={`py-0.5 pr-1 ${i === 0 ? "font-mono" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="py-0.5 text-muted">
                None
              </td>
            </tr>
          )}
          {foot.map(([label, value]) => (
            <tr key={label} className="border-b border-rule font-medium">
              <td colSpan={2} className="py-0.5 pr-1">
                {label}
              </td>
              <td colSpan={head.length - 2} className="py-0.5 pr-1">
                {value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a plan reviewer asks about the site, each value with its source and date. */
function SiteConditions({ data }: { data: SiteFields }) {
  const keep = ["Terrain", "Soil", "Hazards", "Water", "Wind", "Climate", "Growing season"];
  const rows = siteRows(data).filter((r) => keep.includes(r.section));
  return (
    <div className="h-full overflow-hidden">
      <table className="w-full text-[10.5px]">
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.section}-${r.label}`} className="border-b border-rule align-top">
              <td className="w-24 py-0.5 pr-2 font-mono text-[9px] tracking-wider text-brass uppercase">
                {r.section}
              </td>
              <td className="w-44 py-0.5 pr-2 text-muted">{r.label}</td>
              <td className={`py-0.5 pr-2 ${r.known ? "" : "text-muted italic"}`}>{r.value}</td>
              <td className="w-60 py-0.5 text-right text-[9px] text-muted">
                {r.source} · {r.retrieved}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
