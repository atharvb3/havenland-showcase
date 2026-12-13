import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type { ParcelRecord, Site } from "../api/types";
import { areaM2, formatArea, formatLength, ringFromFile } from "../parcel/geometry";
import { joinRings } from "../parcel/join";
import {
  areaRecord,
  coverageText,
  inUS,
  keeper,
  mergeSources,
  parcelTitle,
  recordAcres,
} from "../parcel/source";
import { draftProblem, useParcelStore } from "../store/parcel";
import { useSiteStore } from "../store/site";
import { InfoTip } from "./InfoTip";
import { DeedPanel } from "./DeedPanel";
import { PlatPanel } from "./PlatPanel";
import { BTN, BTN_DANGER, BTN_PRIMARY, BTN_QUIET } from "./buttons";

/** The API's 404 when no public parcel service covers a point: expected, not a failure. */
const NOT_COVERED = /^No free public parcel service covers this spot/;

/** A saved site's parcel: its drawn or imported boundary, with area and perimeter. */
export function ParcelSection({ site }: { site: Site }) {
  const drawing = useParcelStore((s) => s.draft?.siteId === site.id);
  const start = useParcelStore((s) => s.start);
  const updateSite = useSiteStore((s) => s.updateSite);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Information rather than an error: e.g. no public parcel service covers this spot.
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deedOpen, setDeedOpen] = useState(false);
  const [platOpen, setPlatOpen] = useState(false);
  const [found, setFound] = useState<ParcelRecord | null>(null);
  // A neighboring parcel joined to this one (a listing spanning several), not yet saved.
  const [joined, setJoined] = useState<{ other: ParcelRecord; ring: [number, number][] } | null>(
    null,
  );
  const picking = useParcelStore((s) => s.picking !== null);
  const pickOnMap = useParcelStore((s) => s.pickOnMap);
  const setPreview = useParcelStore((s) => s.setPreview);
  const [coverage, setCoverage] = useState<string | null>(null);
  useEffect(() => {
    api
      .parcelCoverage()
      .then((rows) => setCoverage(coverageText(rows)))
      .catch(() => setCoverage(null));
  }, []);
  useEffect(() => {
    setPreview(found?.ring ?? joined?.ring ?? null);
    return () => setPreview(null);
  }, [found, joined, setPreview]);
  useEffect(() => () => pickOnMap(null), [pickOnMap]);

  const pickNeighbour = () => {
    setJoined(null);
    setError(null);
    pickOnMap(([lon, lat]) =>
      run(async () => {
        const own = site.parcel_source;
        if (!site.boundary || !own) return;
        let other: ParcelRecord;
        try {
          other = await api.parcelAt(lat, lon);
        } catch (err) {
          throw new Error(
            err instanceof ApiError && typeof err.detail === "string" ? err.detail : String(err),
            { cause: err },
          );
        }
        if (own.parcel_id && own.parcel_id.split(" + ").includes(other.parcel_id ?? "")) {
          throw new Error("That's a parcel already in this boundary: click the one next to it.");
        }
        const r = joinRings(site.boundary, other.ring);
        if (!r.ok) throw new Error(r.reason);
        setJoined({ other, ring: r.ring });
      }),
    );
  };
  const useJoined = () =>
    joined &&
    site.parcel_source &&
    run(async () => {
      await updateSite(site.id, {
        boundary: joined.ring,
        parcel_source: mergeSources(site.parcel_source!, joined.other),
      });
      setJoined(null);
    });

  const lookUp = () =>
    run(async () => {
      setFound(null);
      try {
        setFound(await api.parcelAt(site.lat, site.lon));
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 404 &&
          typeof err.detail === "string" &&
          NOT_COVERED.test(err.detail)
        ) {
          setInfo(
            `No free public parcel service covers this spot yet.${coverage ? ` Parcel lookup works in ${coverage}.` : ""} Draw the boundary or import a file instead.`,
          );
          return;
        }
        throw new Error(
          err instanceof ApiError && typeof err.detail === "string" ? err.detail : String(err),
          { cause: err },
        );
      }
    });
  const useFound = () =>
    found &&
    run(async () => {
      const { parcel_id, county, state, acres_assessor, legal, zoning, source, retrieved_at } =
        found;
      const { land_use = null, record_url = null, country = "US" } = found;
      await updateSite(site.id, {
        boundary: found.ring,
        parcel_source: {
          parcel_id,
          county,
          state,
          country,
          acres_assessor,
          legal,
          zoning,
          land_use,
          record_url,
          source,
          retrieved_at,
        },
      });
      setFound(null);
    });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const importFile = (file: File) =>
    run(async () => {
      const ring = ringFromFile(file.name, await file.text());
      const problem = draftProblem(ring);
      if (problem) throw new Error(`The file's boundary: ${problem.toLowerCase()}`);
      await updateSite(site.id, { boundary: ring });
    });

  const p = site.parcel;
  return (
    <div className="rounded-lg border border-rule bg-card/70 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[11px] tracking-widest text-muted uppercase">Parcel</span>
        {p && (
          <span className="text-[11px] text-muted" title="Computed from the drawn boundary">
            {p.points} corners
          </span>
        )}
      </div>
      {p ? (
        <>
          <p className="mt-1 text-sm font-medium tabular-nums">About {formatArea(p.area_m2)}</p>
          <p className="text-xs text-muted tabular-nums">
            {formatLength(p.perimeter_m)} around ·{" "}
            {site.parcel_source
              ? `${keeper(site.parcel_source)}'s mapped outline, not a survey`
              : "computed from the boundary you drew, not a survey"}
          </p>
          {site.parcel_source && <SourceFacts s={site.parcel_source} />}
          {!p.contains_site && (
            <p className="mt-1 text-xs text-brass">
              The site's pin is outside this boundary, so the Site Card describes a point off the
              parcel.
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-xs text-muted">
          {drawing
            ? "Click the parcel's corners on the map."
            : "Outline the land to see its acreage, and its edges in 3D."}
        </p>
      )}
      {!drawing && (
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button type="button" disabled={busy} onClick={() => start(site.id)} className={BTN}>
            {p ? "Redraw" : "Draw boundary"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={lookUp}
            className={BTN}
            title={`The county's (or abroad, the cadastre's) mapped parcel at the site's pin, from a free public parcel service${coverage ? ` (covers ${coverage})` : ""}`}
          >
            {busy && !found ? "Looking…" : "Look up parcel"}
          </button>
          {p && site.parcel_source && (
            <button
              type="button"
              disabled={busy}
              onClick={() => (picking ? pickOnMap(null) : pickNeighbour())}
              className={picking ? `${BTN} !border-brass !bg-brass-soft` : BTN}
              title="For a listing that spans more than one parcel: click the parcel next door on the map to join it to this boundary"
            >
              {picking ? "Click the next parcel… (cancel)" : "+ Neighboring parcel"}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className={BTN}
            title="A GeoJSON or KML file (e.g. exported from county GIS or Google Earth)"
          >
            Import file
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setDeedOpen(!deedOpen)}
            className={deedOpen ? `${BTN} !border-brass !bg-brass-soft` : BTN}
            title="Plot the parcel from its deed's metes-and-bounds calls, with how well it closes"
          >
            From the deed
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPlatOpen(!platOpen)}
            className={platOpen ? `${BTN} !border-brass !bg-brass-soft` : BTN}
            title="Lay a scanned plat or survey over the map by matching points, then trace it"
          >
            From a plat
          </button>
          {p && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => updateSite(site.id, { boundary: null }))}
              className={`ml-auto ${BTN_DANGER}`}
            >
              Clear
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void importFile(file);
            }}
          />
        </div>
      )}
      {deedOpen && !drawing && <DeedPanel site={site} onClose={() => setDeedOpen(false)} />}
      {platOpen && !drawing && <PlatPanel site={site} onClose={() => setPlatOpen(false)} />}
      {found && (
        <div className="mt-2 rounded border border-brass/50 bg-brass-soft/40 px-2.5 py-2 text-xs">
          <div className="font-medium">{parcelTitle(found)}</div>
          <SourceFacts s={found} mapped={found.acres_mapped} titled />
          {found.note && <p className="mt-1 leading-snug text-muted">{found.note}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={useFound} disabled={busy} className={BTN_PRIMARY}>
              Use this boundary
            </button>
            <button type="button" onClick={() => setFound(null)} className={BTN_QUIET}>
              Not this one
            </button>
          </div>
        </div>
      )}
      {joined && site.parcel && (
        <div className="mt-2 rounded border border-brass/50 bg-brass-soft/40 px-2.5 py-2 text-xs">
          <div className="font-medium">Join {parcelTitle(joined.other)}</div>
          <SourceFacts s={joined.other} mapped={joined.other.acres_mapped} titled />
          <p className="mt-1 tabular-nums">
            Together about {formatArea(areaM2(joined.ring))}, up from{" "}
            {formatArea(site.parcel.area_m2)}.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={useJoined} disabled={busy} className={BTN_PRIMARY}>
              Use the joined boundary
            </button>
            <button type="button" onClick={() => setJoined(null)} className={BTN_QUIET}>
              Not this one
            </button>
          </div>
        </div>
      )}
      {info && (
        <p
          className="mt-2 rounded border border-rule bg-paper/70 px-2.5 py-1.5 text-xs leading-snug text-muted"
          role="status"
        >
          {info}
        </p>
      )}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** What the county says about a parcel: acreage, zoning, land use, legal description, source.
 * `titled`: a heading above already names the parcel, so its number isn't repeated. */
function SourceFacts({ s, mapped, titled }: { s: Omit<ParcelRecord, "ring" | "acres_mapped" | "note">; mapped?: number; titled?: boolean }) {
  return (
    <div className="mt-1 space-y-0.5 text-xs">
      <div>
        {s.parcel_id && !titled && <>Parcel {s.parcel_id} · </>}
        {s.acres_assessor != null ? `${recordAcres(s.acres_assessor)} acres on ${areaRecord(s)}` : inUS(s) ? "assessor acreage unknown" : "register area unknown"}
        {mapped != null && ` · ${mapped} mapped`}
      </div>
      {s.zoning && <div>Zoning<InfoTip term="zoning" />: <span className="font-mono">{s.zoning}</span> (check its rules with the {inUS(s) ? "county" : "local"} planning office)</div>}
      {s.land_use && <div>Assessed as: {s.land_use}</div>}
      {s.legal && <div className="line-clamp-2 text-muted" title={s.legal}>{s.legal}</div>}
      <div className="text-[11px] text-muted">
        {s.source} · {s.retrieved_at.slice(0, 10)}
        {s.record_url && (
          <>
            {" · "}
            <a href={s.record_url} target="_blank" rel="noreferrer noopener" className="underline hover:text-ink">
              {inUS(s) ? "county record" : "register record"} ↗
            </a>
          </>
        )}
      </div>
    </div>
  );
} // prettier-ignore
