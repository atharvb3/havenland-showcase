import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../api/client";
import type { Brief } from "../api/types";

type State =
  | { kind: "loading" }
  | { kind: "done"; brief: Brief }
  | { kind: "error"; message: string; detail: string | null };

/** What went wrong, in words for people; the server's own text stays available as detail. */
function describe(err: unknown): { message: string; detail: string | null } {
  if (err instanceof ApiError) {
    const detail = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
    if (err.status === 503) {
      return {
        message:
          "The site brief is written by an AI model that runs on this computer (Ollama), and it isn't running right now. Start Ollama, then try again.",
        detail,
      };
    }
    return { message: "Couldn't write the brief this time.", detail };
  }
  return { message: "Couldn't reach the Havenland API to write the brief.", detail: String(err) };
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Phase 5 site brief: written by a local model, every number checked against the site data. */
export function BriefPanel({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  // The opener passes a fresh onClose each render; the focus effect below must run only once.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    api
      .brief(siteId)
      .then((brief) => !cancelled && setState({ kind: "done", brief }))
      .catch((err: unknown) => !cancelled && setState({ kind: "error", ...describe(err) }));
    return () => {
      cancelled = true;
    };
  }, [siteId, attempt]);

  // A modal: focus moves in, Tab stays inside, Esc closes, and focus goes back to the opener.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !box.current.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="brief-title"
        tabIndex={-1}
        className="max-h-full w-full max-w-2xl overflow-y-auto rounded-lg bg-sheet shadow-xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-rule px-6 py-3">
          <h2
            id="brief-title"
            className="font-mono text-[11px] tracking-widest text-muted uppercase"
          >
            Site brief
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-muted hover:text-ink pointer-coarse:min-h-11"
          >
            Close
          </button>
        </div>
        <div className="px-6 py-5" aria-live="polite">
          {state.kind === "loading" && (
            <p className="text-sm text-muted">
              Writing the brief with the local model. A large model can take a minute or two.
            </p>
          )}
          {state.kind === "error" && (
            <div className="space-y-3 text-sm">
              <p>{state.message}</p>
              {state.detail && (
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer">Technical details</summary>
                  <p className="mt-1 font-mono break-words">{state.detail}</p>
                </details>
              )}
              <button
                type="button"
                onClick={() => {
                  setState({ kind: "loading" });
                  setAttempt((a) => a + 1);
                }}
                className="rounded border border-rule bg-card px-3 py-1 pointer-coarse:min-h-11"
              >
                Try again
              </button>
            </div>
          )}
          {state.kind === "done" && <BriefBody brief={state.brief} />}
        </div>
      </div>
    </div>
  );
}

function BriefBody({ brief }: { brief: Brief }) {
  const removed = brief.removed_numbers.length;
  return (
    <div className="space-y-5">
      <Markdown text={brief.markdown} />
      <div
        className={`rounded px-3 py-2 text-xs ${removed ? "bg-brass-soft text-brass" : "bg-contour-soft text-contour"}`}
      >
        {removed
          ? `${removed} number${removed === 1 ? "" : "s"} the model wrote couldn't be traced to the site data and ${removed === 1 ? "was" : "were"} removed (${brief.removed_numbers.join(", ")}). Everything else is checked.`
          : `All ${brief.numbers_checked} numbers in this brief match the site data.`}
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">
          Facts given to the model · written by {brief.model} on this computer
          {brief.attempts > 1 ? ` · rewritten once to drop stray numbers` : ""}
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          {brief.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** Just enough Markdown for the brief: ## headings, - bullets, paragraphs, **bold**. */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) {
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-1 pl-5">
          {bullets.map((b, i) => (
            <li key={i}>{inline(b)}</li>
          ))}
        </ul>,
      );
      bullets = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (/^[-*] /.test(line)) {
      bullets.push(line.slice(2));
      continue;
    }
    flush();
    if (!line) continue;
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(
        <h3 key={blocks.length} className="pt-1 font-serif text-lg">
          {heading[1]}
        </h3>,
      );
    } else {
      blocks.push(<p key={blocks.length}>{inline(line)}</p>);
    }
  }
  flush();
  return <div className="space-y-3 text-[15px] leading-relaxed">{blocks}</div>;
}

function inline(s: string): ReactNode[] {
  return s
    .split(/(\*\*[^*]+\*\*)/)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
}
