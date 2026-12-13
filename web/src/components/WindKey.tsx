import type { Wind } from "../api/types";

const ORDER = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Key for the wind rose on the land: where the wind comes from, how often, how hard. */
export function WindKey({ wind, source }: { wind: Wind; source: string }) {
  const top = ORDER.filter((o) => (wind.rose[o] ?? 0) > 0)
    .sort((a, b) => wind.rose[b] - wind.rose[a])
    .slice(0, 3);
  return (
    <div className="w-64 space-y-1.5 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Wind</span>
        <span className="text-white/60">
          {wind.mean_mph == null ? "speed unknown" : `${wind.mean_mph} mph average`}
        </span>
      </div>
      <ul className="space-y-0.5">
        {top.map((o) => (
          <li key={o} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#3987e5]" />
            <span className="flex-1">From the {o}</span>
            <span className="tabular-nums">{wind.rose[o]}% of hours</span>
          </li>
        ))}
        {wind.calm_pct != null && (
          <li className="flex items-center gap-2 text-white/70">
            <span className="h-2.5 w-2.5" />
            <span className="flex-1">Calm</span>
            <span className="tabular-nums">{wind.calm_pct}%</span>
          </li>
        )}
      </ul>
      <p className="text-[11px] leading-snug text-white/50">
        Petals point where the wind comes from. Shelter belts and woodpiles go on that side; doors
        and outdoor rooms do better away from it. {wind.station}, {wind.station_km} km away, an open
        airport site ({source}); a sheltered lot sees less.
      </p>
    </div>
  );
}
