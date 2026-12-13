/** Key for the views map: how much of the detailed land is in sight, from where. */
export function ViewKey({
  state,
}: {
  state:
    | { status: "computing" }
    | {
        status: "done";
        share: number;
        areaHa: number;
        from: string;
        trees: boolean;
        source: string;
      };
}) {
  return (
    <div className="w-64 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">Views</div>
      {state.status === "computing" ? (
        <p className="text-white/70">Tracing sight lines…</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-[rgb(255,214,120)]" />
            <span className="flex-1">In view</span>
            <span className="tabular-nums">
              {Math.round(state.share * 100)}% · {Math.round(state.areaHa)} ha
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-[rgb(24,33,52)]" />
            <span>Out of sight</span>
          </div>
          <p className="text-[11px] leading-snug text-white/50">
            From {state.from}, at eye height, over the detailed square (1.2 km). Sight lines are
            blocked by the ground ({state.source}){state.trees ? " and the mapped tree crowns" : ""}
            ; buildings aren&apos;t counted, and distant hills beyond the square are left out.
          </p>
        </>
      )}
    </div>
  );
}
