import { useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api/client";
import type { Place } from "../api/types";
import { isSpot, shortLabel } from "../search/place";

/**
 * Search the map: an address, town, landmark, or "lat, lon". Searches on Enter (the geocoder's
 * usage policy rules out search-as-you-type). Picking a town flies there; picking coordinates,
 * an address or a street also drops the pin and fills the Site Card. A typed street address that
 * landed somewhere else (another street, the town) says so before and after it's picked.
 */
export function PlaceSearch({
  onFly,
  onPick,
}: {
  onFly: (place: Place) => void;
  /** A spot was picked: the place, and the words that were searched for. */
  onPick: (place: Place, query: string) => void;
}) {
  const [q, setQ] = useState("");
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "busy" }
    | { kind: "results"; places: Place[]; attribution: string | null }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Arrow keys step through the results; Esc goes back to the box.
  const step = (e: KeyboardEvent, from: number | null) => {
    const items = [...(list.current?.querySelectorAll("button") ?? [])];
    if (e.key === "Escape") {
      setState({ kind: "idle" });
      input.current?.focus();
      return;
    }
    if (!items.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    if (from == null) return items[0].focus();
    const next = from + (e.key === "ArrowDown" ? 1 : -1);
    if (next < 0) input.current?.focus();
    else items[Math.min(next, items.length - 1)].focus();
  };

  const choose = (p: Place, query: string) => {
    onFly(p);
    if (isSpot(p)) onPick(p, query);
    setState({ kind: "idle" });
    setQ(shortLabel(p));
  };

  const search = async () => {
    const text = q.trim();
    if (text.length < 2) return;
    setState({ kind: "busy" });
    try {
      const res = await api.geocode(text);
      if (res.places.length === 1 && res.places[0].kind === "coordinates") {
        choose(res.places[0], text);
        return;
      }
      setState({ kind: "results", places: res.places, attribution: res.attribution });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="w-80 max-w-[calc(100vw-2rem)] text-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        role="search"
        className="flex overflow-hidden rounded-full border border-rule bg-card/95 shadow-md backdrop-blur focus-within:border-contour focus-within:ring-2 focus-within:ring-contour"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          ref={input}
          onKeyDown={(e) => step(e, null)}
          placeholder="Search a place, address, or lat, lon"
          aria-label="Search a place"
          id="place-search"
          className="min-w-0 flex-1 bg-transparent px-4 py-2 outline-none pointer-coarse:py-3"
        />
        <button
          type="submit"
          className="px-4 text-contour hover:bg-contour-soft focus-visible:bg-contour-soft focus-visible:outline-none disabled:opacity-50"
          disabled={state.kind === "busy"}
        >
          {state.kind === "busy" ? "…" : "Go"}
        </button>
      </form>
      <p className="sr-only" role="status" aria-live="polite">
        {state.kind === "busy"
          ? "Searching…"
          : state.kind === "results"
            ? `${state.places.length} result${state.places.length === 1 ? "" : "s"}${state.places.some((p) => p.match === "approximate") ? ", not all at this exact address" : ""}. Arrow down to reach them.`
            : state.kind === "error"
              ? state.message
              : ""}
      </p>
      {state.kind === "results" && (
        <div className="mt-1.5 overflow-hidden rounded-xl border border-rule bg-card shadow-lg">
          {state.places.length === 0 && (
            <div className="px-4 py-3 text-muted">Nothing found. Try a town and state.</div>
          )}
          <ul ref={list}>
            {state.places.map((p, i) => (
              <li key={`${p.lat},${p.lon},${p.label}`}>
                <button
                  type="button"
                  onClick={() => choose(p, q)}
                  onKeyDown={(e) => step(e, i)}
                  className="block w-full px-4 py-2 text-left hover:bg-contour-soft focus-visible:bg-contour-soft pointer-coarse:py-3"
                >
                  <span className="block font-medium">{p.name}</span>
                  <span className="block truncate text-xs text-muted">{p.label}</span>
                  {p.match === "approximate" && (
                    <span className="mt-1 inline-block rounded bg-brass-soft px-1.5 py-0.5 text-[11px] font-medium text-brass">
                      Approximate: not this exact address
                    </span>
                  )}
                  {p.match === "exact" && (
                    <span className="mt-1 inline-block text-[11px] text-contour">
                      ✓ Matches the house number and street
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {state.attribution && (
            <div className="border-t border-rule px-4 py-1.5 text-[11px] text-muted">
              Search by {state.attribution}
            </div>
          )}
        </div>
      )}
      {state.kind === "error" && (
        <div className="mt-1.5 rounded-xl border border-rule bg-card px-4 py-2 text-xs text-muted shadow">
          {state.message}
        </div>
      )}
    </div>
  );
}
