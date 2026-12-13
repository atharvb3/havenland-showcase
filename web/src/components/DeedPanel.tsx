import { useEffect, useMemo, useState } from "react";
import type { Site } from "../api/types";
import type { LonLat } from "../parcel/geometry";
import { formatArea, formatLength } from "../parcel/geometry";
import { parseDeed, plotDeed } from "../parcel/deed";
import { draftProblem, useParcelStore } from "../store/parcel";
import { useSiteStore } from "../store/site";
import { useIntakeStore } from "../store/intake";
import { BTN, BTN_PRIMARY, BTN_QUIET } from "./buttons";

const FT = 1200 / 3937;

/** How well a traverse closes, in the words surveyors use. */
function closureText(miss: number, precision: number | null): string {
  if (precision == null) return "Closes exactly.";
  const ft = miss / FT;
  return `Misses closing by ${ft < 10 ? ft.toFixed(2) : Math.round(ft)} ft (1 in ${Math.round(precision).toLocaleString("en-US")}).`;
}

/**
 * Plot a parcel from its deed: paste the metes-and-bounds description, pick the point of
 * beginning on the map, and see the figure, its area and how well it closes, before using it
 * as the boundary. A deed's bearings are from its own basis, so the figure can be turned.
 */
export function DeedPanel({ site, onClose }: { site: Site; onClose: () => void }) {
  // A legal description just read from a listing or document starts the box.
  const [text, setText] = useState(() => useIntakeStore.getState().legal ?? "");
  const [pob, setPob] = useState<LonLat | null>(
    site.boundary?.length ? site.boundary[0] : [site.lon, site.lat],
  );
  const [rotate, setRotate] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picking = useParcelStore((s) => s.picking !== null);
  const pickOnMap = useParcelStore((s) => s.pickOnMap);
  const setPreview = useParcelStore((s) => s.setPreview);
  const updateSite = useSiteStore((s) => s.updateSite);

  const parsed = useMemo(() => parseDeed(text), [text]);
  const plot = useMemo(
    () => (pob ? plotDeed(parsed.calls, pob, rotate) : null),
    [parsed, pob, rotate],
  );
  useEffect(() => {
    setPreview(plot && !parsed.unread.length && plot.ring.length >= 3 ? plot.ring : null);
  }, [plot, parsed, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const problem = plot ? draftProblem(plot.ring) : null;
  const incomplete = parsed.unread.length > 0;
  const use = async () => {
    if (!plot || problem || incomplete) return;
    setSaving(true);
    setError(null);
    try {
      await updateSite(site.id, { boundary: plot.ring });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded border border-rule bg-card/60 p-2.5 text-xs">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">Plot from the deed</span>
        <button type="button" onClick={onClose} className="text-muted" aria-label="Close">
          ✕
        </button>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder={
          "Paste the legal description, e.g.\nthence N 0°00'00\" E 660.00 feet;\nthence S 89°59'30\" E 660.00 feet; …"
        }
        className="w-full rounded border border-rule bg-paper p-1.5 font-mono text-[11px]"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            picking
              ? pickOnMap(null)
              : pickOnMap((p) => {
                  setPob(p);
                })
          }
          className={picking ? `${BTN} !border-brass !bg-brass-soft` : BTN}
          title="The deed's point of beginning: click it on the map (a found pin, a road corner)"
        >
          {picking ? "Click the point of beginning… (cancel)" : "Pick the point of beginning"}
        </button>
        <label
          className="flex items-center gap-1"
          title="The deed's bearings are from its own basis (magnetic north, an old survey): turn the figure to fit"
        >
          Turn
          <input
            type="number"
            step={0.25}
            value={rotate}
            onChange={(e) => setRotate(Number(e.target.value) || 0)}
            className="w-16 rounded border border-rule bg-paper px-1 py-0.5 text-right"
          />
          °
        </label>
      </div>
      {pob && (
        <p className="font-mono text-[11px] text-muted tabular-nums">
          Beginning at {pob[1].toFixed(6)}°, {pob[0].toFixed(6)}°
        </p>
      )}
      {parsed.calls.length > 0 && (
        <ol className="max-h-40 space-y-0.5 overflow-y-auto font-mono text-[11px] tabular-nums">
          {parsed.calls.map((c, i) => (
            <li key={i}>
              {i + 1}. {c.bearing} {c.distance}
              {c.chord && (
                <span className="text-muted">
                  {c.curve
                    ? ` (curve to the ${c.curve.turns}, ${formatLength(c.curve.arcM)} of arc)`
                    : " (curve, by its chord: the call gives no radius or turn, so its arc isn't counted)"}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {incomplete && (
        <div className="space-y-1 rounded border border-[#B4532A]/40 bg-[#B4532A]/5 p-1.5 text-[#8a3d1d]">
          <p className="font-medium">
            Incomplete: {parsed.unread.length} call{parsed.unread.length === 1 ? "" : "s"}{" "}
            couldn&apos;t be read, so the figure isn&apos;t the parcel and no area is given.
          </p>
          <ul className="space-y-0.5">
            {parsed.unread.map((u, i) => (
              <li key={i}>
                “{u.text}”: {u.why}.
              </li>
            ))}
          </ul>
          <p>Fix the call in the box (as the recorded deed writes it) to plot the rest.</p>
        </div>
      )}
      {parsed.skipped.length > parsed.unread.length && text.trim() && (
        <details className="text-muted">
          <summary>
            {parsed.skipped.length - parsed.unread.length} piece
            {parsed.skipped.length - parsed.unread.length === 1 ? "" : "s"} read as no call
          </summary>
          <ul className="mt-1 space-y-0.5">
            {parsed.skipped
              .filter((s) => !parsed.unread.some((u) => u.text === s))
              .map((s, i) => (
                <li key={i}>“{s}”</li>
              ))}
          </ul>
        </details>
      )}
      {plot && !incomplete && (
        <div className="space-y-0.5">
          <p className="tabular-nums">
            {formatArea(plot.areaM2)} · {formatLength(plot.perimeterM)} around ·{" "}
            {plot.corners.length} corners
          </p>
          <p
            className={
              plot.precision == null || plot.precision >= 5000 ? "text-[#1C8A64]" : "text-[#9a6a10]"
            }
          >
            {closureText(plot.misclosureM, plot.precision)}
            {plot.precision != null &&
              plot.precision < 5000 &&
              " That's loose for a boundary survey (many states ask 1 in 5,000 or better for rural land): check the calls against the deed."}
          </p>
        </div>
      )}
      {text.trim() && parsed.calls.length < 2 && (
        <p className="text-muted">Need at least two calls (a bearing and a distance each).</p>
      )}
      {(problem || error) && <p className="text-red-700">{error ?? problem}</p>}
      <div className="flex gap-2">
        {/* An incomplete description isn't a boundary: no button until every call reads. */}
        {!incomplete && (
          <button
            type="button"
            onClick={() => void use()}
            disabled={!plot || !!problem || saving}
            className={BTN_PRIMARY}
          >
            {saving ? "Saving…" : "Use as the boundary"}
          </button>
        )}
        <button type="button" onClick={onClose} className={BTN_QUIET}>
          Cancel
        </button>
      </div>
      <p className="text-[11px] leading-snug text-muted">
        Drawn from the deed's own calls, in US survey feet: not a survey. A plotted deed shows
        whether the description holds together and roughly where it lies; a surveyor sets the
        corners.
      </p>
    </div>
  );
}
