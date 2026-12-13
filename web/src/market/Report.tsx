import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Report, ReportKind, ReportReason } from "../api/types";
import { useAccountStore } from "../store/account";
import { MarketShell } from "./MarketShell";
import { localDate, localTime } from "./format";

const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-3 py-1.5 hover:bg-sheet disabled:opacity-60";
const REASONS: Record<ReportReason, string> = {
  scam: "Scam or fraud (fake listing, wire or deposit request, impersonation)",
  harassment: "Harassment or threats",
  spam: "Spam or unwanted advertising",
  discrimination: "Discrimination (who may buy, rent or be served)",
  inappropriate: "Inappropriate content",
  other: "Something else",
};

/**
 * A "Report" link that opens a small form: a reason, a note, and (for messages) blocking the
 * person in the same step. Havenland keeps a copy of what's reported as it is now.
 */
export function ReportButton({
  kind,
  targetId,
  conversationId,
  label = "Report",
  small,
}: {
  kind: ReportKind;
  targetId: string;
  conversationId?: string | null;
  label?: string;
  small?: boolean;
}) {
  const user = useAccountStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("scam");
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(kind === "message" || kind === "conversation");
  const [state, setState] = useState<"idle" | "sending" | "done" | string>("idle");
  if (!user) return null;
  if (state === "done") {
    return (
      <span className="text-xs text-muted">
        Reported. Thank you: Havenland keeps a copy and will look at it.
      </span>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={small ? "text-xs text-muted underline hover:text-ink" : BTN2}
      >
        {label}
      </button>
    );
  }
  const send = async () => {
    setState("sending");
    try {
      await api.report({
        kind,
        target_id: targetId,
        conversation_id: conversationId ?? null,
        reason,
        note: note.trim() || null,
        block: (kind === "message" || kind === "conversation") && block,
      });
      setState("done");
    } catch (e) {
      const d = (e as { detail?: unknown }).detail;
      setState(typeof d === "string" ? d : String(e));
    }
  };
  return (
    <div className="w-full space-y-2 rounded border border-rule bg-paper p-3 text-sm text-ink">
      <p className="font-medium">What&apos;s wrong?</p>
      <div className="space-y-1">
        {(Object.keys(REASONS) as ReportReason[]).map((r) => (
          <label key={r} className="flex items-start gap-2">
            <input
              type="radio"
              name={`reason-${targetId}`}
              checked={reason === r}
              onChange={() => setReason(r)}
              className="mt-1"
            />
            {REASONS[r]}
          </label>
        ))}
      </div>
      <textarea
        rows={2}
        maxLength={2000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Anything that helps (optional)"
        className="w-full rounded border border-rule bg-paper px-2 py-1.5"
      />
      {(kind === "message" || kind === "conversation") && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />
          Also block this person
        </label>
      )}
      {state !== "idle" && state !== "sending" && <p className="text-[#b5442f]">{state}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void send()}
          disabled={state === "sending"}
          className={BTN}
        >
          {state === "sending" ? "Sending…" : "Send report"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={BTN2}>
          Cancel
        </button>
      </div>
      <p className="text-xs text-muted">
        If someone asks you to wire money or a deposit outside a title company, stop and report it.
      </p>
    </div>
  );
}

function Copy({ r }: { r: Report }) {
  const c = r.copy as {
    messages?: { body: string; sent_at: string }[];
    title?: string;
    description?: string;
    name?: string;
    about?: string;
  };
  if (c.messages) {
    return (
      <ul className="space-y-1">
        {c.messages.map((m, i) => (
          <li key={i} className="rounded bg-sheet px-2 py-1 whitespace-pre-line">
            {m.body} <span className="text-xs text-muted">({localTime(m.sent_at)})</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="rounded bg-sheet px-2 py-1 whitespace-pre-line">
      {[c.title ?? c.name, c.description ?? c.about].filter(Boolean).join("\n\n")}
    </div>
  );
}

/** /admin/reports: open reports with what was reported, to resolve (admins only). */
export function AdminReportsPage() {
  const { user, loaded } = useAccountStore();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [got, setGot] = useState<{ status: string; data: Report[] | string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!user?.admin) return;
    let live = true;
    api
      .adminReports(status)
      .then((data) => live && setGot({ status, data }))
      .catch(
        (e) => live && setGot({ status, data: String((e as { detail?: unknown }).detail ?? e) }),
      );
    return () => {
      live = false;
    };
  }, [user, status]);
  const list = got?.status === status ? got.data : null;
  const resolve = async (id: string) => {
    await api.resolveReport(id, notes[id] ?? "");
    setGot((g) =>
      g && Array.isArray(g.data) ? { ...g, data: g.data.filter((x) => x.id !== id) } : g,
    );
  };
  return (
    <MarketShell title="Reports">
      {loaded && !user?.admin ? (
        <p className="text-muted">
          Only Havenland&apos;s admins see reports. An admin is named by email in the server&apos;s
          .env (HAVENLAND_ADMINS).
        </p>
      ) : (
        <>
          <div className="flex gap-2 text-sm">
            {(["open", "resolved"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-full border px-3 py-1 ${status === s ? "border-contour bg-contour text-on-contour" : "border-rule"}`}
              >
                {s === "open" ? "Open" : "Resolved"}
              </button>
            ))}
          </div>
          {list === null && <p className="text-muted">Loading…</p>}
          {typeof list === "string" && <p className="text-muted">{list}</p>}
          {Array.isArray(list) && !list.length && (
            <p className="text-muted">No {status} reports.</p>
          )}
          {Array.isArray(list) &&
            list.map((r) => (
              <section
                key={r.id}
                className="space-y-2 rounded-xl border border-rule bg-card p-4 text-sm"
              >
                <p>
                  <b>{REASONS[r.reason]}</b> · a {r.kind} about{" "}
                  {r.about ? (
                    <a href={`/directory/${r.about}`} className="underline">
                      {r.about_name ?? r.about}
                    </a>
                  ) : (
                    "a deleted account"
                  )}{" "}
                  · {localTime(r.created_at)}
                  {r.reporter ? "" : " · reporter's account deleted"}
                </p>
                {r.note && <p className="text-muted">Reporter: “{r.note}”</p>}
                <Copy r={r} />
                {r.kind === "listing" && (
                  <a href={`/listings/${r.target_id}`} className="underline">
                    The listing now
                  </a>
                )}
                {r.status === "open" ? (
                  <div className="flex gap-2">
                    <input
                      value={notes[r.id] ?? ""}
                      onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                      placeholder="What was done (warned, listing removed…)"
                      className="flex-1 rounded border border-rule bg-paper px-2 py-1"
                    />
                    <button type="button" onClick={() => void resolve(r.id)} className={BTN}>
                      Resolve
                    </button>
                  </div>
                ) : (
                  <p className="text-muted">
                    Resolved {r.resolved_at ? localDate(r.resolved_at) : ""}
                    {r.resolution ? `: ${r.resolution}` : ""}
                  </p>
                )}
              </section>
            ))}
        </>
      )}
    </MarketShell>
  );
}
