import { useMemo, useState, type ReactNode } from "react";
import { WindRose } from "./WindRose";
import {
  FIELD_NAMES,
  type ClimateDecade,
  type FutureClimate,
  type Site,
  type SiteFields,
  type SoilComponent,
  type FrostReportSite,
  type SoilFrost,
  type Sourced,
} from "../api/types";
import { FitPanel } from "./FitPanel";
import { ProtectedSection } from "./ProtectedSection";
import { ZoningSection } from "./ZoningSection";
import { WellsSection } from "./WellsSection";
import { EmergencySection } from "./EmergencySection";
import { WaterRightsSection } from "./WaterRightsSection";
import { BuyerSummary } from "./BuyerSummary";
import { InfoTip } from "./InfoTip";
import { useFit } from "./useFit";
import { floodGap, monthDay, nearbyGap, tidyNote } from "../report/rows";
import { floodMeaning } from "../report/flood";
import type { TermId } from "../report/glossary";
import { feet, feetFromFt, inches, lowHighF, miles } from "../report/units";
import { verifyItems } from "../report/verify";
import { useActiveSite, useSiteStore, type FieldState } from "../store/site";
import { acresPerAnimalYear, grazing, type GrazingNumber } from "../soils/grazing";
import { bracketSentence, brackets, pickStation, summary, feet as feetM } from "../soils/soilFrost";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const HYDRO_GROUPS: Record<string, string> = {
  A: "high infiltration (sandy, drains fast)",
  B: "moderate infiltration",
  C: "slow infiltration",
  D: "very slow infiltration (clay or shallow; high runoff)",
};

/** Licence / attribution lines shown at the bottom of the card, per source. */
const LICENCES: [RegExp, string][] = [
  [/Open-Meteo/, "Weather and elevation data by Open-Meteo.com (CC BY 4.0)"],
  [
    /Copernicus/,
    "Copernicus DEM © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018",
  ],
  [/OpenStreetMap/, "© OpenStreetMap contributors (ODbL)"],
  [/GeoNames/, "Towns from GeoNames.org (CC BY 4.0)"],
  [/USGS|USDA NRCS|SSURGO|NREL/, "USGS, USDA NRCS, and NREL data are US public domain"],
  [/FEMA/, "FEMA flood maps are US public domain"],
  [
    /Wildfire Risk to Communities/,
    "Wildfire Risk to Communities: Scott et al. 2024, USDA Forest Service (CC BY 4.0)",
  ],
];

