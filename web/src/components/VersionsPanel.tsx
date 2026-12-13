import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api/client";
import type { LayoutVersion } from "../api/types";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { delta, layoutSummary, type SummaryRow } from "../building/summary";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** A value with its unit, and the US unit beside the metric one. */
function show(v: number, unit: SummaryRow["unit"], signed = false) {
  const sign = signed && v > 0 ? "+" : "";
  const us =
    unit === "m"
      ? ` (${sign}${fmt(v * 3.28084)} ft)`
      : unit === "m²"
        ? ` (${sign}${fmt(v * 10.7639)} ft²)`
        : unit === "m³"
          ? ` (${sign}${fmt(v * 1.30795)} yd³)`
          : "";
  const digits = unit === "%" || (unit === "kW" && v % 1) ? 1 : 0;
  return `${sign}${fmt(v, digits)}${unit ? ` ${unit}` : ""}${us}`;
}

/** Inside the layout panel: keep named versions of the layout, go back to one, compare them. */
export function VersionsPanel() {
  const owner = useLayoutStore((s) => s.owner);
  // The versions loaded, and whose: a list for another layout reads as still loading.
  const [loaded, setLoaded] = useState<{ key: string; list: LayoutVersion[] } | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const key = JSON.stringify(owner);
  const versions = loaded?.key === key ? loaded.list : null;
  const setVersions = (f: (vs: LayoutVersion[] | null) => LayoutVersion[] | null) =>
    setLoaded((l) => ({ key, list: f(l?.key === key ? l.list : null) ?? [] }));
  const failed = error?.key === key ? error.text : null;
  const setFailed = (text: string | null) => setError(text ? { key, text } : null);

  useEffect(() => {
    const o = useLayoutStore.getState().owner;
    if (!o) return;
    let live = true;
    api
      .listVersions(o)
      .then((list) => live && setLoaded({ key, list }))
      .catch((e) => live && setError({ key, text: String(e) }));
    return () => {
      live = false;
    };
  }, [key]);
  if (!owner) return null;

  const save = async () => {
    const s = useLayoutStore.getState();
    setBusy(true);
    setFailed(null);
    try {
      const v = await api.saveVersion(owner, {
        name: name.trim() || `Version ${(versions?.length ?? 0) + 1}`,
        layout: {
          blocks: s.blocks,
          scene: s.scene,
          land_edits: s.landEdits,
          scan_removals: s.scanRemovals,
        },
      });
      setVersions((vs) => [v, ...(vs ?? [])]);
      setName("");
    } catch (e) {
      setFailed(String(e).replace(/^.*→ \d+ /, ""));
    } finally {
      setBusy(false);
    }
  };
  const open = (v: LayoutVersion) => {
    const s = useLayoutStore.getState();
    s.applyChange({
      blocks: v.layout.blocks,
      landEdits: v.layout.land_edits ?? [],
      scanRemovals: v.layout.scan_removals ?? [],
    });
    s.select(null);
    s.selectEdit(null);
  };
  const drop = async (v: LayoutVersion) => {
    if (!window.confirm(`Delete the version "${v.name}"?`)) return;
    try {
      await api.deleteVersion(owner, v.id);
      setVersions((vs) => vs?.filter((x) => x.id !== v.id) ?? null);
      setTicked((t) => t.filter((id) => id !== v.id));
    } catch (e) {
      setFailed(String(e));
    }
  };

  return (
    <details className="border-t border-white/10 pt-2 text-xs" open={!!versions?.length}>
      <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Versions{versions?.length ? ` (${versions.length})` : ""}
      </summary>
      <div className="mt-1.5 space-y-1.5">
        <div className="flex gap-1">
          <input
            value={name}
            maxLength={60}
            placeholder="Name, e.g. Barn to the east"
            aria-label="Version name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="min-w-0 flex-1 rounded bg-white/90 px-1.5 py-0.5 text-[#0f1512]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={save}
            className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25 disabled:opacity-50"
            title="Keep a copy of the layout as it is on screen now"
          >
            Keep
          </button>
        </div>
        {failed && <p className="text-red-300">{failed}</p>}
        {versions === null && !failed && <p className="text-white/50">Loading versions…</p>}
        {versions?.map((v) => (
          <div key={v.id} className="flex items-center gap-1">
            <label className="flex min-w-0 flex-1 items-center gap-1.5" title="Tick to compare">
              <input
                type="checkbox"
                checked={ticked.includes(v.id)}
                onChange={(e) =>
                  setTicked((t) =>
                    e.target.checked ? [...t, v.id].slice(-3) : t.filter((id) => id !== v.id),
                  )
                }
                className="accent-[#7cc2aa]"
              />
              <span className="truncate">{v.name}</span>
              <span className="shrink-0 text-white/40">{v.created_at.slice(5, 10)}</span>
            </label>
            <button
              type="button"
              onClick={() => open(v)}
              className="rounded bg-white/10 px-1.5 py-0.5 hover:bg-white/20"
              title="Put this version on screen (Undo brings the current one back)"
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => drop(v)}
              className="rounded bg-white/10 px-1.5 py-0.5 hover:bg-red-500/60"
              aria-label={`Delete ${v.name}`}
            >
              ×
            </button>
          </div>
        ))}
        {versions && versions.length > 0 && (
          <button
            type="button"
            disabled={!ticked.length}
            onClick={() => setComparing(true)}
            className="w-full rounded bg-[#7cc2aa] px-2 py-1 text-[#0f1512] disabled:opacity-40"
          >
            {ticked.length
              ? `Compare ${ticked.length === 1 ? "it" : `these ${ticked.length}`} with the current layout`
              : "Compare (tick up to 3)"}
          </button>
        )}
        <p className="text-[11px] leading-snug text-white/45">
          A version keeps the buildings, plans and land edits as they are on screen. Opening one is
          an undoable change; save the layout to keep it.
        </p>
      </div>
      {comparing && versions && (
        <CompareOverlay
          versions={versions.filter((v) => ticked.includes(v.id))}
          onClose={() => setComparing(false)}
        />
      )}
    </details>
  );
}

