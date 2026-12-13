import {
  FIELD_CLEAR_M,
  MAX_SLOPE_PCT,
  SITING_CLASSES,
  type SepticPlacement,
  type Siting,
} from "../building/septicSiting";

const FT = 0.3048;
const area = (m2: number) =>
  m2 >= 4046.86
    ? `${(m2 / 4046.86).toFixed(1)} ac`
    : `${Math.round(m2).toLocaleString("en-US")} m²`;

/** Key for the septic siting map: where a drain field could go, and the roomiest spot. */
export function SepticKey({
  state,
  parcel,
  onPlace,
  placeLabel,
  placement = null,
  onPlaceAnyway,
}: {
  state:
    | { status: "loading" | "computing" }
    | { status: "error"; message: string }
    | { status: "done"; siting: Siting };
  parcel: boolean;
  /** Move or place the septic block on the best spot (absent when the layout can't be edited). */
  onPlace?: () => void;
  placeLabel: string;
  /** What the last "place" found: placed by gravity, only uphill, or no fit at all. */
  placement?:
    | { kind: "placed" | "uphill"; placement: SepticPlacement; building: string | null }
    | { kind: "none" }
    | null;
  /** Place it on the uphill spot anyway (it will need a pump). */
  onPlaceAnyway?: () => void;
}) {
  const s = state.status === "done" ? state.siting : null;
  const total = s
    ? Object.entries(s.areaM2).reduce((a, [k, v]) => (k === "outside" ? a : a + v), 0)
    : 0;
  return (
    <div className="w-72 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
          Septic siting
        </span>
        <span className="text-white/60">{parcel ? "in the parcel" : "within 150 m"}</span>
      </div>
      {state.status === "loading" && <p className="text-white/70">Loading the soil survey…</p>}
      {state.status === "computing" && <p className="text-white/70">Checking the ground…</p>}
      {state.status === "error" && <p className="text-[#f0a08f]">Unavailable: {state.message}</p>}
      {s && (
        <>
          <ul className="space-y-1">
            {SITING_CLASSES.filter((c) => c.color).map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color! }} />
                <span className="flex-1">{c.label}</span>
                <span className="tabular-nums text-white/75">
                  {s.areaM2[c.id] ? area(s.areaM2[c.id]) : "—"}
                  {total > 0 && s.areaM2[c.id] > 0 && (
                    <span className="text-white/45">
                      {" "}
                      · {Math.round((100 * s.areaM2[c.id]) / total)}%
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="rounded bg-white/5 p-2 leading-snug">
            {s.best ? (
              <>
                <div>
                  Roomiest spot on {s.best.soil === "good" ? "not limited" : "somewhat limited"}{" "}
                  soil: {Math.round(s.best.clearM / FT)} ft ({s.best.clearM.toFixed(0)} m) clear all
                  round.
                </div>
                <div className={s.best.fits ? "text-[#9ad6c1]" : "text-[#f0c27a]"}>
                  {s.best.fits
                    ? "A 9 × 18 m drain field fits there at any turn."
                    : `Tight: a 9 × 18 m field needs ${FIELD_CLEAR_M.toFixed(0)} m clear at any turn; it may fit turned along the clear ground, or a smaller engineered system.`}
                </div>
                {onPlace && (
                  <button
                    type="button"
                    onClick={onPlace}
                    className="mt-1.5 rounded bg-[#7cc2aa] px-2 py-0.5 text-[11px] text-[#0f1512] hover:bg-[#9ad6c1]"
                  >
                    {placeLabel}
                  </button>
                )}
                {placement && <PlacementNote p={placement} onAnyway={onPlaceAnyway} />}
              </>
            ) : (
              <div className="text-[#f0c27a]">
                No ground here is clear of the setbacks, under {MAX_SLOPE_PCT}% and on soil NRCS
                rates better than very limited. An engineered system (mound, drip, aerobic) may
                still work: ask a designer.
              </div>
            )}
          </div>
          <p className="text-[11px] leading-snug text-white/50">
            Rules of thumb: 100 ft from wells, 10 ft from buildings and the property line, slopes up
            to {MAX_SLOPE_PCT}%. Soil: NRCS septic absorption field ratings (SSURGO). The county
            sets the real setbacks after a percolation test.
          </p>
        </>
      )}
    </div>
  );
}

const m = (v: number | null) => (v == null ? "unknown" : `${Math.abs(v).toFixed(1)} m`);

/** What "place" did: the downhill order it found, or why it couldn't. */
function PlacementNote({
  p,
  onAnyway,
}: {
  p:
    | { kind: "placed" | "uphill"; placement: SepticPlacement; building: string | null }
    | { kind: "none" };
  onAnyway?: () => void;
}) {
  if (p.kind === "none") {
    return (
      <p className="mt-1.5 text-[#f0c27a]">
        Couldn&apos;t place it: no spot fits the tank and a 9 × 18 m field clear of the setbacks.
      </p>
    );
  }
  const { tankDropM, fieldDropM } = p.placement;
  const from = p.building ?? "the building";
  if (p.kind === "placed") {
    return (
      <p className="mt-1.5 text-[#9ad6c1]">
        Placed downhill: {tankDropM == null ? "" : `${from} → tank ${m(tankDropM)} lower → `}
        field {m(fieldDropM)} lower at its highest, tank turned toward {from}.
      </p>
    );
  }
  return (
    <div className="mt-1.5 text-[#f0c27a]">
      <p>
        No spot on suitable soil drains by gravity from {from}: at the best one the{" "}
        {tankDropM != null && tankDropM < 0
          ? `tank sits ${m(tankDropM)} above ${from}`
          : `field rises ${m(fieldDropM)} above the tank`}
        . It would need a pump or a pressure-dosed system.
      </p>
      {onAnyway && (
        <button
          type="button"
          onClick={onAnyway}
          className="mt-1 rounded bg-white/15 px-2 py-0.5 text-[11px] text-white hover:bg-white/25"
        >
          Place it anyway (needs a pump)
        </button>
      )}
    </div>
  );
}
