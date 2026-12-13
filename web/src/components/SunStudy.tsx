import { useEffect, useMemo, useRef, useState } from "react";
import {
  atSolarHour,
  clock,
  compassPoint,
  daylightHours,
  hourRange,
  sunAngles,
  sunDirection,
  type StudyDay,
} from "../scene/sun";

/**
 * The 3D view's sun study: pick a day (today, or the solstices and equinox), scrub or play the
 * day from sunrise to sunset, and read where the sun is. Hours are local solar time (noon =
 * sun due south), computed from the site's coordinates, not looked up anywhere.
 */

const PLAY_SECONDS = 14; // sunrise to sunset

interface Props {
  lat: number;
  lon: number;
  hour: number;
  onHour: (hour: number) => void;
  days: StudyDay[];
  dayId: string;
  onDay: (id: string) => void;
  /** The sun-path diagram (solstice and equinox arcs) in the 3D view. */
  pathOn: boolean;
  onPath: (on: boolean) => void;
  /** The sun-hours map for the chosen day (null where the land can't show it). */
  hoursOn?: boolean | null;
  onHours?: (on: boolean) => void;
}

export default function SunStudy({
  lat,
  lon,
  hour,
  onHour,
  days,
  dayId,
  onDay,
  pathOn,
  onPath,
  hoursOn = null,
  onHours,
}: Props) {
  const day = (days.find((d) => d.id === dayId) ?? days[0]).day;
  const [min, max] = useMemo(() => hourRange(lat, lon, day), [lat, lon, day]);
  const hours = useMemo(() => daylightHours(lat, lon, day), [lat, lon, day]);
  const { elevation, azimuth } = sunAngles(sunDirection(lat, lon, atSolarHour(day, lon, hour)));
  const [playing, setPlaying] = useState(false);
  const hourRef = useRef(hour);
  useEffect(() => {
    hourRef.current = hour;
  }, [hour]);

  // Play: sweep the day at a steady pace, then stop at sunset.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const perSecond = (max - min) / PLAY_SECONDS;
    const tick = (now: number) => {
      const next = hourRef.current + ((now - last) / 1000) * perSecond;
      last = now;
      if (next >= max) {
        onHour(max);
        setPlaying(false);
        return;
      }
      onHour(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, min, max, onHour]);

  const play = () => {
    if (playing) return setPlaying(false);
    if (hour >= max - 0.05) onHour(min);
    setPlaying(true);
  };

  const pickDay = (id: string) => {
    const next = (days.find((d) => d.id === id) ?? days[0]).day;
    const [lo, hi] = hourRange(lat, lon, next);
    onDay(id);
    onHour(Math.min(hi, Math.max(lo, hour)));
  };

  const length = hours ? hours.sunset - hours.sunrise : null;
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-black/60 px-3 py-2 text-white shadow-lg backdrop-blur">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={play}
          aria-label={playing ? "Pause the sun" : "Play the day"}
          title={playing ? "Pause" : "Play the day, sunrise to sunset"}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#7cc2aa] text-[#0f1512] hover:bg-[#9ad6c1]"
        >
          {playing ? (
            <svg viewBox="0 0 12 12" className="h-3 w-3" fill="currentColor" aria-hidden>
              <rect x="2" y="1.5" width="3" height="9" rx="0.6" />
              <rect x="7" y="1.5" width="3" height="9" rx="0.6" />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12" className="ml-0.5 h-3 w-3" fill="currentColor" aria-hidden>
              <path d="M2.5 1.3v9.4a.5.5 0 0 0 .77.42l7.2-4.7a.5.5 0 0 0 0-.84l-7.2-4.7a.5.5 0 0 0-.77.42Z" />
            </svg>
          )}
        </button>
        <select
          value={dayId}
          onChange={(e) => pickDay(e.target.value)}
          aria-label="Day of the sun study"
          className="rounded bg-white/10 px-1.5 py-1 text-xs text-white outline-none hover:bg-white/15 [&>option]:text-black"
        >
          {days.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
        <input
          type="range"
          min={min}
          max={max}
          step={0.05}
          value={Math.min(max, Math.max(min, hour))}
          onChange={(e) => {
            setPlaying(false);
            onHour(Number(e.target.value));
          }}
          className="w-44 min-w-0 accent-[#7cc2aa] max-md:flex-1 sm:w-56"
          aria-label="Time of day (solar time)"
        />
        <span className="w-10 text-right font-mono text-xs tabular-nums">{clock(hour)}</span>
        <button
          type="button"
          onClick={() => onPath(!pathOn)}
          aria-pressed={pathOn}
          title="The sun's track on the solstices and equinox, with solar hours"
          className={`shrink-0 rounded px-2 py-0.5 text-[11px] ${
            pathOn ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-white/10 text-white/80 hover:bg-white/20"
          }`}
        >
          Sun path
        </button>
        {hoursOn != null && (
          <button
            type="button"
            onClick={() => onHours?.(!hoursOn)}
            aria-pressed={hoursOn}
            title="Hours of direct sun on the ground for the chosen day, with shade from the land, trees and buildings"
            className={`shrink-0 rounded px-2 py-0.5 text-[11px] ${
              hoursOn
                ? "bg-[#7cc2aa] text-[#0f1512]"
                : "bg-white/10 text-white/80 hover:bg-white/20"
            }`}
          >
            Sun hours
          </button>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 text-[11px] text-white/65 tabular-nums">
        <span>
          {elevation > -0.833
            ? `Sun ${Math.max(0, elevation).toFixed(0)}° up, ${compassPoint(azimuth)} (${azimuth.toFixed(0)}°)`
            : "Sun below the horizon"}
        </span>
        <span>
          {hours && length !== null
            ? `${clock(hours.sunrise)}–${clock(hours.sunset)} · ${duration(length)} of daylight`
            : "No sunrise or sunset this day"}
        </span>
      </div>
      <div className="text-[11px] text-white/40">
        Solar time (noon = sun due south), from the site&apos;s coordinates
      </div>
    </div>
  );
}

/** 9.85 -> "9 h 51 m". */
function duration(hours: number): string {
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} m`;
}