/** The current layout and the ticked versions side by side, row by row. */
function CompareOverlay({ versions, onClose }: { versions: LayoutVersion[]; onClose: () => void }) {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const base = useGroundStore((s) => s.base);
  // Measuring the earthworks takes a moment: draw the frame first.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 30);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const columns = useMemo(
    () =>
      ready
        ? [
            { name: "Current layout", rows: layoutSummary(blocks, edits, base) },
            ...versions.map((v) => ({
              name: v.name,
              rows: layoutSummary(v.layout.blocks, v.layout.land_edits ?? [], base),
            })),
          ]
        : null,
    [ready, blocks, edits, base, versions],
  );
  const ref = columns?.[0].rows ?? [];
  // Rows that are zero in every column say nothing.
  const shown = ref.map((_, i) => i).filter((i) => columns?.some((c) => c.rows[i].value !== 0));
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Compare versions"
        className="max-h-full w-full max-w-4xl overflow-auto rounded bg-[#141c18] p-4 text-sm text-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
            Compare versions
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20"
          >
            Close
          </button>
        </div>
        {!columns ? (
          <p className="text-white/60">Measuring each version…</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="py-1 text-left font-normal" />
                {columns.map((c, i) => (
                  <th key={i} className="px-2 py-1 text-right font-medium">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={ref[i].key} className="border-t border-white/10">
                  <td className="py-1 pr-2 text-white/70">{ref[i].label}</td>
                  {columns.map((c, j) => {
                    const row = c.rows[i];
                    const d = j ? delta(row.value, ref[i].value) : null;
                    const good = d && row.better ? (row.better === "lower") === d < 0 : null;
                    return (
                      <td key={j} className="px-2 py-1 text-right tabular-nums">
                        {row.value == null ? (
                          <span className="text-white/45" title={row.why}>
                            unknown
                          </span>
                        ) : (
                          show(row.value, row.unit)
                        )}
                        {d != null && Math.abs(d) > 1e-6 && (
                          <div
                            className={
                              good == null
                                ? "text-white/50"
                                : good
                                  ? "text-[#7cc2aa]"
                                  : "text-[#f2a65e]"
                            }
                          >
                            {show(d, row.unit, true)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-[11px] leading-snug text-white/45">
          Each change is against the current layout: green where it&apos;s plainly better (less
          earth moved, fewer plan problems), orange where it&apos;s worse. Earthworks are measured
          on the elevation grid, each edit on the ground the earlier ones left. Costs aren&apos;t
          compared: there&apos;s no honest unit price to use yet.
        </p>
      </div>
    </div>,
    document.body,
  );
}
