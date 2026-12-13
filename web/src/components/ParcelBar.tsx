import { useEffect } from "react";
import { areaM2, formatArea, formatLength, perimeterM } from "../parcel/geometry";
import { draftProblem, useParcelStore } from "../store/parcel";
import { useSiteStore } from "../store/site";

/** The bar over the map while a parcel boundary is being drawn: live figures and controls. */
export function ParcelBar() {
  const draft = useParcelStore((s) => s.draft);
  const { undo, cancel, save } = useParcelStore.getState();
  const site = useSiteStore((s) => s.sites.find((x) => x.id === draft?.siteId));

  useEffect(() => {
    if (!draft) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      if (e.key === "Escape") cancel();
      else if (e.key === "Enter") void save();
      else if (e.key === "Backspace" || (e.key === "z" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        undo();
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, undo, cancel, save]);

  if (!draft) return null;
  const n = draft.points.length;
  const problem = n >= 3 ? draftProblem(draft.points) : null;
  return (
    <div className="w-[min(36rem,calc(100vw-2rem))] rounded-xl border border-brass/40 bg-card/95 px-4 py-3 text-sm shadow-lg backdrop-blur">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">Drawing the boundary{site ? ` of ${site.name}` : ""}</span>
        <span className="font-mono text-xs text-muted tabular-nums">
          {n} corner{n === 1 ? "" : "s"}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-muted pointer-coarse:hidden">
        Click each corner in turn. Click the first corner or press Enter to finish; Backspace
        undoes; Esc cancels. Turn on Satellite (Layers) to trace fences and roads.
      </p>
      <p className="mt-0.5 hidden text-xs text-muted pointer-coarse:block">
        Tap each corner in turn, then tap the first corner (or Save) to close it. Pinch and drag to
        move the map.
      </p>
      {n >= 2 && (
        <p className="mt-2 font-mono text-xs tabular-nums">
          {n >= 3 && <>{formatArea(areaM2(draft.points))} · </>}
          {formatLength(perimeterM(draft.points, n >= 3))} {n >= 3 ? "around" : "so far"}
        </p>
      )}
      {(problem || draft.error) && (
        <p className="mt-1 text-xs text-red-700">{draft.error ?? problem}</p>
      )}
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={draft.saving || !!draftProblem(draft.points)}
          className="rounded bg-contour px-3 py-1 text-white disabled:opacity-40 pointer-coarse:min-h-11"
        >
          {draft.saving ? "Saving…" : "Save boundary"}
        </button>
        <button
          type="button"
          onClick={undo}
          disabled={!n}
          className="rounded border border-rule bg-card px-3 py-1 disabled:opacity-40 pointer-coarse:min-h-11"
        >
          Undo corner
        </button>
        <button
          type="button"
          onClick={cancel}
          className="ml-auto rounded px-2 py-1 text-xs text-muted hover:text-ink pointer-coarse:min-h-11 pointer-coarse:px-3"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