export default function SiteCard({
  title,
  banner,
  actions,
}: {
  title?: ReactNode;
  /** A line under the title (e.g. a search result that isn't the exact address). */
  banner?: ReactNode;
  actions?: ReactNode;
}) {
  const target = useSiteStore((s) => s.target);
  const fields = useSiteStore((s) => s.fields);
  const site = useActiveSite();
  const nearbyNote = fields.nearby?.status === "done" ? fields.nearby.data.note : null;
  const hazardsNote = fields.hazards?.status === "done" ? fields.hazards.data.note : null;
  const siteElevationM =
    fields.elevation_m?.status === "done" ? (fields.elevation_m.data.value ?? null) : null;
  const loadFields = useSiteStore((s) => s.loadFields);
  const ready = FIELD_NAMES.every((f) => fields[f] && fields[f]!.status !== "loading");
  const fit = useFit(target, ready);
  // The answers in so far, for formatting the checks from their own fields.
  const data = useMemo(() => {
    const out: Partial<Record<keyof SiteFields, unknown>> = {};
    for (const f of FIELD_NAMES) {
      const s = fields[f];
      if (s?.status === "done") out[f] = s.data;
    }
    return out as Partial<SiteFields>;
  }, [fields]);
  const town = fields.nearby?.status === "done" ? fields.nearby.data.value?.town : null;

  if (!target) {
    return (
      <div className="space-y-2 p-5 text-sm text-muted">
        <p className="text-base text-ink">Click anywhere on the map.</p>
        <p>
          The Site Card pulls elevation, slope, soils, solar yield, 10-year climate, nearby roads,
          water and towns, groundwater, and flood and wildfire hazards from free public data, then
          checks how the land fits a home, food, solar, or a small community. Every number shows its
          source.
        </p>
      </div>
    );
  }

  const sources = Object.values(fields as Record<string, FieldState | undefined>).flatMap((f) =>
    f?.status === "done" ? [f.data.source] : [],
  );

  return (
    <div className="divide-y divide-rule">
      <div className="space-y-2 px-5 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl leading-tight break-words">
              {title ?? "Dropped pin"}
            </h2>
            <div className="font-mono text-xs text-muted tabular-nums">
              {target.lat.toFixed(5)}°, {target.lon.toFixed(5)}°
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadFields(true)}
            className="shrink-0 rounded border border-rule px-2 py-0.5 text-xs text-muted hover:bg-card pointer-coarse:min-h-11"
            title="Fetch fresh data, skipping the 30-day cache"
          >
            Refresh
          </button>
        </div>
        {banner}
        {actions}
      </div>

      <BuyerSummary
        fit={fit.data}
        loading={fit.loading}
        listing={site?.id === target.siteId ? site?.listing_check : null}
        data={data}
      />

      <FitPanel fit={fit} data={data} />

      <ProtectedSection lat={target.lat} lon={target.lon} />

      <ZoningSection lat={target.lat} lon={target.lon} />

      <Section title="Terrain" states={[fields.elevation_m, fields.slope]}>
        <FieldRow label="Elevation" state={fields.elevation_m}>
          {(v) => feet(v)}
        </FieldRow>
        <FieldRow label="Slope" state={fields.slope}>
          {(v) => (
            <>
              {fmt(v.mean_deg, 1)}° mean · {fmt(v.max_deg, 1)}° max
              <Sub>{fmt(v.pct_under_8deg)}% of the area is under 8° (easy to build on)</Sub>
            </>
          )}
        </FieldRow>
      </Section>

      <Section title="Soil" states={[fields.soil]}>
        <FieldRow label="Major components of the soil map unit" state={fields.soil} stacked>
          {(components) => (
            <ul className="space-y-2">
              {components.slice(0, 3).map((c, i) => (
                <li key={i}>
                  <div className="font-medium">
                    {c.component ?? "unknown"}
                    {c.pct_of_map_unit != null && (
                      <span className="font-normal text-muted"> · {c.pct_of_map_unit}%</span>
                    )}
                  </div>
                  <Sub>{c.map_unit ?? "unknown map unit"}</Sub>
                  <Sub>
                    {c.drainage ?? "drainage unknown"} ·{" "}
                    {c.farmland_class ?? "farmland class unknown"}
                    {" · "}
                    {c.hydrologic_group ? (
                      <>
                        hydrologic group {c.hydrologic_group}
                        <InfoTip term="hydrologic_group" />
                        {HYDRO_GROUPS[c.hydrologic_group[0]]
                          ? `: ${HYDRO_GROUPS[c.hydrologic_group[0]]}`
                          : ""}
                      </>
                    ) : (
                      "hydrologic group unknown"
                    )}
                  </Sub>
                  <Sub>
                    Septic fields: {c.septic_rating ? c.septic_rating.toLowerCase() : "unknown"}{" "}
                    (NRCS rating)
                    <InfoTip term="septic_rating" />
                  </Sub>
                  <Sub>
                    Frost heave potential:{" "}
                    {c.frost_action ? c.frost_action.toLowerCase() : "unknown"} (NRCS frost action)
                  </Sub>
                </li>
              ))}
            </ul>
          )}
        </FieldRow>
        <FieldRow label="Grazing" state={fields.soil} hideMeta>
          {(components) => <GrazingLines components={components} />}
        </FieldRow>
      </Section>

      <Section title="Sun" states={[fields.solar_10kw]}>
        <FieldRow label="A 10 kW array here" state={fields.solar_10kw} stacked>
          {(v) => (
            <>
              <div>
                <span className="text-lg font-medium tabular-nums">{fmt(v.annual_kwh)}</span> kWh/yr
                <span className="text-muted">
                  {" "}
                  · {fmt(v.capacity_factor, 1)}% capacity factor
                  <InfoTip term="capacity_factor" />
                </span>
              </div>
              <MonthlyBars values={v.monthly_kwh} />
            </>
          )}
        </FieldRow>
      </Section>

      <Section title="Climate" states={[fields.climate_10yr]}>
        <FieldRow label="Daily low / high" state={fields.climate_10yr}>
          {(v) => (
            <>
              {lowHighF(v.tmin_c, v.tmax_c)}
              <Sub>Averaged over {v.years}</Sub>
            </>
          )}
        </FieldRow>
        <FieldRow label="Precipitation" state={fields.climate_10yr} hideMeta>
          {(v) => `${inches(v.precip_mm_yr)} a year`}
        </FieldRow>
        <FieldRow label="Frost days" state={fields.climate_10yr} hideMeta>
          {(v) => `${fmt(v.frost_days_yr)} per year`}
        </FieldRow>
        <FieldRow label="Air freezing index" state={fields.climate_10yr} hideMeta>
          {(v) =>
            v.freezing_index_f_days == null ? (
              "unknown"
            ) : (
              <>
                {fmt(v.freezing_index_f_days)} °F-days a winter
                <Sub>
                  Coldest of {v.freezing_winters} winters {fmt(v.freezing_index_max_f_days ?? 0)}.
                  How deep frost goes; footings go below the frost line the building department sets
                  (IRC R403.1.4.1).
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Design freezing index" state={fields.frost}>
          {(v) =>
            v.design_afi_f_days == null ? (
              <Unknown reason={v.station ? undefined : "No NOAA station within 80 km"} />
            ) : (
              <>
                {fmt(v.design_afi_f_days)} °F-days, the 100-year winter
                <Sub>
                  At {v.station}, {fmt(v.distance_km ?? 0)} km away
                  {v.station_elevation_m != null
                    ? ` at ${fmt(v.station_elevation_m * 3.28084)} ft`
                    : ""}
                  {v.typical_afi_f_days != null
                    ? `; one winter in two reaches ${fmt(v.typical_afi_f_days)}`
                    : ""}
                  . Frost-protected shallow foundations are sized from this (IRC R403.3).
                  {v.record ? ` NOAA's record there: ${v.record}.` : ""}
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Frost line" state={fields.frost} hideMeta>
          {(v) =>
            v.code_depth_ft != null ? (
              <>
                {v.code_depth_ft} ft ({fmt(v.code_depth_ft * 12)} in,{" "}
                {fmt(v.code_depth_ft * 0.3048, 2)} m) minimum footing depth
                {v.code_zone ? `, ${v.code_zone}` : ""}
                <Sub>
                  {v.code_rule} for {v.code_county}
                  {v.code_published ? ` (text published ${v.code_published})` : ""}. {v.code_note}{" "}
                  {v.code_url && (
                    <a href={v.code_url} target="_blank" rel="noreferrer" className="underline">
                      The rule
                    </a>
                  )}
                </Sub>
              </>
            ) : (
              <Unknown reason="Set by the town or county building department; no national dataset has it" />
            )
          }
        </FieldRow>
        <FieldRow label="Soil freezing" state={fields.soil_frost}>
          {(v) => <SoilFreezing v={v} siteElevationM={siteElevationM} />}
        </FieldRow>
        {fields.soil_frost?.status === "done" && fields.soil_frost.data.value?.reports && (
          <FieldRow label="Frost depth reports" state={fields.soil_frost} hideMeta>
            {(v) => (v.reports ? <FrostReports r={v.reports} /> : <Unknown />)}
          </FieldRow>
        )}
      </Section>

      <Section title="Growing season" states={[fields.growing]}>
        <FieldRow label="Frost-free" state={fields.growing}>
          {(v) =>
            v.frost_free_days == null ? (
              <Unknown reason="No frost dates at the nearest station" />
            ) : (
              <>
                {v.frost_free_days} days · {monthDay(v.last_spring_frost)} to{" "}
                {monthDay(v.first_fall_frost)}
                <Sub>
                  Median last and first 32 °F at {v.station}, {miles(v.station_km)} away
                  {v.station_elevation_m != null && ` at ${feet(v.station_elevation_m)}`}
                  {v.last_hard_freeze && `; last 28 °F hard freeze ${monthDay(v.last_hard_freeze)}`}
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Degree days" term="degree_days" state={fields.growing} hideMeta>
          {(v) =>
            v.heating_degree_days == null || v.cooling_degree_days == null ? (
              <Unknown reason="Not in the station's normals" />
            ) : (
              <>
                {fmt(v.heating_degree_days)} heating · {fmt(v.cooling_degree_days)} cooling
                <Sub>
                  °F-days a year, base 65 °F: how much heating and cooling the climate asks for
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Hardiness zone" term="hardiness_zone" state={fields.growing} hideMeta>
          {(v) =>
            v.hardiness_zone == null ? (
              <Unknown reason="Too few yearly lows on record" />
            ) : (
              <>
                USDA zone {v.hardiness_zone}
                <Sub>
                  Coldest night averages {fmt(v.extreme_min_f ?? 0, 1)} °F (
                  {fmt((((v.extreme_min_f ?? 0) - 32) * 5) / 9, 1)} °C) over {v.extreme_min_years}{" "}
                  years
                </Sub>
              </>
            )
          }
        </FieldRow>
      </Section>

      <Section title="Climate ahead" states={[fields.future]}>
        <FieldRow label="Projections" state={fields.future} stacked>
          {(v) => <ClimateAhead v={v} />}
        </FieldRow>
      </Section>

      <Section title="Wind" states={[fields.wind]}>
        <FieldRow label="At the nearest weather station" state={fields.wind} stacked>
          {(w) => (
            <div className="flex items-start gap-3">
              <WindRose wind={w} />
              <div className="min-w-0 space-y-1">
                <div>
                  <span className="text-lg font-medium tabular-nums">
                    {w.mean_mph == null ? "unknown" : fmt(w.mean_mph, 1)}
                  </span>{" "}
                  mph average
                </div>
                <Sub>
                  {w.prevailing ? `Most often from the ${w.prevailing}` : "No prevailing direction"}
                  {w.calm_pct != null && ` · calm ${fmt(w.calm_pct)}% of the time`}
                </Sub>
                <Sub>
                  Windiest month:{" "}
                  {(() => {
                    const m = w.months
                      .filter((x) => x.mean_mph != null)
                      .reduce<(typeof w.months)[number] | null>(
                        (a, b) => (!a || b.mean_mph! > a.mean_mph! ? b : a),
                        null,
                      );
                    return m
                      ? `${MONTH_NAMES[m.month - 1]}, ${fmt(m.mean_mph!, 1)} mph`
                      : "unknown";
                  })()}
                </Sub>
                <Sub>
                  {w.station}, {miles(w.station_km)} away; an open airport site, so a sheltered lot
                  sees less wind.
                </Sub>
              </div>
            </div>
          )}
        </FieldRow>
      </Section>

      <Section title="Nearby" states={[fields.nearby]}>
        <FieldRow label="Road" state={fields.nearby} hideMeta>
          {(v) =>
            v.road_km == null ? (
              <Unknown reason={nearbyGap(nearbyNote, "road").unknown} />
            ) : (
              `${miles(v.road_km)}${v.road_name ? ` · ${v.road_name}` : ""}`
            )
          }
        </FieldRow>
        <FieldRow label="Water" state={fields.nearby} hideMeta>
          {(v) =>
            v.water_km == null ? (
              <Unknown reason={nearbyGap(nearbyNote, "water").unknown} />
            ) : v.on_water ? (
              <b className="text-[#B4532A]">
                On open water{v.water_name ? ` · ${v.water_name}` : ""}: move the pin ashore
              </b>
            ) : (
              `${miles(v.water_km)}${v.water_name ? ` · ${v.water_name}` : ""}`
            )
          }
        </FieldRow>
        <FieldRow label="Town" state={fields.nearby}>
          {(v) =>
            v.town == null ? (
              <Unknown />
            ) : (
              <>
                {v.town}
                {v.town_km != null && ` · ${miles(v.town_km)}`}
                {v.town_population != null && <Sub>population {fmt(v.town_population)}</Sub>}
              </>
            )
          }
        </FieldRow>
      </Section>

      <Section title="Groundwater" states={[fields.groundwater]}>
        <FieldRow label="Nearest well" state={fields.groundwater}>
          {(v) => {
            const w = v.nearest[0];
            return (
              <>
                Water at {feetFromFt(w.depth_to_water_ft)} below ground
                <Sub>
                  {miles(w.distance_km)} away, measured {w.measured ?? "on an unknown date"}
                  {w.well_depth_ft != null && `; well drilled to ${fmt(w.well_depth_ft)} ft`}.{" "}
                  {v.wells_with_levels} monitored well{v.wells_with_levels === 1 ? "" : "s"} within{" "}
                  {miles(v.radius_km)}.
                </Sub>
              </>
            );
          }}
        </FieldRow>
        <FieldRow label="Recent reading" state={fields.groundwater} hideMeta>
          {(v) =>
            v.nearest_recent == null ? (
              <Unknown reason="No reading since 2015 nearby" />
            ) : (
              <>
                {feetFromFt(v.nearest_recent.depth_to_water_ft)}
                <Sub>
                  {miles(v.nearest_recent.distance_km)} away, {v.nearest_recent.measured}
                </Sub>
              </>
            )
          }
        </FieldRow>
      </Section>

      <WellsSection lat={target.lat} lon={target.lon} />

      <WaterRightsSection lat={target.lat} lon={target.lon} />

      <EmergencySection lat={target.lat} lon={target.lon} />

      <Section title="Hazards" states={[fields.hazards, fields.seismic, fields.radon]}>
        <FieldRow label="Flood zone" term="flood_zone" state={fields.hazards} hideMeta>
          {(v) =>
            v.flood_zone == null ? (
              <Unknown reason={floodGap(hazardsNote).unknown} />
            ) : (
              <>
                <span className={v.in_sfha ? "font-medium text-bad" : ""}>Zone {v.flood_zone}</span>
                <Sub>
                  {floodMeaning(v.flood_zone, v.flood_zone_subtype, v.in_sfha)}
                  {v.base_flood_elevation != null &&
                    ` Base flood elevation ${fmt(v.base_flood_elevation, 1)} ${v.base_flood_elevation_unit ?? ""} (${v.base_flood_datum ?? "datum not stated"}).`}
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Wildfire" state={fields.hazards}>
          {(v) =>
            v.burn_probability == null ? (
              <Unknown reason="No wildfire data here" />
            ) : (
              <>
                {fmt(v.burn_probability * 100, 2)}% chance a year
                {v.burn_probability > 0 && ` (about 1 in ${fmt(1 / v.burn_probability)} years)`}
                <InfoTip term="burn_probability" />
                <Sub>
                  {v.flame_over_4ft_probability != null &&
                    `If a fire comes, ${fmt(v.flame_over_4ft_probability * 100)}% chance its flames top 4 ft (beyond direct attack by hand crews). `}
                  {v.wildfire_hazard_index != null && (
                    <>
                      Wildfire hazard potential index {fmt(v.wildfire_hazard_index)} (US range
                      0-99,853)
                      <InfoTip term="wildfire_hazard_potential" />
                    </>
                  )}
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Earthquake design" state={fields.seismic}>
          {(v) =>
            v.sdc == null ? (
              <Unknown />
            ) : (
              <>
                Seismic design category {v.sdc}
                <InfoTip term="seismic_design_category" />
                <Sub>
                  {v.sds != null && v.sd1 != null && (
                    <>
                      SDS {fmt(v.sds, 2)} g · SD1 {fmt(v.sd1, 2)} g
                      <InfoTip term="design_acceleration" />{" "}
                    </>
                  )}
                  ASCE 7-22 for homes on untested soil; an engineer redoes it for the real soil.
                </Sub>
              </>
            )
          }
        </FieldRow>
        <FieldRow label="Radon" state={fields.radon}>
          {(v) => (
            <>
              EPA zone {v.zone} ({v.zone === 1 ? "highest" : v.zone === 2 ? "moderate" : "low"}{" "}
              potential)
              <Sub>
                {v.county}, {v.state}: predicted average indoor radon{" "}
                {v.zone === 1 ? "over 4" : v.zone === 2 ? "2 to 4" : "under 2"} pCi/L. A
                county&apos;s potential, not a reading: test the home; radon-resistant construction
                (IRC Appendix F) is cheap at build time.
              </Sub>
            </>
          )}
        </FieldRow>
      </Section>

      <VerifyInPerson
        site={site?.id === target.siteId ? site : null}
        town={typeof town === "string" ? town : null}
      />

      <div className="space-y-1 px-5 py-4 text-[11px] leading-snug text-muted">
        <div className="font-mono tracking-widest uppercase">Sources</div>
        {[...new Set(sources)].map((s) => (
          <div key={s}>{s}</div>
        ))}
        {LICENCES.filter(([re]) => sources.some((s) => re.test(s))).map(([, text]) => (
          <div key={text}>{text}</div>
        ))}
      </div>
    </div>
  );
}

function Section({
  title,
  states,
  children,
}: {
  title: string;
  states: ({ status: FieldState["status"] } | undefined)[];
  children: ReactNode;
}) {
  const loading = states.some((s) => !s || s.status === "loading");
  return (
    <section className="space-y-2.5 px-5 py-4">
      <h3 className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase">
        {title}
        {loading && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />}
      </h3>
      {children}
    </section>
  );
}

function FieldRow<T>({
  label,
  term,
  state,
  children,
  stacked,
  hideMeta,
}: {
  label: string;
  /** A glossary term to explain beside the label. */
  term?: TermId;
  state: FieldState<T> | undefined;
  children: (value: NonNullable<T>) => ReactNode;
  stacked?: boolean;
  hideMeta?: boolean;
}) {
  let body: ReactNode;
  let meta: Sourced<unknown> | null = null;
  if (!state || state.status === "loading") {
    body = <span className="inline-block h-3.5 w-28 animate-pulse rounded bg-rule/70" />;
  } else if (state.status === "error") {
    body = <Unknown reason="Couldn't reach the Havenland API" />;
  } else {
    meta = state.data;
    const value = state.data.value;
    body = value == null ? <Unknown /> : children(value);
  }
  return (
    <div className={stacked ? "space-y-1.5 text-sm" : "grid grid-cols-[7.5rem_1fr] gap-2 text-sm"}>
      <div className="text-muted">
        {label}
        {term && <InfoTip term={term} />}
      </div>
      <div className="min-w-0 space-y-1">
        <div>{body}</div>
        {meta && !hideMeta && <Meta data={meta} />}
      </div>
    </div>
  );
}

function Meta({ data }: { data: Sourced<unknown> }) {
  const [open, setOpen] = useState(false);
  const when = new Date(data.retrieved_at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  // Only a source with a note to show is a button; the rest is plain text.
  const toggles = !!data.note && data.value != null;
  return (
    <div className="text-[11px] leading-snug text-muted">
      {toggles ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="text-left underline decoration-rule underline-offset-2 hover:decoration-muted"
          title="Show the source's note"
        >
          {data.source} · {when} {open ? "▴" : "▾"}
        </button>
      ) : (
        <span>
          {data.source} · {when}
        </span>
      )}
      {open && data.note && <p className="mt-1">{tidyNote(data.note)}</p>}
      {!open && data.value == null && data.note && <p className="mt-1">{tidyNote(data.note)}</p>}
    </div>
  );
}

function Unknown({ reason }: { reason?: string }) {
  return (
    <span className="text-muted italic">
      unknown{reason && <span className="not-italic"> · {reason}</span>}
    </span>
  );
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** How deep the soil went below freezing at an NRCS station near the site's height. */
function SoilFreezing({ v, siteElevationM }: { v: SoilFrost; siteElevationM: number | null }) {
  const p = pickStation(v, siteElevationM);
  if (!p.station) return <Unknown reason={"reason" in p ? p.reason : undefined} />;
  const st = p.station;
  const s = summary(st);
  const rise = "rise_m" in p ? p.rise_m : null;
  const others = brackets(st).filter((b) => b.words !== s.usual.words);
  return (
    <>
      {bracketSentence(s.usual)}, {s.usual.winters.length} of {s.n} winters
      <Sub>
        {others.length > 0 &&
          `Other winters: ${others.map((b) => `${b.words} ${b.winters.length === 1 ? `(${b.winters[0]})` : `×${b.winters.length}${b.words === s.deepest.words ? ` (${b.winters.join(", ")})` : ""}`}`).join("; ")}. `}
        Daily mean soil temperature at {st.name} ({st.network}), {fmt(st.distance_km)} km away
        {rise == null
          ? ", the site's height unknown"
          : Math.abs(rise) < 15
            ? " at about the site's height"
            : `, ${feetM(Math.abs(rise))} ${rise > 0 ? "higher" : "lower"}`}
        ; sensors at {st.depths_in.join(", ")} in; winters {s.first} to {s.last}. Snow, sod and
        soil change it: footings follow the frost line, not this.
      </Sub>
    </>
  );
} // prettier-ignore

/** Frost depth reported to the NWS (frost tubes, probes, diggers) at the nearest Midwest site. */
function FrostReports({ r }: { r: FrostReportSite }) {
  const deepest = Math.max(...r.winters.map((w) => w.peak_in));
  const years = r.winters.filter((w) => w.peak_in === deepest).map((w) => w.winter);
  const first = r.winters[0].winter;
  const last = r.winters[r.winters.length - 1].winter;
  return (
    <>
      {fmt(r.median_peak_in, r.median_peak_in % 1 ? 1 : 0)} in deep in a middling winter,{" "}
      {fmt(deepest)} in at most ({years.join(", ")})
      <Sub>
        The deepest frost reported each winter at {r.name}, {r.state}, {fmt(r.distance_km)} km away:{" "}
        {r.winters.length} winters from {first} to {last}. Frost tubes, probes and diggers&apos;
        reports to the National Weather Service; NWS says they aren&apos;t quality-controlled.
      </Sub>
    </>
  );
}

function Sub({ children }: { children: ReactNode }) {
  return <div className="text-xs text-muted">{children}</div>;
}

/** Decades of a climate projection side by side, for a lower or very high emissions path. */
function ClimateAhead({ v }: { v: FutureClimate }) {
  const [high, setHigh] = useState(false);
  const decades = high ? v.ssp585 : v.ssp245;
  const rows: [string, (d: ClimateDecade) => number | null, number][] = [
    ["Days ≥ 95 °F", (d) => d.days_ge95f, 0],
    ["Days ≥ 100 °F", (d) => d.days_ge100f, 0],
    ["Nights ≤ 32 °F", (d) => d.frost_nights, 0],
    ["Avg high, °F", (d) => d.tmax_f, 1],
    ["Precip, in/yr", (d) => d.precip_in, 1],
    ["Wettest day, in", (d) => d.wettest_day_in, 1],
    ["Longest dry spell, days", (d) => d.longest_dry_days, 0],
  ];
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">{v.area} average</span>
        <div className="flex overflow-hidden rounded border border-rule text-[11px]">
          {[
            [false, "Lower emissions"],
            [true, "Very high"],
          ].map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setHigh(value as boolean)}
              className={`px-2 py-0.5 ${high === value ? "bg-contour text-on-contour" : "bg-card text-muted"}`}
              title={value ? "SSP5-8.5" : "SSP2-4.5"}
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-muted">
            <th className="py-0.5 text-left font-normal">
              <span className="sr-only">Measure</span>
            </th>
            {decades.map((d) => (
              <th key={d.decade} className="py-0.5 text-right font-normal">
                {d.decade}s
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, get, digits]) => {
            const [first, , last] = decades.map(get);
            const change = first != null && last != null ? last - first : null;
            return (
              <tr key={label} className="border-t border-rule/70">
                <td className="py-1 text-muted">{label}</td>
                {decades.map((d) => {
                  const x = get(d);
                  return (
                    <td key={d.decade} className="py-1 text-right">
                      {x == null ? "–" : fmt(x, digits)}
                    </td>
                  );
                })}
                <td
                  className={`w-12 py-1 pl-1 text-right text-[11px] ${
                    change == null || Math.abs(change) < 10 ** -digits ? "text-muted" : "text-brass"
                  }`}
                >
                  {change == null ? "" : `${change > 0 ? "+" : ""}${fmt(change, digits)}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Sub>
        Decade averages from the LOCA2 downscaled climate models (NCA5). The 2010s are the models'
        own run of that decade: read the change, not the exact count.
      </Sub>
    </div>
  );
}

const BAR = "#1C8A64";

/** 12 monthly bars from PVWatts. Hover a bar for its value; the table toggle lists them all. */
function MonthlyBars({ values }: { values: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 300;
  const H = 56;
  const slot = W / values.length;
  const barW = Math.min(slot - 2, 24);
  const max = Math.max(...values, 1);
  return (
    <div className="space-y-1">
      <div className="flex h-4 items-baseline justify-between text-xs text-muted">
        <span>Monthly output, kWh</span>
        <span className="tabular-nums text-ink">
          {hover != null ? `${MONTHS[hover]} · ${fmt(values[hover])} kWh` : ""}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H + 14}`}
        className="w-full"
        role="img"
        aria-label={`Monthly solar output: ${values.map((v, i) => `${MONTHS[i]} ${fmt(v)} kWh`).join(", ")}`}
        onMouseLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H + 0.5} y2={H + 0.5} stroke="#C7D0C6" strokeWidth={1} />
        {values.map((v, i) => {
          const h = Math.max((v / max) * (H - 4), 1);
          const x = i * slot + (slot - barW) / 2;
          const y = H - h;
          const r = Math.min(4, barW / 2, h);
          // Rounded data end at the top, square at the baseline.
          const d = `M${x},${H} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${H} Z`;
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              <path d={d} fill={BAR} opacity={hover == null || hover === i ? 1 : 0.45} />
              <text
                x={i * slot + slot / 2}
                y={H + 11}
                textAnchor="middle"
                fontSize={8.5}
                fill="#56665D"
              >
                {MONTHS[i][0]}
              </text>
            </g>
          );
        })}
      </svg>
      <button
        type="button"
        onClick={() => setTable((t) => !t)}
        className="text-[11px] text-muted underline decoration-rule underline-offset-2"
      >
        {table ? "Hide" : "Show"} monthly values
      </button>
      {table && (
        <table className="w-full text-xs tabular-nums">
          <tbody>
            {[0, 6].map((start) => (
              <tr key={start}>
                {values.slice(start, start + 6).map((v, j) => (
                  <td key={j} className="py-0.5 pr-2">
                    <span className="text-muted">{MONTHS[start + j]}</span> {fmt(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function VerifyInPerson({ site, town }: { site: Site | null; town: string | null }) {
  const items = verifyItems(site, town);
  return (
    <section className="space-y-2 bg-brass-soft/60 px-5 py-4">
      <h3 className="font-mono text-[11px] tracking-widest text-brass uppercase">
        Verify in person
      </h3>
      <ul className="space-y-1.5 text-xs leading-snug">
        {items.map((x) => (
          <li key={x.key}>
            <span className="font-medium">{x.key}.</span>{" "}
            <span className="text-muted">{x.text}</span>
            {x.term && <InfoTip term={x.term} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the land gives in grazing, as native range and as managed pasture (soils/grazing.ts). */
function GrazingLines({ components }: { components: SoilComponent[] }) {
  const g = grazing(components);
  if (!g.range && !g.pasture)
    return (
      <>
        unknown
        <Sub>
          The soil survey gives no forage production here: the county extension office gives local
          stocking rates.
        </Sub>
      </>
    );
  const line = (n: GrazingNumber, what: string) => (
    <div>
      {what}: about {n.aum.toFixed(n.aum < 1 ? 2 : 1)} animal-unit months an acre a year (
      {acresPerAnimalYear(n.aum) < 10
        ? acresPerAnimalYear(n.aum).toFixed(1)
        : fmt(acresPerAnimalYear(n.aum))}{" "}
      acres for one cow and calf all year)
      {n.low != null && n.high != null
        ? `; ${n.low.toFixed(2)} in a poor year, ${n.high.toFixed(2)} in a good one`
        : ""}
      {n.coveredPct < 100 ? `. Covers ${fmt(n.coveredPct)}% of the map unit` : ""}.
    </div>
  );
  const survey = components.find((c) => c.survey_date)?.survey_date;
  return (
    <>
      {g.range && line(g.range, `As native range (${g.range.from.join(" and ")})`)}
      {g.pasture &&
        line(
          g.pasture,
          g.pasture.crops.some((c) => c !== "pasture")
            ? `As managed pasture (${g.pasture.crops.join(", ")})`
            : "As managed pasture",
        )}
      <Sub>
        By the NRCS Range and Pasture Handbook: 912 lb of forage an animal-unit month, a quarter of
        range growth grazed; pasture yields as the survey gives them, at a high level of management.
        A reference for a normal year, not a lease rate
        {survey ? `; soil survey revised ${survey}` : ""}. A horse counts 1.25 animal units, a ewe
        0.2, a goat 0.15.
      </Sub>
    </>
  );
}
