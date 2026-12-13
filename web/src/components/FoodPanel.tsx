import { useAccountStore } from "../store/account";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { GardenGuide, Growing, Sourced } from "../api/types";
import { foodCheck, STARTER_CROPS, type FoodUse, type SeasonFit } from "../building/food";
import { allRooms } from "../building/plan";
import { computeSystems } from "../building/systems";
import { useLayoutStore } from "../store/layout";
import { useSiteStore } from "../store/site";
import { plantedAreas } from "../terrain/irrigation";

const fmt = (n: number) => Math.round(n).toLocaleString();
const FT2 = 10.7639;
const FIT: Record<SeasonFit, [string, string]> = {
  fits: ["ripens in the season", "text-[#7cc2aa]"],
  tight: ["tight: pick a short variety", "text-[#d8b25a]"],
  short: ["season too short outdoors", "text-[#d77a5f]"],
  cool: ["cool season: spring and fall", "text-white/50"],
  perennial: ["perennial", "text-white/50"],
  unknown: ["season unknown", "text-white/50"],
};

let guideOnce: Promise<GardenGuide> | null = null;

/**
 * In the layout panel: whether the beds and greenhouses grow a household's vegetables. The area
 * each crop takes per person, its spacing and days to harvest come from MU Extension's planting
 * guide (G6201); the season from the site's NOAA frost-free days.
 */
export function FoodPanel() {
  const blocks = useLayoutStore((s) => s.blocks);
  const edits = useLayoutStore((s) => s.landEdits);
  const growingField = useSiteStore((s) => s.fields.growing);
  const [guide, setGuide] = useState<GardenGuide | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [use, setUse] = useState<FoodUse>("fresh");
  const [chosen, setChosen] = useState<string[]>(STARTER_CROPS);
  const [peopleSet, setPeopleSet] = useState<number | null>(null);

  useEffect(() => {
    if (!open || guide) return;
    guideOnce ??= api.gardenGuide();
    guideOnce.then(setGuide).catch((e: unknown) => {
      guideOnce = null;
      setError(String(e));
    });
  }, [open, guide]);

  const beds = useMemo(() => plantedAreas(blocks, edits).bedsM2, [blocks, edits]);
  const greenhouse = useMemo(
    () =>
      blocks
        .filter((b) => b.plan)
        .reduce((s, b) => s + allRooms(b.plan!).filter((r) => r.type === "greenhouse").reduce((t, r) => t + r.w * r.d, 0), 0),
    [blocks],
  );
  const bedroomsPeople = useMemo(() => computeSystems({ blocks, precipMmYear: null, solarKwhYear: null }).people, [blocks]);
  const household = useAccountStore((s) => s.settings.household);
  const people = peopleSet ?? household ?? bedroomsPeople;
  const g = growingField?.status === "done" ? (growingField.data as Sourced<Growing | null> | undefined) : undefined;
  const ffd = g?.value?.frost_free_days ?? null;
  const check = useMemo(
    () => (guide?.status === "ok" ? foodCheck(guide.crops, chosen, people, use, beds + greenhouse, ffd) : null),
    [guide, chosen, people, use, beds, greenhouse, ffd],
  );
  if (beds + greenhouse < 1) return null;

  return (
    <details className="space-y-1.5 rounded bg-white/5 p-2 text-xs" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-mono text-[11px] tracking-widest text-white/60 uppercase">Food from the garden</summary>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-white/70">
        <label className="flex items-center gap-1">
          People
          <input type="number" min={0} max={60} step={1} value={people} aria-label="People to grow for"
            onChange={(e) => setPeopleSet(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
            className="w-12 rounded bg-white/90 px-1 py-0.5 text-[#0f1512]" />
        </label>
        <select value={use} onChange={(e) => setUse(e.target.value as FoodUse)} aria-label="Growing for" className="rounded bg-white/90 px-1 py-0.5 text-[#0f1512]">
          <option value="fresh">eaten fresh, in season</option>
          <option value="year">fresh and put up for the year</option>
        </select>
      </div>
      {peopleSet == null && household == null && <p className="text-[11px] text-white/45">{bedroomsPeople > 0 ? "From the bedrooms, 2 a bedroom; set your household." : "No bedrooms on the layout yet: set how many people."}</p>}
      {error ? (
        <p className="text-white/60">Unknown: the planting guide couldn&apos;t be read ({error}).</p>
      ) : !guide ? (
        <p className="text-white/50">Reading the planting guide…</p>
      ) : guide.status !== "ok" || !check ? (
        <p className="text-white/60">Unknown: {guide.note ?? "the planting guide has no table"}.</p>
      ) : (
        <>
          <div className="flex justify-between">
            <span className="text-white/60">Growing area</span>
            <span className="tabular-nums">{fmt(beds + greenhouse)} m² ({fmt((beds + greenhouse) * FT2)} ft²){greenhouse >= 1 ? `, ${fmt(greenhouse)} m² under glass` : ""}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/60">These crops for {people} {people === 1 ? "person" : "people"}</span>
            <span className="tabular-nums">{check.verdict === "none" ? "unknown" : `${fmt(check.needM2[0])}–${fmt(check.needM2[1])} m²`}</span>
          </div>
          {check.verdict !== "none" && (
            <p className={check.verdict === "enough" ? "text-[#7cc2aa]" : check.verdict === "short" ? "text-[#d77a5f]" : "text-[#d8b25a]"}>
              {check.verdict === "enough"
                ? "Room enough, even at the guide's larger amounts."
                : check.verdict === "short"
                  ? `Short: even the guide's smaller amounts need ${fmt(check.needM2[0] - check.haveM2)} m² more.`
                  : "Enough at the guide's smaller amounts, not its larger ones."}
            </p>
          )}
          {check.shortSeason.length > 0 && (
            <p className="text-[#d77a5f]">
              {ffd} frost-free days won&apos;t ripen {check.shortSeason.join(", ").toLowerCase()} outdoors{greenhouse >= 1 ? "; grow them under glass" : ""}.
            </p>
          )}
          <ul className="max-h-56 space-y-0.5 overflow-y-auto pr-1">
            {guide.crops.map((c) => {
              const on = chosen.includes(c.crop);
              const row = check.crops.find((x) => x.crop === c.crop);
              return (
                <li key={c.crop} className="flex items-baseline gap-1.5">
                  <input type="checkbox" checked={on} aria-label={c.crop}
                    onChange={() => setChosen(on ? chosen.filter((x) => x !== c.crop) : [...chosen, c.crop])} />
                  <span className={on ? "" : "text-white/50"}>{c.crop}</span>
                  {row && (
                    <span className="ml-auto text-right text-[11px] text-white/55 tabular-nums">
                      {row.areaM2 ? `${row.areaM2[0].toFixed(1)}–${row.areaM2[1].toFixed(1)} m²` : "area unknown"}
                      {row.freshOnly ? " (fresh only)" : ""} · <span className={FIT[row.fit][1]}>{row.days ? `${row.days}, ` : ""}{FIT[row.fit][0]}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] leading-snug text-white/45">
            Amounts per person, row and plant spacing and days to harvest: {guide.source}
            {guide.retrieved_at ? `, read ${guide.retrieved_at.slice(0, 10)}` : ""}. Area = the row a person needs × the distance between rows (hand-cultivated, walkways included), so beds planted edge to edge need less. Season: {g?.value ? `${ffd ?? "unknown"} frost-free days at ${g.value.station} (${g.source})` : "unknown"}. Vegetables only: flour, eggs, meat and milk are under Staples.
          </p>
        </>
      )}
    </details>
  );
} // prettier-ignore
