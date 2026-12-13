import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Conversation, Thread } from "../api/types";
import { useAccountStore } from "../store/account";
import { useUnreadStore } from "../store/messages";
import { MarketShell, Pill } from "./MarketShell";
import { TYPE_LABEL } from "./format";
import { ReportButton } from "./Report";

const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-3 py-1.5 hover:bg-sheet disabled:opacity-60";

/** "14:05" today, "Oct 30" before. */
function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function errText(e: unknown): string {
  const d = (e as { detail?: unknown }).detail;
  return typeof d === "string" ? d : Array.isArray(d) ? "Write something first" : String(e);
}

/**
 * Write to someone from their profile or listing. The first message arrives as a request; it's
 * the whole first step (no separate "request to contact").
 */
export function MessageButton({
  to,
  name,
  listingId,
  example,
  open,
}: {
  to: string;
  name: string;
  listingId?: string | null;
  example?: boolean;
  /** Whether they take messages. */
  open?: boolean;
}) {
  const user = useAccountStore((s) => s.user);
  const [writing, setWriting] = useState(false);
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user?.id === to) return null;
  if (example) {
    return (
      <button
        type="button"
        disabled
        className={BTN2}
        title="An example profile can't receive messages"
      >
        Message (example)
      </button>
    );
  }
  if (open === false) return <span className="text-sm text-muted">Not taking messages.</span>;
  if (!user) {
    return (
      <a href="/settings" className={BTN2}>
        Sign in to message {name}
      </a>
    );
  }
  if (!writing) {
    return (
      <button type="button" onClick={() => setWriting(true)} className={BTN}>
        Message {name}
      </button>
    );
  }
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const t = await api.writeTo(to, body, listingId);
      window.location.href = `/messages/${t.id}`;
    } catch (e2) {
      setErr(errText(e2));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="w-full space-y-2 rounded border border-rule p-3 text-sm">
      <textarea
        autoFocus
        rows={4}
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={`Write to ${name}: who you are and what you'd like to know`}
        className="w-full rounded border border-rule bg-paper px-2 py-1.5"
      />
      <p className="text-xs text-muted">
        It arrives as a request: you can write again once {name} replies. Your email isn&apos;t
        shared.
      </p>
      {err && <p className="text-[#b5442f]">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !body.trim()} className={BTN}>
          {busy ? "Sending…" : "Send"}
        </button>
        <button type="button" onClick={() => setWriting(false)} className={BTN2}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Row({ c, on }: { c: Conversation; on: boolean }) {
  return (
    <a
      href={`/messages/${c.id}`}
      className={`block space-y-0.5 border-b border-rule px-3 py-2.5 text-sm ${on ? "bg-sheet" : "hover:bg-sheet/60"}`}
    >
      <div className="flex items-baseline gap-2">
        <span className={c.unread ? "font-semibold" : "font-medium"}>{c.other.name}</span>
        <span className="text-xs text-muted">{TYPE_LABEL[c.other.type]}</span>
        <span className="ml-auto text-xs text-muted">{when(c.last_at)}</span>
      </div>
      {c.listing_title && <p className="truncate text-xs text-muted">Re: {c.listing_title}</p>}
      <p className={`truncate ${c.unread ? "" : "text-muted"}`}>
        {c.state === "request_out" ? "You: " : ""}
        {c.last}
      </p>
      {c.unread > 0 && (
        <span className="inline-block rounded-full bg-contour px-1.5 text-[10px] text-on-contour">
          {c.unread} new
        </span>
      )}
    </a>
  );
}

/** /messages and /messages/<id>: the inbox (requests first) and one conversation. */
export function MessagesPage({ id }: { id?: string }) {
  const { user, loaded } = useAccountStore();
  const refreshUnread = useUnreadStore((s) => s.refresh);
  const [inbox, setInbox] = useState<Conversation[] | null>(null);
  const [thread, setThread] = useState<Thread | "error" | null>(null);
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setInbox(await api.inbox());
      if (id) setThread(await api.thread(id));
      void refreshUnread();
    } catch {
      if (id) setThread("error");
    }
  }, [id, refreshUnread]);
  useEffect(() => {
    if (!user) return;
    const first = setTimeout(() => void load(), 0);
    const every = setInterval(() => void load(), 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [user, load]);
  const count = thread && thread !== "error" ? thread.messages.length : 0;
  // Braces: newer browsers return a promise from scrollIntoView, which isn't a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  if (loaded && !user) {
    return (
      <MarketShell title="Messages">
        <p>
          <a href="/settings" className="underline">
            Sign in
          </a>{" "}
          to read and send messages.
        </p>
      </MarketShell>
    );
  }
  const requests = (inbox ?? []).filter((c) => c.state === "request_in");
  const rest = (inbox ?? []).filter((c) => c.state !== "request_in");
  const t = thread && thread !== "error" ? thread : null;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!t) return;
    setBusy(true);
    setErr(null);
    try {
      setThread(await api.reply(t.id, body));
      setBody("");
      setInbox(await api.inbox());
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };
  const act = async (what: "decline" | "block" | "delete") => {
    if (!t) return;
    const ask = {
      block: `Block ${t.other.name}? They won't be able to message you, and this conversation leaves your inbox.`,
      decline: `Decline ${t.other.name}'s request? It's removed for both of you.`,
      delete: `Delete this conversation from your inbox? ${t.other.name} keeps their copy unless they delete it too.`,
    }[what];
    if (!window.confirm(ask)) return;
    await (what === "block"
      ? api.block(t.id)
      : what === "decline"
        ? api.decline(t.id)
        : api.deleteConversation(t.id));
    window.location.href = "/messages";
  };
  const deleteMessage = async (mid: string) => {
    if (!t || !window.confirm("Delete this message for both of you?")) return;
    await api.deleteMessage(t.id, mid);
    try {
      setThread(await api.thread(t.id));
    } catch {
      window.location.assign("/messages"); // a request whose only message was deleted is gone
    }
  };

  return (
    <MarketShell title="Messages">
      <div className="grid min-h-[60vh] overflow-hidden rounded-xl border border-rule bg-card md:grid-cols-[18rem_1fr]">
        <aside className={`border-rule md:border-r ${id ? "hidden md:block" : ""}`}>
          {inbox === null && <p className="p-3 text-sm text-muted">Loading…</p>}
          {inbox && !inbox.length && (
            <p className="p-3 text-sm text-muted">
              No messages yet. Write to someone from the{" "}
              <a href="/directory" className="underline">
                directory
              </a>{" "}
              or a{" "}
              <a href="/listings" className="underline">
                listing
              </a>
              .
            </p>
          )}
          {requests.length > 0 && (
            <>
              <h2 className="bg-sheet/60 px-3 py-1.5 font-mono text-[10px] tracking-widest text-muted uppercase">
                Requests ({requests.length})
              </h2>
              {requests.map((c) => (
                <Row key={c.id} c={c} on={c.id === id} />
              ))}
            </>
          )}
          {rest.length > 0 && (
            <>
              <h2 className="bg-sheet/60 px-3 py-1.5 font-mono text-[10px] tracking-widest text-muted uppercase">
                Conversations
              </h2>
              {rest.map((c) => (
                <Row key={c.id} c={c} on={c.id === id} />
              ))}
            </>
          )}
        </aside>
        <section className={`flex flex-col ${id ? "" : "hidden md:flex"}`}>
          {!id && <p className="m-auto text-sm text-muted">Pick a conversation.</p>}
          {thread === "error" && <p className="m-auto text-sm text-muted">No such conversation.</p>}
          {t && (
            <>
              <header className="flex flex-wrap items-center gap-2 border-b border-rule px-4 py-2.5">
                <a href="/messages" className="text-sm underline md:hidden">
                  ←
                </a>
                <a href={`/directory/${t.other.id}`} className="font-medium underline">
                  {t.other.name}
                </a>
                <Pill>{TYPE_LABEL[t.other.type]}</Pill>
                {t.listing_id && t.listing_title && (
                  <a href={`/listings/${t.listing_id}`} className="text-sm text-muted underline">
                    Re: {t.listing_title}
                  </a>
                )}
                <span className="ml-auto flex gap-2">
                  {t.state === "request_in" && (
                    <button type="button" onClick={() => void act("decline")} className={BTN2}>
                      Decline
                    </button>
                  )}
                  <button type="button" onClick={() => void act("delete")} className={BTN2}>
                    Delete
                  </button>
                  <button type="button" onClick={() => void act("block")} className={BTN2}>
                    Block
                  </button>
                </span>
                <div className="basis-full">
                  <ReportButton
                    kind="conversation"
                    targetId={t.id}
                    label={`Report ${t.other.name}`}
                    small
                  />
                </div>
              </header>
              {t.scam_advice && (
                <p className="border-b border-[#B4532A]/40 bg-[#B4532A]/10 px-4 py-2 text-sm text-[#7a3317] dark:text-[#f0b49a]">
                  {t.scam_advice}
                </p>
              )}
              {t.state === "request_in" && (
                <p className="bg-sheet/60 px-4 py-2 text-sm">
                  {t.other.name} wrote to you. Reply to start the conversation, or decline. They
                  can&apos;t write again until you do.
                </p>
              )}
              <div className="flex-1 space-y-2 overflow-y-auto p-4" style={{ maxHeight: "55vh" }}>
                {t.messages.map((m) => {
                  const mine = m.sender === user?.id;
                  return (
                    <div key={m.id} className={`flex ${mine ? "justify-end" : ""}`}>
                      <div
                        className={`max-w-[75%] rounded-lg px-3 py-2 text-sm whitespace-pre-line ${mine ? "bg-contour text-on-contour" : "bg-sheet"}`}
                      >
                        {m.body}
                        <div
                          className={`mt-1 flex gap-2 text-[10px] ${mine ? "opacity-75" : "text-muted"}`}
                        >
                          {when(m.sent_at)}
                          {mine ? (
                            <button
                              type="button"
                              onClick={() => void deleteMessage(m.id)}
                              className="underline"
                            >
                              delete
                            </button>
                          ) : null}
                        </div>
                        {!mine && m.flags.length > 0 && (
                          <div className="mt-1.5 rounded border border-[#B4532A]/50 bg-[#B4532A]/10 px-2 py-1 text-xs text-[#7a3317] dark:text-[#f0b49a]">
                            Possible scam: {m.flags.map((x) => x.reason).join("; ")}.
                          </div>
                        )}
                        {!mine && (
                          <ReportButton
                            kind="message"
                            targetId={m.id}
                            conversationId={t.id}
                            label="report"
                            small
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>
              <form onSubmit={send} className="space-y-2 border-t border-rule p-3">
                {t.can_send ? (
                  <>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(e);
                      }}
                      placeholder={
                        t.state === "request_in" ? "Reply to accept…" : "Write a message…"
                      }
                      aria-label="Message"
                      className="w-full rounded border border-rule bg-paper px-2 py-1.5 text-sm"
                    />
                    {err && <p className="text-sm text-[#b5442f]">{err}</p>}
                    <button type="submit" disabled={busy || !body.trim()} className={BTN}>
                      {busy ? "Sending…" : t.state === "request_in" ? "Reply" : "Send"}
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-muted">{t.why_not}</p>
                )}
              </form>
            </>
          )}
        </section>
      </div>
      <p className="text-xs text-muted">
        Messages are kept on this Havenland server and aren&apos;t end-to-end encrypted. Don&apos;t
        send passwords or bank details; Havenland never asks for them.
      </p>
    </MarketShell>
  );
}
