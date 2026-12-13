import { useEffect, useState } from "react";
import type { ZoningAnswer, ZoningRule } from "../api/types";
import { api } from "../api/client";
import { useZoningStore } from "../store/zoning";

const STATUS: Record<string, { label: string; tone: string }> = {
  zoned: { label: "Zoned", tone: "text-ink" },
  unzoned: { label: "Unzoned", tone: "text-[#1C8A64]" },
  no_county_zoning: { label: "No county zoning found", tone: "text-[#1C8A64]" },
  unknown: { label: "Unknown", tone: "text-muted" },
};

function Rule({ r }: { r: ZoningRule }) {
  return (
    <li className="grid grid-cols-[7.5rem_1fr] gap-2">
      <span className="text-muted">{r.label}</span>
      <span>
        {r.text}
        <a
          href={r.cite.url}
          target="_blank"
          rel="noreferrer"
          className="ml-1 text-xs text-muted underline decoration-dotted"
          title={`${r.cite.doc}, ${r.cite.edition}`}
        >
          {r.cite.section}, p. {r.cite.page}
        </a>
      </span>
    </li>
  );
}

/**
 * Zoning on the site card: the district from the county's or city's own layer, and its rules as
 * the ordinance states them, each linked to its section and page. Unknown when Havenland
 * doesn't read that place yet, with what to do instead.
 */
export function ZoningSection({ lat, lon }: { lat: number; lon: number }) {
  const { result, load } = useZoningStore();
  const [all, setAll] = useState(false);
  useEffect(() => {
    void load(lat, lon);
  }, [lat, lon, load]);
  const z = result?.status === "done" ? result.zoning : null;
  const status = z ? STATUS[z.status] : null;
  const rules = z?.rules ?? [];
  const shown = all ? rules : rules.slice(0, 6);
  return (
    <section className="space-y-2.5 px-5 py-4">
      <h3 className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-muted uppercase">
        Zoning
        {result?.status === "loading" && (
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1C8A64]" />
        )}
      </h3>
      {result?.status === "error" && (
        <p className="text-sm text-muted">Unknown: couldn&apos;t reach the Havenland API.</p>
      )}
      {z && status && (
        <div className="space-y-2 text-sm">
          <p>
            <b className={status.tone}>{status.label}</b>
            {z.district && (
              <>
                : <b>{z.district}</b>
                {z.district_name && <span className="text-muted"> ({z.district_name})</span>}
              </>
            )}
            {z.jurisdiction && <span className="text-muted"> · {z.jurisdiction}</span>}
          </p>
          {shown.length > 0 && (
            <ul className="space-y-1">
              {shown.map((r) => (
                <Rule key={r.id} r={r} />
              ))}
            </ul>
          )}
          {rules.length > 6 && (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="text-xs text-muted underline"
            >
              {all ? "Fewer rules" : `All ${rules.length} rules`}
            </button>
          )}
          {z.other_rules.length > 0 && (
            <div>
              <div className="text-xs text-muted">Other land-use rules here</div>
              <ul className="space-y-1">
                {z.other_rules.map((r) => (
                  <Rule key={r.id} r={r} />
                ))}
              </ul>
            </div>
          )}
          {z.notes.map((n, i) => (
            <p key={i} className="text-xs text-muted">
              {n}
            </p>
          ))}
          <p className="text-xs text-muted">
            {z.source && `District from the ${z.source}. `}
            {z.licence} Rules entered from the ordinance by Havenland; the county or city decides.
          </p>
          {z.status === "zoned" && <AskZoning lat={lat} lon={lon} />}
        </div>
      )}
    </section>
  );
}

const EXAMPLES = [
  "Can I build a guest house?",
  "Can I keep horses?",
  "Can I live in an RV while I build?",
];

/**
 * Ask the ordinance a question in plain English. The answer comes only from the ordinance's own
 * words (local AI), with each quote checked against its page and linked to it; nothing is shown
 * as an answer that couldn't be checked.
 */
function AskZoning({ lat, lon }: { lat: number; lon: number }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<ZoningAnswer | "error" | null>(null);
  const ask = async (question: string) => {
    if (question.trim().length < 3) return;
    setBusy(true);
    setA(null);
    try {
      setA(await api.askZoning(lat, lon, question.trim()));
    } catch {
      setA("error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded border border-rule p-2.5 text-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
        className="flex gap-2"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask the ordinance: can I keep horses?"
          aria-label="Ask about the zoning"
          maxLength={500}
          className="min-w-0 flex-1 rounded border border-rule bg-paper px-2 py-1"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded border border-rule px-2 py-1 hover:bg-sheet"
        >
          {busy ? "Reading…" : "Ask"}
        </button>
      </form>
      {!a && !busy && (
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                setQ(e);
                void ask(e);
              }}
              className="rounded-full border border-rule px-2 py-0.5 text-xs text-muted hover:bg-sheet"
            >
              {e}
            </button>
          ))}
        </div>
      )}
      {busy && (
        <p className="text-xs text-muted">Reading the ordinance (about 10 s on the local AI)…</p>
      )}
      {a === "error" && (
        <p className="text-xs text-muted">Couldn&apos;t reach the Havenland API.</p>
      )}
      {a && a !== "error" && (
        <div className="space-y-1.5">
          {a.answer ? <p>{a.answer}</p> : <p className="text-muted">{a.note}</p>}
          {a.quotes.length > 0 && (
            <ul className="space-y-1 border-l-2 border-rule pl-2 text-xs">
              {a.quotes.map((x, i) => (
                <li key={i}>
                  “{x.text}”{" "}
                  {x.url ? (
                    <a
                      href={x.url}
                      target="_blank"
                      rel="noreferrer"
                      className="whitespace-nowrap underline"
                    >
                      p. {x.page}
                    </a>
                  ) : (
                    `p. ${x.page}`
                  )}
                </li>
              ))}
            </ul>
          )}
          {!a.answer && a.pages.length > 0 && a.url && (
            <p className="text-xs">
              Pages to read:{" "}
              {a.pages.slice(0, 6).map((p, i) => (
                <span key={p}>
                  {i > 0 && ", "}
                  <a
                    href={`${a.url}#page=${p}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {p}
                  </a>
                </span>
              ))}
            </p>
          )}
          {a.answer && <p className="text-xs text-muted">{a.note}</p>}
          {a.doc && (
            <p className="text-xs text-muted">
              From the {a.doc}, {a.edition}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
