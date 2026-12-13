import { useState } from "react";
import { api } from "../api/client";
import { applyActions, editContext, type Outcome } from "../ai/siteEdit";
import { aiProblem, type AiProblem } from "../building/aiErrors";
import { useLayoutStore } from "../store/layout";
import { useGroundStore } from "../store/ground";
import { useActiveSite } from "../store/site";
import { toLandFrame } from "../parcel/geometry";
import { useStructureStore } from "../store/structures";

type State =
  | { kind: "idle" }
  | { kind: "working"; step: string }
  | ({ kind: "error" } & AiProblem)
  | ({ kind: "done"; summary: string | null; model: string } & Outcome);

const EXAMPLES = [
  "Dig a pond in the low ground and plant a row of conifers north of the house",
  "Put a 2-bedroom cabin 20 m east of the house on a level pad",
  "Clear the trees within 30 m of the house and plant an orchard to the south",
];

/**
 * The AI site editor, on real land: describe a change, and the local model picks the app's own
 * actions (place, design, level, dig, raise, clear, plant, move, remove). The app carries them
 * out, measures them and checks them; the whole change is one undo step.
 */
export function SiteEditor() {
  const [prompt, setPrompt] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const base = useGroundStore((g) => g.base);
  const heightAt = useGroundStore((g) => g.heightAt);
  const source = useGroundStore((g) => g.source);
  const site = useActiveSite();
  const owner = useLayoutStore((s) => s.owner);
  if (!base || owner?.kind !== "site" || owner.frame !== "land") return null;

  const run = async () => {
    if (state.kind === "working" || prompt.trim().length < 3) return;
    const store = useLayoutStore.getState();
    const parcel = site?.boundary?.map((p) => toLandFrame(p, site.lat, site.lon)) ?? null;
    setState({ kind: "working", step: "The local model is reading the layout…" });
    const st = useStructureStore.getState().status;
    const mapped = st.kind === "done" ? st : null;
    try {
      const res = await api.siteEdit(
        prompt.trim(),
        editContext({
          blocks: store.blocks,
          landEdits: store.landEdits,
          parcel,
          heightAt,
          source,
          structures: mapped?.list,
        }),
      );
      setState({ kind: "working", step: `Carrying out ${res.actions.length} actions…` });
      // A driveway with no start given runs from the nearest mapped road.
      const roads =
        site && res.actions.some((a) => a.op === "grade_drive" && !a.from)
          ? await api
              .roads(site.lat, site.lon, 1500)
              .then((r) =>
                r.roads.map((rd) => rd.points.map((p) => toLandFrame(p, site.lat, site.lon))),
              )
              .catch(() => null)
          : null;
      const outcome = await applyActions(
        res.actions,
        { blocks: store.blocks, landEdits: store.landEdits },
        {
          base,
          parcel,
          lat: site?.lat,
          structures: mapped?.list,
          structureSource: mapped?.data.source,
          roads,
          design: async (d) => {
            setState({ kind: "working", step: `Designing: ${d}` });
            try {
              return (await api.generatePlan(d)).plan;
            } catch {
              return null;
            }
          },
        },
      );
      useLayoutStore
        .getState()
        .applyChange({ blocks: outcome.blocks, landEdits: outcome.landEdits });
      setState({
        kind: "done",
        summary: res.summary,
        model: res.model,
        ...outcome,
        notes: [...res.notes.filter((n) => !n.startsWith("Reply ")), ...outcome.notes],
      });
    } catch (err) {
      setState({ kind: "error", ...aiProblem(err) });
    }
  };

  return (
    <div className="space-y-1.5 rounded bg-white/5 p-2">
      <div className="font-mono text-[11px] tracking-widest text-white/60 uppercase">
        Edit with AI
      </div>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void run();
        }}
        rows={3}
        placeholder={EXAMPLES[0]}
        className="w-full resize-y rounded bg-white/90 px-1.5 py-1 text-xs text-[#0f1512]"
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={state.kind === "working" || prompt.trim().length < 3}
          onClick={() => void run()}
          className="rounded bg-[#7cc2aa] px-3 py-0.5 text-xs text-[#0f1512] disabled:opacity-40"
        >
          {state.kind === "working" ? "Working…" : "Make the change"}
        </button>
        {state.kind === "done" && (
          <button
            type="button"
            onClick={() => {
              useLayoutStore.getState().undo();
              setState({ kind: "idle" });
            }}
            className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20"
          >
            Undo the change
          </button>
        )}
      </div>
      {state.kind === "working" && <p className="text-[11px] text-white/60">{state.step}</p>}
      {state.kind === "error" && (
        <div className="text-[11px] text-red-200">
          {state.message}
          {state.errors && (
            <ul className="mt-0.5 list-disc pl-4">
              {state.errors.slice(0, 5).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {state.kind === "done" && (
        <div className="space-y-1 text-[11px] leading-snug">
          {state.summary && <p className="text-white/80">{state.summary}</p>}
          <ul className="space-y-0.5">
            {state.done.map((d) => (
              <li key={d} className="flex gap-1.5">
                <span className="text-[#7cd3a8]">✓</span>
                <span>{d}</span>
              </li>
            ))}
            {state.problems.map((d) => (
              <li key={d} className="flex gap-1.5 text-[#ffb3a6]">
                <span className="font-bold">✕</span>
                <span>{d}</span>
              </li>
            ))}
            {state.notes.map((d) => (
              <li key={d} className="flex gap-1.5 text-[#f0d28a]">
                <span className="font-bold">!</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <p className="text-white/45">
            Chosen by {state.model} on this computer; drawn, measured and checked by the app. Edit
            anything by hand, or undo the whole change.
          </p>
        </div>
      )}
      {state.kind === "idle" && (
        <p className="text-[11px] leading-snug text-white/50">
          For example: “{EXAMPLES[1]}”, or “{EXAMPLES[2]}”. Ctrl+Enter runs it.
        </p>
      )}
    </div>
  );
}
