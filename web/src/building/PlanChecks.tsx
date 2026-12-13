import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { attic, HEADROOM, pitchForLoft } from "./attic";
import { basementChecks, basementDig, OVERDIG, SIDE } from "./basement";
import { useGroundStore } from "../store/ground";
import type { Block, Groundwater, SoilComponent } from "../api/types";
import { BASEMENT, outsideSize } from "./plan";
import { daylight, DAYS } from "./daylight";
import { electrical } from "./electrical";
import { COOLING, coolingLoads, hourLabel, type Weather } from "./cooling";
import { PANEL, roofSolar } from "./roofSolar";
import type { Growing, Sourced } from "../api/types";
import { useSiteStore } from "../store/site";
import { accessChecks, type AccessStatus } from "./access";
import { finishes, paintLitres } from "./finishes";
import { roomLoads } from "./loads";
import { floorName, type BuildingPlan } from "./plan";
import { DEFAULT_ASSUMPTIONS } from "./systems";

const fmt = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const MARK: Record<AccessStatus, [string, string]> = {
  pass: ["✓", "text-contour"],
  watch: ["!", "text-warn"],
  fail: ["✗", "text-bad"],
};
const summary = "cursor-pointer font-mono text-[11px] tracking-widest text-muted uppercase";

/** Universal-design checks for the entry floor (ICC A117.1 sizes). */
export function AccessSection({ plan }: { plan: BuildingPlan }) {
  const checks = useMemo(() => accessChecks(plan), [plan]);
  const misses = checks.filter((c) => c.status !== "pass").length;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Accessibility{misses ? ` (${misses} to look at)` : ""}</summary>
      <ul className="mt-2 space-y-1 text-xs">
        {checks.map((c) => (
          <li key={c.id} className="flex gap-1.5">
            <span className={`w-3 shrink-0 font-bold ${MARK[c.status][1]}`}>{MARK[c.status][0]}</span>
            <span>{c.label}<span className="block text-[11px] text-muted">{c.detail}</span></span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[11px] text-muted">Sizes from ICC A117.1 for living in a home with a wheelchair or as people age; a home only has to meet them where the law says. Clear width taken as the door less 2″. Steps up to the entry aren&apos;t measured.</p>
    </details>
  );
} // prettier-ignore

/** Floor, wall and ceiling areas per room, and paint for walls and ceilings. */
export function FinishSection({ plan }: { plan: BuildingPlan }) {
  const f = useMemo(() => finishes(plan), [plan]);
  const [coats, setCoats] = useState(2);
  const [coverage, setCoverage] = useState(10);
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Finish schedule</summary>
      <table className="mt-2 w-full text-[11px]">
        <thead className="text-muted"><tr><th className="text-left font-normal">Room</th><th className="text-right font-normal">Floor m²</th><th className="text-right font-normal">Walls m²</th><th className="text-right font-normal">Ceiling m²</th></tr></thead>
        <tbody>
          {f.rooms.map((r, i) => (
            <tr key={i} className="border-t border-rule"><td>{r.room}{r.storey ? ` (${r.storey.toLowerCase()})` : ""}</td><td className="text-right tabular-nums">{fmt(r.floorM2, 1)}</td><td className="text-right tabular-nums">{fmt(r.wallM2, 1)}</td><td className="text-right tabular-nums">{fmt(r.ceilingM2, 1)}</td></tr>
          ))}
          <tr className="border-t border-rule font-medium"><td>Total</td><td className="text-right tabular-nums">{fmt(f.floorM2, 1)}</td><td className="text-right tabular-nums">{fmt(f.wallM2, 1)}</td><td className="text-right tabular-nums">{fmt(f.ceilingM2, 1)}</td></tr>
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span>Paint for walls and ceilings:</span>
        <b>{fmt(paintLitres(f.wallM2 + f.ceilingM2, coats, coverage), 0)} L</b>
        <span className="text-muted">({fmt(paintLitres(f.wallM2 + f.ceilingM2, coats, coverage) * 0.264172, 1)} gal) at</span>
        <input type="number" min={1} max={4} value={coats} onChange={(e) => setCoats(Math.max(1, Math.min(4, Number(e.target.value) || 1)))} className="input w-12" aria-label="Coats" />
        <span className="text-muted">coats,</span>
        <input type="number" min={4} max={20} value={coverage} onChange={(e) => setCoverage(Math.max(4, Math.min(20, Number(e.target.value) || 10)))} className="input w-14" aria-label="Coverage, square metres per litre" />
        <span className="text-muted">m²/L</span>
      </div>
      <p className="mt-1 text-[11px] text-muted">Inside faces of the walls, less doors and windows (a door between rooms comes off both). Coverage and coats are yours: the can gives its coverage.</p>
    </details>
  );
} // prettier-ignore

/** Heat loss room by room on the site's coldest nights, and a heat pump to match. */
export function LoadsSection({ plan }: { plan: BuildingPlan }) {
  const growing = useSiteStore((s) => s.fields.growing);
  const g = growing?.status === "done" ? (growing.data as Sourced<Growing | null> | undefined)?.value : null;
  const cold = g?.extreme_min_f ?? null;
  const loads = useMemo(() => (cold == null ? null : roomLoads(plan, DEFAULT_ASSUMPTIONS, cold)), [plan, cold]);
  if (plan.rooms.every((r) => r.type === "garage" || r.type === "greenhouse")) return null;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Heating load by room</summary>
      {!loads ? (
        <p className="mt-2 text-xs text-muted">{growing?.status === "loading" ? "Reading the site's climate normals…" : "Unknown: no coldest-night normal for this site (it comes from the nearest NOAA station with frost records)."}</p>
      ) : (
        <>
          <table className="mt-2 w-full text-[11px]">
            <thead className="text-muted"><tr><th className="text-left font-normal">Room</th><th className="text-right font-normal">Outside wall m²</th><th className="text-right font-normal">Glass m²</th><th className="text-right font-normal">Heat loss</th></tr></thead>
            <tbody>
              {loads.rooms.map((r, i) => (
                <tr key={i} className="border-t border-rule"><td>{r.room}{plan.floors?.length ? ` (${floorName(r.storey).toLowerCase()})` : ""}</td><td className="text-right tabular-nums">{fmt(r.wallM2, 1)}</td><td className="text-right tabular-nums">{fmt(r.glassM2, 1)}</td><td className="text-right tabular-nums">{fmt(r.watts)} W ({fmt(r.watts * 3.412)} BTU/h)</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs">Whole building: <b>{fmt(loads.kw, 1)} kW</b> ({fmt(loads.watts * 3.412)} BTU/h), a heat pump of about <b>{fmt(Math.ceil(loads.tons * 2) / 2, 1)} tons</b> rated at {fmt(loads.outdoorF)} °F.</p>
          <p className="mt-1 text-[11px] text-muted">At {fmt(loads.outdoorF)} °F outside (the site&apos;s average yearly coldest night, {g?.station ?? "NOAA normals"}) and 70 °F in, with the systems panel&apos;s U-values and air changes. That&apos;s colder than an engineer&apos;s 99 % design day, so the sizes run high; a heat pump loses output in the cold, so pick one rated at that temperature. Floors and sun aren&apos;t counted.</p>
        </>
      )}
    </details>
  );
} // prettier-ignore

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];

/** Room under the roof: floor with standing headroom, and the pitch a loft would need. */
export function AtticSection({ plan, onPitch }: { plan: BuildingPlan; onPitch: (deg: number) => void }) {
  const a = useMemo(() => attic(plan), [plan]);
  const need = useMemo(() => (a.habitable ? null : pitchForLoft(plan, 12)), [plan, a.habitable]);
  if (plan.roof.type === "flat") return null;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Attic and loft</summary>
      <div className="mt-2 space-y-1 text-xs">
        <p>Peak headroom {fmt(a.peakM, 2)} m ({fmt(a.peakM * 3.28084, 1)} ft). Attic floor with 7 ft: <b>{fmt(a.fullM2, 1)} m²</b>; with 5 ft: {fmt(a.lowM2, 1)} m² ({fmt(a.lowM2 * 10.7639)} ft²) of {fmt(a.floorM2, 1)} m².</p>
        <p className={a.habitable ? "text-contour" : "text-muted"}>{a.habitable ? "Enough for a habitable loft: at least half its floor has 7 ft (IRC R305.1.1); it needs a stair." : need ? `A loft of 12 m² or more needs a ${need}° pitch.` : "Even a steep pitch gives no habitable loft on this footprint."}</p>
        {!a.habitable && need && <button type="button" onClick={() => onPitch(need)} className="rounded border border-rule bg-card px-2 py-0.5">Make the pitch {need}°</button>}
        <p className="text-[11px] text-muted">Headroom over the top plate, rafters and floor depth not taken off: it reads a little generous. {fmt(HEADROOM.full, 2)} m = 7 ft, {fmt(HEADROOM.low, 2)} m = 5 ft.</p>
      </div>
    </details>
  );
} // prettier-ignore

/** Panels on each sunny roof face, and PVWatts' yearly output for each face. */
export function RoofSolarSection({ plan, rotY, lat, siteId }: { plan: BuildingPlan; rotY: number; lat: number; siteId: string }) {
  const faces = useMemo(() => roofSolar(plan, rotY, lat), [plan, rotY, lat]);
  const [kwh, setKwh] = useState<Record<string, number | "unknown">>({});
  useEffect(() => {
    let live = true;
    for (const f of faces) {
      if (!f.panels) continue;
      const k = faceKey(f);
      api.solarFace(siteId, f.kw, f.tiltDeg, f.azimuthDeg)
        .then((r) => live && setKwh((m) => ({ ...m, [k]: r.value?.annual_kwh ?? "unknown" })))
        .catch(() => live && setKwh((m) => ({ ...m, [k]: "unknown" })));
    }
    return () => { live = false; };
  }, [faces, siteId]);
  const total = faces.reduce((s, f) => s + f.kw, 0);
  if (!faces.some((f) => f.panels)) return null;
  const known = faces.filter((f) => f.panels).map((f) => kwh[faceKey(f)]);
  const sum = known.every((v) => typeof v === "number") ? (known as number[]).reduce((s, v) => s + v, 0) : null;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Solar on the roof</summary>
      <table className="mt-2 w-full text-[11px]">
        <thead className="text-muted"><tr><th className="text-left font-normal">Face</th><th className="text-right font-normal">Panels</th><th className="text-right font-normal">kW</th><th className="text-right font-normal">kWh a year</th></tr></thead>
        <tbody>
          {faces.map((f) => {
            const v = kwh[faceKey(f)];
            return (
              <tr key={f.face} className="border-t border-rule"><td>{f.tiltDeg < 1 ? "Flat" : `${compass(f.azimuthDeg)}, ${fmt(f.tiltDeg)}°`}</td><td className="text-right tabular-nums">{f.sunny ? f.panels : "faces away"}</td><td className="text-right tabular-nums">{f.panels ? fmt(f.kw, 1) : "–"}</td><td className="text-right tabular-nums">{!f.panels ? "–" : v === undefined ? "…" : v === "unknown" ? "unknown" : fmt(v)}</td></tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-xs">{fmt(total, 1)} kW on the roof{sum != null ? `, about ${fmt(sum)} kWh a year (NREL PVWatts, flush-mounted, each face at its own tilt and direction)` : ""}.</p>
      <p className="mt-1 text-[11px] text-muted">{PANEL.w} × {PANEL.h} m panels of {PANEL.kw * 1000} W (a typical module; yours may differ), in rows kept 0.45 m in from every edge. The fire code&apos;s roof pathways come with the rules layer and may take more. Shade from trees and the horizon isn&apos;t counted.</p>
    </details>
  );
} // prettier-ignore

const faceKey = (f: { kw: number; tiltDeg: number; azimuthDeg: number }) =>
  `${f.kw}|${f.tiltDeg.toFixed(1)}|${Math.round(f.azimuthDeg)}`;

/** Direct sun through each room's windows on the solstices and the equinox. */
export function DaylightSection({ plan, rotY, lat }: { plan: BuildingPlan; rotY: number; lat: number }) {
  const rooms = useMemo(() => daylight(plan, rotY, lat), [plan, rotY, lat]);
  if (!rooms.length) return null;
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Sun through the windows</summary>
      <table className="mt-2 w-full text-[11px]">
        <thead className="text-muted"><tr><th className="text-left font-normal">Room</th>{DAYS.map((d) => <th key={d.day} className="text-right font-normal">{d.label}</th>)}</tr></thead>
        <tbody>
          {rooms.map((r, i) => (
            <tr key={i} className="border-t border-rule"><td>{r.room}{plan.floors?.length ? ` (${floorName(r.storey).toLowerCase()})` : ""}</td>{r.hours.map((h, j) => <td key={j} className="text-right tabular-nums">{h < 0.05 ? "none" : `${fmt(h, 1)} h`}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted">Hours of direct sun on a room&apos;s sunniest window, less what its eave shades, every 10 minutes of solar time. Flat horizon: hills, trees and other buildings aren&apos;t in it. Rooms with no outside glass aren&apos;t listed.</p>
    </details>
  );
} // prettier-ignore

/** The least receptacles, switches, lights and smoke alarms the plan needs. */
export function ElectricalSection({ plan }: { plan: BuildingPlan }) {
  const e = useMemo(() => electrical(plan), [plan]);
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>Outlets and lighting</summary>
      <table className="mt-2 w-full text-[11px]">
        <thead className="text-muted"><tr><th className="text-left font-normal">Room</th><th className="text-right font-normal">Receptacles</th><th className="text-right font-normal">Switches</th><th className="text-right font-normal">Lights</th></tr></thead>
        <tbody>
          {e.rooms.map((r, i) => (
            <tr key={i} className="border-t border-rule"><td>{r.room}{plan.floors?.length ? ` (${floorName(r.storey).toLowerCase()})` : ""}</td><td className="text-right tabular-nums">{r.receptacles}</td><td className="text-right tabular-nums">{r.switches}</td><td className="text-right tabular-nums">{r.lights}</td></tr>
          ))}
          <tr className="border-t border-rule font-medium"><td>Total</td><td className="text-right tabular-nums">{e.receptacles}{e.outdoor ? ` + ${e.outdoor} outside` : ""}</td><td className="text-right tabular-nums">{e.switches}</td><td className="text-right tabular-nums">{e.lights}</td></tr>
        </tbody>
      </table>
      {e.smokeAlarms > 0 && <p className="mt-1 text-xs">Smoke alarms: {e.smokeAlarms} (one in each bedroom and one on each storey).</p>}
      <p className="mt-1 text-[11px] text-muted">The least the codes ask (NEC 210.52: a receptacle every 12 ft of wall, one in each bath, laundry and garage; IRC E3903 and R314). Kitchen counter receptacles and appliance circuits need counters drawn, so they aren&apos;t counted. The electrician lays it out.</p>
    </details>
  );
} // prettier-ignore

const BMARK: Record<string, [string, string]> = { ...MARK, unknown: ["?", "text-muted"] };

/** A basement under the building: the dig on the real ground, a walkout, water and soil. */
export function BasementSection({ plan, block, onBasement }: { plan: BuildingPlan; block: Block; onBasement: (b: BuildingPlan["basement"]) => void }) {
  const heightAt = useGroundStore((s) => s.heightAt);
  const fields = useSiteStore((s) => s.fields);
  const [trial, setTrial] = useState<number>(BASEMENT.standard);
  // A basement in the plan sets the depth; otherwise it's a trial figure.
  const depth = plan.basement?.depth ?? trial;
  const setDepth = (d: number) => (plan.basement ? onBasement({ depth: d }) : setTrial(d));
  const out = outsideSize(plan);
  const dig = useMemo(
    () => (heightAt ? basementDig(heightAt, block.position[0], block.position[2], block.rotation_y, out.w, out.d, depth) : null),
    [heightAt, block.position, block.rotation_y, out.w, out.d, depth],
  );
  if (!heightAt || plan.rooms.every((r) => r.type === "garage" || r.type === "greenhouse")) return null;
  const gw = fields.groundwater?.status === "done" ? ((fields.groundwater.data as Sourced<Groundwater | null>)?.value ?? null) : null;
  const soil = fields.soil?.status === "done" ? ((fields.soil.data as Sourced<SoilComponent[] | null>)?.value ?? null) : null;
  const checks = dig ? basementChecks(dig, depth, gw, soil) : [];
  return (
    <details className="border-t border-rule px-4 py-3">
      <summary className={summary}>A basement under it</summary>
      {!dig ? (
        <p className="mt-2 text-xs text-muted">Part of the footprint is off the land data.</p>
      ) : (
        <div className="mt-2 space-y-1.5 text-xs">
          <label className="flex items-center gap-2">
            Floor below the highest ground
            <input type="number" min={BASEMENT.min} max={BASEMENT.max} step={0.1} value={depth} onChange={(e) => setDepth(Math.max(BASEMENT.min, Math.min(BASEMENT.max, Number(e.target.value) || BASEMENT.standard)))} className="input w-16" />
            m
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!plan.basement} onChange={(e) => onBasement(e.target.checked ? { depth } : null)} className="accent-[#2e6b59]" />
            Build it: draw it in 3D and count its walls
          </label>
          <p>Dig: <b>{fmt(dig.cutM3)} m³</b> ({fmt(dig.cutM3 * 1.30795)} yd³), {fmt(dig.minDepthM, 1)}–{fmt(dig.maxDepthM, 1)} m deep round the footprint.</p>
          <ul className="space-y-1">
            {checks.map((c) => (
              <li key={c.id} className="flex gap-1.5">
                <span className={`w-3 shrink-0 font-bold ${BMARK[c.status][1]}`}>{BMARK[c.status][0]}</span>
                <span>{c.label}<span className="block text-[11px] text-muted">{c.detail}</span></span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted">Bank measure on the elevation grid, with {OVERDIG} m of working room round the walls and the sides laid back {SIDE}:1 (OSHA&apos;s slope for the weakest soil, until it&apos;s tested). Built, the 3D model takes its walls down to its floor, with a walkout door on a side where the ground is down near that floor; the takeoff counts its 8 in walls. Rooms in it aren&apos;t laid out yet.</p>
        </div>
      )}
    </details>
  );
} // prettier-ignore

/** Cooling: the typical year hour by hour against the plan, the peak for the house and each room. */
export function CoolingSection({ plan, rotY, lat, lon, siteId }: { plan: BuildingPlan; rotY: number; lat: number; lon: number; siteId: string }) {
  const [weather, setWeather] = useState<Sourced<Weather | null> | "loading" | "error" | null>(null);
  const load = () => {
    if (weather && weather !== "error") return;
    setWeather("loading");
    api.siteWeather(siteId).then(setWeather).catch(() => setWeather("error"));
  };
  const w = weather && typeof weather === "object" ? weather : null;
  const c = useMemo(() => (w?.value ? coolingLoads(plan, rotY, lat, lon, w.value, DEFAULT_ASSUMPTIONS) : null), [w, plan, rotY, lat, lon]);
  if (plan.rooms.every((r) => r.type === "garage" || r.type === "greenhouse")) return null;
  const f = (cDeg: number) => Math.round((cDeg * 9) / 5 + 32);
  return (
    <details className="border-t border-rule px-4 py-3" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && load()}>
      <summary className={summary}>Cooling load by room</summary>
      {weather === "loading" || weather === null ? (
        <p className="mt-2 text-xs text-muted">Reading the typical year&apos;s weather…</p>
      ) : weather === "error" || !w?.value || !c ? (
        <p className="mt-2 text-xs text-muted">Unknown: {weather === "error" ? "couldn't reach the weather service" : (w?.note ?? "no typical-year weather here")}.</p>
      ) : (
        <div className="mt-2 space-y-1.5 text-xs">
          <p>
            Peak <b>{fmt(c.kw, 1)} kW</b> ({fmt(c.tons, 1)} tons) on {hourLabel(c.hour)}, at {f(c.outdoorC)} °F outside (the typical year&apos;s hottest hour is {f(c.hottestC)} °F).
          </p>
          <p className="text-muted">
            Of it: glass {fmt(c.parts.glass / 1000, 1)} kW, walls and roof {fmt(c.parts.envelope / 1000, 1)} kW, outside air {fmt(c.parts.air / 1000, 1)} kW, people and kitchen {fmt(c.parts.internal / 1000, 1)} kW.
          </p>
          <table className="w-full text-[11px]">
            <thead className="text-muted"><tr><th className="text-left font-normal">Room</th><th className="text-right font-normal">Its peak</th><th className="text-right font-normal">When</th></tr></thead>
            <tbody>
              {c.rooms.map((r) => (
                <tr key={`${r.storey}-${r.room}`} className="border-t border-rule"><td>{r.room}{plan.floors?.length ? ` (${floorName(r.storey).toLowerCase()})` : ""}</td><td className="text-right tabular-nums">{fmt(r.watts)} W</td><td className="text-right">{r.watts > 0 ? hourLabel(r.hour) : "–"}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-muted">
            {w.source}: {w.note} Each hour: sun on every window through glass of SHGC {COOLING.shgc} (less the eave&apos;s shade), walls and roof at the sol-air temperature, the systems assumptions&apos; U-values and air changes, and Manual J&apos;s people and kitchen gains; indoors 75 °F. Sensible heat only (dehumidifying is on top), and each hour without the walls&apos; heat storage, so peaks run high; a Manual J by the HVAC contractor sizes the unit.
          </p>
        </div>
      )}
    </details>
  );
} // prettier-ignore
