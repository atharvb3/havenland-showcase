import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { SoilComponent, Sourced, Staples } from "../api/types";
import { computeSystems } from "../building/systems";
import { staplesFor } from "../building/staples";
import { useAccountStore } from "../store/account";
import { useLayoutStore } from "../store/layout";
import { useSiteStore } from "../store/site";

let once: Promise<Staples> | null = null;
const fmt = (n: number) => Math.round(n).toLocaleString();

/**
 * In the layout panel: a household's staples for a year (flour, eggs, meat, milk) from USDA ERS,
 * and what raises them, from the published yields api/app/staples.py serves. Wheat acres use the
 * soil survey's wheat yield where it gives one.
 */
export function StaplesPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const soilField = useSiteStore((s) => s.fields.soil);
  const household = useAccountStore((s) => s.settings.household);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Staples | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [peopleSet, setPeopleSet] = useState<number | null>(null);

  useEffect(() => {
    if (!open || data) return;
    once ??= api.staples();
    once.then(setData).catch((e: unknown) => {
      once = null;
      setError(String((e as { detail?: unknown }).detail ?? e));
    });
  }, [open, data]);

  const bedroomsPeople = useMemo(() => computeSystems({ blocks, precipMmYear: null, solarKwhYear: null }).people, [blocks]);
  const people = peopleSet ?? household ?? bedroomsPeople;
  const soil = soilField?.status === "done" ? ((soilField.data as Sourced<SoilComponent[] | null>)?.value ?? null) : null;
  const wheat = soil?.find((c) => c.wheat_bu != null) ?? null;
  const lines = useMemo(() => (data ? staplesFor(data, people, wheat?.wheat_bu ?? null) : []), [data, people, wheat]);

  return (
    <details className="space-y-1.5 rounded bg-white/5 p-2 text-xs" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-white/60 uppercase">Staples: flour, eggs, meat, milk</summary>
      <label className="flex items-center gap-1 text-white/70">
        People
        <input type="number" min={0} max={60} step={1} value={people} aria-label="People to feed"
          onChange={(e) => setPeopleSet(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
          className="w-12 rounded bg-white/90 px-1 py-0.5 text-[#0f1512]" />
      </label>
      {error ? (
        <p className="text-white/60">Unknown: USDA&apos;s food tables couldn&apos;t be read ({error}).</p>
      ) : !data ? (
        <p className="text-white/50">Reading USDA&apos;s food tables…</p>
      ) : people === 0 ? (
        <p className="text-white/60">How many people to feed? No bedrooms are drawn and no household is set in Settings.</p>
      ) : (
        <>
          <ul className="space-y-1">
            {lines.map((l) => (
              <li key={l.food}>
                <div className="flex justify-between gap-2">
                  <span className="text-white/70">{l.food}</span>
                  <span className="tabular-nums">{l.amount == null ? "unknown" : `${fmt(l.amount)} ${l.unit} a year`}</span>
                </div>
                {l.amount != null && (
                  <div className="text-[11px] text-white/50">
                    {l.supply ?? "What raises it: unknown (no published yield read yet)"}
                    {l.year ? ` · ERS ${l.year}` : ""}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="text-[11px] leading-snug text-white/45">
            {data.note} Per person: {data.per_person[0]?.source}. Yields:{" "}
            {[...new Set(data.yields.map((y) => y.source))].join("; ")}.
            {wheat ? ` Wheat: ${wheat.wheat_crop ?? "wheat"} at ${wheat.wheat_bu} bushels an acre, the soil survey's figure at a high level of management.` : ""}{" "}
            Read {data.retrieved_at.slice(0, 10)}.
          </p>
        </>
      )}
    </details>
  );
} // prettier-ignore
