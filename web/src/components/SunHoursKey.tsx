/** Key for the sun-hours map: the colour ramp in hours, and what's counted as shade. */
export function SunHoursKey({
  state,
  dayLabel,
  radius,
}: {
  state: { status: "computing" } | { status: "done"; max: number; area: string; source: string };
  dayLabel: string;
  radius: number;
}) {
  return (
    <div className="w-64 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
          Sun hours
        </span>
        <span className="text-white/55">{dayLabel.split(" · ")[0]}</span>
      </div>
      {state.status === "computing" ? (
        <p className="text-white/70">Tracing the sun every 15 minutes…</p>
      ) : (
        <>
          <div
            className="h-2.5 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, rgb(44,47,122), rgb(36,134,160) 35%, rgb(143,201,106) 70%, rgb(255,216,74))",
            }}
          />
          <div className="flex justify-between tabular-nums text-white/70">
            <span>0 h</span>
            <span>{state.max.toFixed(1)} h of direct sun</span>
          </div>
          <p className="text-[11px] leading-snug text-white/50">
            Within {radius} m of {state.area}, sampled every 15 minutes from sunrise to sunset.
            Shade from the ground ({state.source}, out to the edge of the detailed land), the mapped
            tree crowns, and your buildings as boxes to their mean roof height. Hills beyond the
            detailed land aren&apos;t counted, so early and late sun can read high in deep valleys.
          </p>
        </>
      )}
    </div>
  );
}
