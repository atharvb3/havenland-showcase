import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { BuildBoard, BuildStage, ChangeIn, ChangeOrder } from "../api/types";
import { localDate, price, progress, signedDays, signedUsd } from "./format";

const INPUT = "w-full rounded border border-rule bg-paper px-2 py-1.5";
const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-2.5 py-1 hover:bg-sheet disabled:opacity-60";
const STAGE: Record<BuildStage["status"], string> = {
  not_started: "Not started",
  under_way: "Under way",
  done: "Done",
};
const DOT: Record<BuildStage["status"], string> = {
  not_started: "border-rule bg-paper",
  under_way: "border-contour bg-card",
  done: "border-contour bg-contour",
};

function errText(e: unknown): string {
  const d = (e as { detail?: unknown }).detail;
  return typeof d === "string" ? d : "Couldn't save that just now.";
}

/**
 * The build board on an awarded project's page: loads it, and shows nothing when the viewer
 * can't see it (a private board, or no bid accepted yet).
 */
export function BuildBoardPanel({ projectId }: { projectId: string }) {
  const [b, setB] = useState<BuildBoard | null>(null);
  useEffect(() => {
    api
      .board(projectId)
      .then(setB)
      .catch(() => setB(null));
  }, [projectId]);
  if (!b) return null;
  return <BoardView b={b} onChange={setB} />;
}

