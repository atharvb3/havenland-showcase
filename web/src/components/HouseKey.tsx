import {
  KINDS,
  OUT_CLASSES,
  ROAD_CLEAR_M,
  spotSummary,
  type HouseSiting,
  type HouseSpot,
  type SiteKind,
} from "../building/houseSiting";
import { PREFABS, type Prefab } from "../building/prefab";

const FT = 0.3048;

/** The hard rules each kind is held to, beyond the Buildable area map's. */
function hardRules(kind: SiteKind): string {
  const g = KINDS[kind].gap;
  const parts = [`${Math.round(g.buildings / FT)} ft clear of buildings`];
  parts.push(`${Math.round(g.fields / FT)} ft of drain fields`);
  if (g.tanks) parts.push(`${Math.round(g.tanks / FT)} ft of septic tanks`);
  if (g.house) parts.push(`${Math.round(g.house / FT)} ft of the house (NFPA Firewise)`);
  parts.push(`${Math.round(ROAD_CLEAR_M / FT)} ft from a mapped road's centre line`);
  return parts.join(", ");
}

/**
 * Key for the homestead-siting map: what's being sited, the best three spots with each part of
 * their score, the parts no data could score, and a button to place (or move) it on one.
 */
export function HouseKey({
  state,
  kind,
  onKind,
  parcel,
  houseLabel,
  chosen,
  onChoose,
  onPlace,
  placeLabel,
  sources,
  prefab,
  onPrefab,
  zoningNote,
}: {
  state:
    | { status: "loading"; what: string }
    | { status: "computing" }
    | { status: "done"; siting: HouseSiting };
  kind: SiteKind;
  onKind: (k: SiteKind) => void;
  parcel: boolean;
  /** What's being sited: "a 10 × 8 m house", "the selected cabin". */
  houseLabel: string;
  chosen: number;
  onChoose: (i: number) => void;
  /** Put the house on the chosen spot (absent when the layout can't be edited). */
  onPlace?: () => void;
  placeLabel: string;
  sources: string[];
  /** The prefab being fitted (kind "prefab"), its size editable. */
  prefab?: Prefab;
  onPrefab?: (p: Prefab) => void;
  /** What the zoning district's name says about factory-built homes, if anything. */
  zoningNote?: string | null;
}) {
  // A map for the kind picked before this one (still on screen while the new one computes)
  // isn't shown under this kind's parts.
  const s = state.status === "done" && state.siting.kind === kind ? state.siting : null;
  const computing = state.status === "computing" || (state.status === "done" && !s);
  const spot: HouseSpot | undefined = s?.spots[chosen] ?? s?.spots[0];
  const spec = KINDS[kind];
  return (
    <div className="w-80 space-y-2 rounded bg-black/60 p-3 text-xs text-white shadow backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
          Homestead siting
        </span>
        <span className="text-white/60">{parcel ? "in the parcel" : "within 150 m"}</span>
      </div>
      <label className="flex items-center gap-2">
        <span className="text-white/70">Site a</span>
        <select
          value={kind}
          onChange={(e) => onKind(e.target.value as SiteKind)}
          className="flex-1 rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
        >
          {(Object.keys(KINDS) as SiteKind[]).map((k) => (
            <option key={k} value={k}>
              {KINDS[k].label}
            </option>
          ))}
        </select>
      </label>
      {kind === "prefab" && prefab && onPrefab && (
        <div className="space-y-1">
          <select
            value={PREFABS.some((p) => p.id === prefab.id) ? prefab.id : "custom"}
            onChange={(e) => {
              const p = PREFABS.find((x) => x.id === e.target.value);
              if (p) onPrefab(p);
            }}
            className="w-full rounded bg-white/90 px-1 py-0.5 text-[#0f1512]"
          >
            {PREFABS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} (typically {p.wFt} × {p.lFt} ft)
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-white/80">
            Your model:
            <input
              type="number"
              min={6}
              max={40}
              step={0.5}
              value={prefab.wFt}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 6 && v <= 40) onPrefab({ ...prefab, wFt: v });
              }}
              className="w-14 rounded bg-white/90 px-1 text-right text-[#0f1512]"
            />
            ×
            <input
              type="number"
              min={10}
              max={120}
              step={1}
              value={prefab.lFt}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 10 && v <= 120) onPrefab({ ...prefab, lFt: v });
              }}
              className="w-14 rounded bg-white/90 px-1 text-right text-[#0f1512]"
            />
            ft
          </label>
          <p className="text-[11px] leading-snug text-white/60">
            {prefab.note} Use the dealer&apos;s spec sheet for the size set on the pad.
          </p>
          {zoningNote && <p className="leading-snug text-[#f0c27a]">{zoningNote}</p>}
        </div>
      )}
      {state.status === "loading" && <p className="text-white/70">Loading {state.what}…</p>}
      {computing && <p className="text-white/70">Trying every spot…</p>}
      {s && (
        <>
          <p className="text-white/70">
            {s.passed.toLocaleString()} of {s.tried.toLocaleString()} spots could hold {houseLabel}
            {s.passed ? "; the best three:" : "."}
          </p>
          {s.spots.length > 0 && (
            <ol className="space-y-1">
              {s.spots.map((p, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => onChoose(i)}
                    className={`flex w-full items-baseline gap-2 rounded px-1.5 py-1 text-left ${
                      i === (s.spots[chosen] ? chosen : 0) ? "bg-white/15" : "hover:bg-white/10"
                    }`}
                  >
                    <span className="font-mono text-white/60">{i + 1}</span>
                    <span className="flex-1 leading-snug">{spotSummary(p, kind)}</span>
                    <span className="tabular-nums text-white/75">{Math.round(100 * p.score)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {spot && (
            <div className="rounded bg-white/5 p-2 leading-snug">
              <ul className="space-y-0.5">
                {spec.parts.map((part) => {
                  const v = spot.parts[part.id];
                  if (!v) return null;
                  return (
                    <li key={part.id} className="flex items-start gap-2">
                      <span
                        className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{
                          background:
                            v.score == null
                              ? "#9a9a9a"
                              : `rgb(${Math.round(226 + (47 - 226) * v.score)},${Math.round(
                                  169 + (143 - 169) * v.score,
                                )},${Math.round(59 + (91 - 59) * v.score)})`,
                        }}
                      />
                      <span className="flex-1">
                        <span className="text-white/60">{part.label}: </span>
                        {v.text}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {onPlace && (
                <button
                  type="button"
                  onClick={onPlace}
                  className="mt-1.5 rounded bg-[#7cc2aa] px-2 py-0.5 text-[11px] text-[#0f1512] hover:bg-[#9ad6c1]"
                >
                  {placeLabel}
                </button>
              )}
            </div>
          )}
          {!s.spots.length && (
            <div className="text-[#f0c27a]">
              No spot holds the whole footprint clear of the setback strip, the floodplain,
              wetlands, steep ground, the gaps below and drainage lines. Try a smaller building, or
              the Buildable area map&apos;s settings.
            </div>
          )}
          <ul className="space-y-0.5">
            {OUT_CLASSES.filter((c) => c.color).map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color! }} />
                <span className="flex-1">{c.label}</span>
              </li>
            ))}
            <li className="flex items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-sm"
                style={{ background: "linear-gradient(90deg, #e2a93b, #2f8f5b)" }}
              />
              <span className="flex-1">Could go here: amber worst, green best</span>
            </li>
          </ul>
          {s.unknown.length > 0 && (
            <p className="text-[11px] leading-snug text-white/60">
              Not scored (no data):{" "}
              {s.unknown
                .map((id) => (spec.parts.find((p) => p.id === id)?.label ?? id).toLowerCase())
                .join(", ")}
              .
            </p>
          )}
          <p className="text-[11px] leading-snug text-white/50">
            Havenland&apos;s weights:{" "}
            {spec.parts.map((p) => `${p.label.toLowerCase()} ${p.weight}`).join(", ")}; a
            spot&apos;s score is over the parts with data. Hard rules: the Buildable area
            map&apos;s, {hardRules(kind)}, off drainage lines that carry half an acre or more.{" "}
            {sources.join("; ")}.
          </p>
        </>
      )}
    </div>
  );
}
