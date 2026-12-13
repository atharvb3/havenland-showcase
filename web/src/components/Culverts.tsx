import { useState } from "react";
import { useActiveSite } from "../store/site";
import { DESIGN_STORMS, useRainfall, useRainfallStore } from "../store/rainfall";
import { channelSlope, type Crossing, type NaturalFlow } from "../terrain/crossings";
import { PIPES, sizeCulvert, type PipeKind } from "../terrain/culvert";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const CFS = 35.3147;

/** In the drive panel: a first culvert size for each drainage the drive crosses. */
export function Culverts({ crossings, flow }: { crossings: Crossing[]; flow: NaturalFlow }) {
  const site = useActiveSite();
  const rain = useRainfall(site?.lat, site?.lon, crossings.length > 0);
  const ari = useRainfallStore((s) => s.ari);
  const setAri = useRainfallStore((s) => s.setAri);
  const [c, setC] = useState(0.3);
  const [pipe, setPipe] = useState<PipeKind>("corrugated");
  if (!crossings.length) return null;
  const known = rain && rain !== "error" ? rain : null;
  return (
    <details className="rounded bg-white/5 p-1.5">
      <summary className="cursor-pointer text-white/70">Culvert sizes</summary>
      <div className="mt-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={ari}
            onChange={(e) => setAri(Number(e.target.value))}
            aria-label="Culvert design storm"
            className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
          >
            {DESIGN_STORMS.map((y) => (
              <option key={y} value={y}>
                {y}-year storm
              </option>
            ))}
          </select>
          <select
            value={pipe}
            onChange={(e) => setPipe(e.target.value as PipeKind)}
            aria-label="Pipe"
            className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
          >
            {(Object.keys(PIPES) as PipeKind[]).map((k) => (
              <option key={k} value={k}>
                {PIPES[k].label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1" title="Share of the rain that runs off">
            <span className="text-white/60">Runoff C</span>
            <input
              type="number"
              min={0.05}
              max={0.95}
              step={0.05}
              value={c}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setC(Math.min(0.95, Math.max(0.05, v)));
              }}
              className="w-14 rounded bg-white/90 px-1 py-0.5 text-right text-[#0f1512]"
            />
          </label>
        </div>
        {!rain ? (
          <p className="text-white/50">Reading NOAA&apos;s rainfall atlas…</p>
        ) : !known || known.status !== "ok" ? (
          <p className="text-white/60">
            Can&apos;t size: the design storm is unknown here (
            {rain === "error" ? "the rainfall service couldn't be reached" : rain.note})
          </p>
        ) : (
          crossings.map((x, i) => {
            const size = sizeCulvert({
              rain: known,
              ari,
              areaM2: x.areaM2,
              pathM: flow.longest[x.cell],
              fallM: flow.top[x.cell] - flow.filled[x.cell],
              channelSlope: channelSlope(flow, x.cell),
              c,
              pipe,
            });
            if (!size) return null;
            return (
              <p key={i} className="text-[#9fd3e6]">
                At {fmt(x.along)} m: peak {fmt(size.peakM3s, 2)} m³/s ({fmt(size.peakM3s * CFS, 1)}{" "}
                cfs) from {fmt(size.intensityMmH)} mm/h over {fmt(size.tcMin)} min.{" "}
                {size.pipeIn ? (
                  <>
                    A <b>{size.pipeIn}″</b> pipe carries it full at {fmt(size.slope * 100, 1)} %.
                  </>
                ) : (
                  "More than one 96″ pipe carries: a box culvert or a ford, for an engineer."
                )}
              </p>
            );
          })
        )}
        <p className="text-[11px] leading-snug text-white/45">
          Rational method: Kirpich time of concentration on the longest flow path, NOAA Atlas 14
          rain over that time, C your share of it that runs off (the classic ASCE table in FHWA
          HEC-22 gives 0.10–0.30 for unimproved land), and Manning full flow at the channel&apos;s
          slope (at least 0.5 %). A planning size: inlets often limit a culvert first (FHWA HDS-5),
          and the county may set a minimum size.
        </p>
      </div>
    </details>
  );
}