/** A board: its stages and updates, with the crew's controls unless it's someone's record. */
export function BoardView({
  b,
  onChange,
  record = false,
}: {
  b: BuildBoard;
  onChange?: (b: BuildBoard) => void;
  record?: boolean;
}) {
  const crew = b.role !== "viewer" && !!onChange;
  const [err, setErr] = useState<string | null>(null);
  const run = (p: Promise<BuildBoard>) => {
    setErr(null);
    void p.then((x) => onChange?.(x)).catch((e: unknown) => setErr(errText(e)));
  };
  const { done, total } = progress(b.stages);
  const stageName = (id: string | null) => b.stages.find((s) => s.id === id)?.title;
  return (
    <section className="space-y-3 rounded-xl border border-rule bg-card p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-mono text-[11px] tracking-widest text-muted uppercase">
          {record ? "Build record" : "Build board"}
        </h2>
        {record && <span className="font-serif text-lg">{b.title}</span>}
        <span className="text-sm text-muted">
          Built by {b.builder?.name ?? "a builder whose account was deleted"} for {b.owner.name} ·{" "}
          {done} of {total} stages done
          {b.finished_on ? ` · finished ${b.finished_on}` : ""}
        </span>
      </div>
      {!record && crew && (
        <p className="text-xs text-muted">
          {b.public
            ? "The board is public: anyone sees its stages, and the updates the owner put on the record. "
            : "Only you two see this board. "}
          Either of you can mark stages and post updates with photos; photos lose their location and
          camera details.
        </p>
      )}
      {b.role === "owner" && !record && (
        <div className="flex flex-wrap gap-2 text-sm">
          <button
            type="button"
            className={BTN2}
            onClick={() => run(api.settleBoard(b.project_id, { finished: !b.finished_on }))}
          >
            {b.finished_on ? "Not finished yet" : "Mark the build finished"}
          </button>
          <button
            type="button"
            className={BTN2}
            title="A listing of this site then shows the board as its build record"
            onClick={() => run(api.settleBoard(b.project_id, { public: !b.public }))}
          >
            {b.public ? "Make it private" : "Make it public (for the site's listing)"}
          </button>
        </div>
      )}
      {err && <p className="text-sm text-[#b5442f]">{err}</p>}
      <ol className="space-y-1 text-sm">
        {b.stages.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden
              className={`inline-block h-3 w-3 shrink-0 rounded-full border-2 ${DOT[s.status]}`}
            />
            <span className={s.status === "done" ? "" : "text-muted"}>{s.title}</span>
            <span className="text-xs text-muted">
              {STAGE[s.status]}
              {s.done_on ? ` · ${s.done_on}` : ""}
            </span>
            {crew && (
              <span className="ml-auto flex gap-1">
                <select
                  aria-label={`Status of ${s.title}`}
                  value={s.status}
                  onChange={(e) =>
                    run(
                      api.setStage(b.project_id, s.id, {
                        status: e.target.value as BuildStage["status"],
                      }),
                    )
                  }
                  className="rounded border border-rule bg-paper px-1 py-0.5 text-xs"
                >
                  {Object.entries(STAGE).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {b.role === "owner" && (
                  <button
                    type="button"
                    aria-label={`Remove the stage ${s.title}`}
                    onClick={() =>
                      window.confirm(`Remove the stage "${s.title}"?`) &&
                      run(api.dropStage(b.project_id, s.id))
                    }
                    className="px-1 text-xs text-muted hover:text-ink"
                  >
                    ✕
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {crew && <AddStage onAdd={(t) => run(api.addStage(b.project_id, t))} />}
      {crew && b.contract && <Changes b={b} run={run} />}
      {crew && <PostUpdate b={b} onChange={(x) => onChange?.(x)} />}
      <div className="space-y-3">
        {b.updates.length === 0 && (
          <p className="text-sm text-muted">
            {b.role === "viewer" ? "No updates on the record." : "No updates yet."}
          </p>
        )}
        {b.updates.map((u) => (
          <article key={u.id} className="space-y-1.5 border-t border-rule pt-2 text-sm">
            <div className="flex flex-wrap items-baseline gap-2 text-xs text-muted">
              <span className="text-ink">{u.author.name}</span>
              <span>{localDate(u.created_at)}</span>
              {stageName(u.stage_id) && <span>· {stageName(u.stage_id)}</span>}
              {b.role === "owner" && !record ? (
                <label
                  className="ml-auto flex items-center gap-1"
                  title="Shown with the stages when the board is public (the listing's build record)"
                >
                  <input
                    type="checkbox"
                    checked={u.on_record}
                    onChange={(e) => run(api.recordUpdate(b.project_id, u.id, e.target.checked))}
                  />
                  On the public record
                </label>
              ) : (
                crew && u.on_record && <span className="ml-auto">On the public record</span>
              )}
              {crew && u.mine && (
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    window.confirm("Remove this update and its photos?") &&
                    run(api.dropUpdate(b.project_id, u.id))
                  }
                >
                  Remove
                </button>
              )}
            </div>
            {u.scam_flags.length > 0 && (
              <p className="rounded border border-[#b5442f] p-2 text-xs text-[#b5442f]">
                Careful: this {u.scam_flags.map((f) => f.reason).join("; ")}. Changed payment
                instructions are the commonest building fraud: confirm any change by phone, on a
                number you already have, before paying.
              </p>
            )}
            <p className="whitespace-pre-line">{u.body}</p>
            {u.photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {u.photos.map((ph) => (
                  <a
                    key={ph}
                    href={api.boardPhotoUrl(b.project_id, ph)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <img
                      src={api.boardPhotoUrl(b.project_id, ph, true)}
                      alt={`Photo from ${u.author.name}, ${localDate(u.created_at)}`}
                      className="h-24 w-32 rounded border border-rule object-cover"
                      loading="lazy"
                    />
                  </a>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

const CHANGE: Record<ChangeOrder["status"], string> = {
  proposed: "Waiting for an answer",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** The contract's sums and the change orders: the crew's only, never on the public record. */
function Changes({ b, run }: { b: BuildBoard; run: (p: Promise<BuildBoard>) => void }) {
  const c = b.contract!;
  const [open, setOpen] = useState(false);
  const days = signedDays(c.changes_days);
  return (
    <div className="space-y-2 rounded border border-rule p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-mono text-[11px] tracking-widest text-muted uppercase">
          Price and change orders
        </h3>
        <span>
          Bid {price(c.bid_usd)}
          {c.bid_weeks ? `, ${c.bid_weeks} weeks` : ""}
          {c.changes_usd || days ? ` · accepted changes ${signedUsd(c.changes_usd)}` : ""}
          {days ? `, ${days}` : ""}
          {" · "}
          <strong>now {price(c.total_usd)}</strong>
        </span>
        {c.proposed > 0 && <span className="text-xs text-muted">{c.proposed} waiting</span>}
        <button type="button" className={`${BTN2} ml-auto`} onClick={() => setOpen(!open)}>
          {open ? "Cancel" : "Propose a change"}
        </button>
      </div>
      <p className="text-xs text-muted">
        As you two enter them: Havenland holds no money and records no payments. Only you two see
        this, even when the board is public.
      </p>
      {open && (
        <ProposeChange
          onSend={(x) => {
            run(api.proposeChange(b.project_id, x));
            setOpen(false);
          }}
        />
      )}
      {(b.changes ?? []).map((x) => (
        <div key={x.id} className="space-y-1 border-t border-rule pt-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-medium">{x.title}</span>
            <span>{signedUsd(x.cost_usd)}</span>
            {signedDays(x.days) && <span>{signedDays(x.days)}</span>}
            <span className="text-xs text-muted">
              {x.author.name}, {localDate(x.created_at)} · {CHANGE[x.status]}
              {x.decided_at && x.status !== "withdrawn"
                ? ` by ${x.decided_by?.name ?? "unknown"}, ${localDate(x.decided_at)}`
                : ""}
            </span>
            {x.status === "proposed" && (
              <span className="ml-auto flex gap-1">
                {x.mine ? (
                  <button
                    type="button"
                    className={BTN2}
                    onClick={() => run(api.decideChange(b.project_id, x.id, "withdrawn"))}
                  >
                    Withdraw
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={BTN2}
                      onClick={() =>
                        window.confirm(
                          `Accept "${x.title}" (${signedUsd(x.cost_usd)})? An accepted change order can't be undone here.`,
                        ) && run(api.decideChange(b.project_id, x.id, "accepted"))
                      }
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className={BTN2}
                      onClick={() => run(api.decideChange(b.project_id, x.id, "declined"))}
                    >
                      Decline
                    </button>
                  </>
                )}
              </span>
            )}
          </div>
          {x.scam_flags.length > 0 && (
            <p className="rounded border border-[#b5442f] p-2 text-xs text-[#b5442f]">
              Careful: this {x.scam_flags.map((f) => f.reason).join("; ")}. Confirm any change to
              how you pay by phone, on a number you already have, before paying.
            </p>
          )}
          {x.detail && <p className="whitespace-pre-line text-muted">{x.detail}</p>}
        </div>
      ))}
    </div>
  );
}

function ProposeChange({ onSend }: { onSend: (c: ChangeIn) => void }) {
  const [f, setF] = useState({ title: "", detail: "", cost: "", days: "", less: false });
  const cost = Math.round(Number(f.cost) || 0);
  const days = Math.round(Number(f.days) || 0);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSend({
          title: f.title.trim(),
          detail: f.detail.trim(),
          cost_usd: f.less ? -cost : cost,
          days,
        });
      }}
    >
      <input
        className={INPUT}
        placeholder="The change (e.g. Metal roof instead of shingles)"
        value={f.title}
        minLength={3}
        maxLength={120}
        required
        onChange={(e) => setF({ ...f, title: e.target.value })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Adds to or takes off the price"
          value={f.less ? "less" : "more"}
          onChange={(e) => setF({ ...f, less: e.target.value === "less" })}
          className="rounded border border-rule bg-paper px-1.5 py-1"
        >
          <option value="more">Adds</option>
          <option value="less">Takes off</option>
        </select>
        <input
          className="w-32 rounded border border-rule bg-paper px-2 py-1"
          type="number"
          min={0}
          step={1}
          placeholder="$ amount"
          aria-label="Amount in dollars"
          value={f.cost}
          required
          onChange={(e) => setF({ ...f, cost: e.target.value })}
        />
        <input
          className="w-28 rounded border border-rule bg-paper px-2 py-1"
          type="number"
          step={1}
          placeholder="± days"
          aria-label="Days added to the schedule (negative: saved)"
          value={f.days}
          onChange={(e) => setF({ ...f, days: e.target.value })}
        />
      </div>
      <textarea
        className={INPUT}
        rows={2}
        maxLength={3000}
        placeholder="Details: what changes, materials, why"
        value={f.detail}
        onChange={(e) => setF({ ...f, detail: e.target.value })}
      />
      <button type="submit" className={BTN} disabled={f.title.trim().length < 3}>
        Send it for an answer
      </button>
    </form>
  );
}

function AddStage({ onAdd }: { onAdd: (title: string) => void }) {
  const [t, setT] = useState("");
  return (
    <form
      className="flex gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (t.trim()) onAdd(t.trim());
        setT("");
      }}
    >
      <input
        className={INPUT}
        placeholder="Add a stage (e.g. Solar and batteries)"
        value={t}
        maxLength={100}
        onChange={(e) => setT(e.target.value)}
      />
      <button type="submit" className={BTN2} disabled={!t.trim()}>
        Add
      </button>
    </form>
  );
}

/** An update: text, the stage it's about, and up to six photos. */
function PostUpdate({ b, onChange }: { b: BuildBoard; onChange: (b: BuildBoard) => void }) {
  const [body, setBody] = useState("");
  const [stage, setStage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      let next = await api.postUpdate(b.project_id, body.trim(), stage || null);
      const uid = next.updates.find((u) => u.mine)?.id;
      if (uid) for (const f of files) next = await api.addUpdatePhoto(b.project_id, uid, f);
      onChange(next);
      setBody("");
      setFiles([]);
      if (input.current) input.current.value = "";
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded border border-rule p-3 text-sm">
      <textarea
        className={INPUT}
        rows={3}
        maxLength={5000}
        placeholder="What happened on site (inspections passed, deliveries, what's next)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        required
      />
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Which stage the update is about"
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className="rounded border border-rule bg-paper px-1.5 py-1"
        >
          <option value="">No particular stage</option>
          {b.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          aria-label="Photos for the update (up to 6)"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 6))}
          className="text-xs"
        />
        <button type="submit" className={`${BTN} ml-auto`} disabled={busy || !body.trim()}>
          {busy ? "Posting…" : "Post the update"}
        </button>
      </div>
      {err && <p className="text-[#b5442f]">{err}</p>}
    </form>
  );
}

/** A listing's build record: the lister's public boards for the same site, if any. */
export function BuildRecord({ listingId }: { listingId: string }) {
  const [boards, setBoards] = useState<BuildBoard[]>([]);
  useEffect(() => {
    api
      .listingRecord(listingId)
      .then(setBoards)
      .catch(() => setBoards([]));
  }, [listingId]);
  return (
    <>
      {boards.map((b) => (
        <BoardView key={b.project_id} b={b} record />
      ))}
    </>
  );
}
