import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Bid, BidIn, BidKind, ProfileType, Project, ProjectIn } from "../api/types";
import { useAccountStore } from "../store/account";
import { BuildBoardPanel } from "./BuildBoard";
import { MessageButton } from "./MessagesPage";
import { MarketShell, Pill } from "./MarketShell";
import { DISCIPLINE_LABEL, localDate } from "./format";

const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );
const INPUT = "w-full rounded border border-rule bg-paper px-2 py-1.5";
const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-3 py-1.5 hover:bg-sheet disabled:opacity-60";
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const STATUS = { open: "Taking bids", awarded: "Awarded", closed: "Closed" } as const;
const KINDS: BidKind[] = ["build", "design", "supply"];
/** Who bids which kind, by profile type (api/app/projects.py ROLE_KIND). */
const ROLE_KIND: Partial<Record<ProfileType, BidKind>> = {
  builder: "build",
  designer: "design",
  supplier: "supply",
};
const WORDS: Record<
  BidKind,
  {
    who: string;
    one: string;
    many: string;
    price: string;
    weeks: string;
    includes: string;
    accept: string;
    send: string;
  }
> = {
  build: {
    who: "Builders (the build)",
    one: "build bid",
    many: "Build bids",
    price: "Your price ($)",
    weeks: "Weeks to build",
    includes: "What the price includes",
    accept:
      "Accept this bid? The project is awarded and the other pending build bids are declined.",
    send: "Send the bid",
  },
  design: {
    who: "Designers (architect, building designer or engineer)",
    one: "design bid",
    many: "Design bids",
    price: "Your fee ($)",
    weeks: "Weeks to finish the drawings",
    includes: "What the fee covers (drawings, engineering, permit set, site visits…)",
    accept: "Accept this design bid? The other pending design bids are declined.",
    send: "Send the design bid",
  },
  supply: {
    who: "Suppliers (materials quotes)",
    one: "materials quote",
    many: "Materials quotes",
    price: "Quote total ($)",
    weeks: "Weeks to deliver",
    includes: "What's quoted (items, quantities, delivery)",
    accept: "Accept this quote? Other quotes stay open: you can accept more than one supplier.",
    send: "Send the quote",
  },
};
const wantsOf = (p: ProjectIn): BidKind[] => p.wants ?? ["build"];
const takingOf = (p: Project): BidKind[] => p.taking ?? (p.status === "open" ? ["build"] : []);
const kindOf = (b: Bid): BidKind => b.kind ?? "build";
/** A date the person gave is over once it's over where they are. */
const todayHere = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
const expired = (b: Bid) => !!b.valid_until && b.valid_until < todayHere();
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const BID_STATUS = {
  pending: "Waiting for the owner",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
} as const;

function errText(e: unknown): string {
  const d = (e as { detail?: unknown }).detail;
  return typeof d === "string"
    ? d
    : Array.isArray(d)
      ? (d as { msg?: string }[]).map((x) => (x.msg ?? "").replace(/^Value error, /, "")).join("; ")
      : String(e);
}

/** What Havenland is and isn't in a job: shown wherever money is talked about. */
function NoFee() {
  return (
    <p className="text-xs text-muted">
      Havenland takes no fee and never holds money. The contract and every payment are between the
      owner and whoever they hire: use a written contract, check the licence and insurance yourself,
      and pay deposits only as the contract says, never on instructions in a message.
    </p>
  );
}

function budget(p: ProjectIn): string | null {
  if (p.budget_low != null && p.budget_high != null)
    return `${usd(p.budget_low)}–${usd(p.budget_high)}`;
  if (p.budget_high != null) return `up to ${usd(p.budget_high)}`;
  if (p.budget_low != null) return `from ${usd(p.budget_low)}`;
  return null;
}

/** "2 build bids", "1 design bid", "3 materials quotes": one per kind the project wants. */
function Counts({ p }: { p: Project }) {
  return (
    <>
      {p.counts ? (
        wantsOf(p).map((k) => <Pill key={k}>{plural(p.counts?.[k] ?? 0, WORDS[k].one)}</Pill>)
      ) : (
        <Pill>{plural(p.bid_count, "bid")}</Pill>
      )}
      {p.status !== "open" && takingOf(p).length > 0 && (
        <Pill>
          Taking{" "}
          {takingOf(p)
            .map((k) => WORDS[k].many.toLowerCase())
            .join(", ")}
        </Pill>
      )}
    </>
  );
}

function ProjectCard({ p }: { p: Project }) {
  return (
    <a
      href={`/projects/${p.id}`}
      className="block space-y-1.5 rounded-xl border border-rule bg-card p-4 hover:border-contour"
    >
      <div className="flex flex-wrap gap-2">
        <Pill>{STATUS[p.status]}</Pill>
        <Counts p={p} />
      </div>
      <p className="font-medium">{p.title}</p>
      {budget(p) && <p className="text-sm">Owner&apos;s budget {budget(p)}</p>}
      <p className="text-sm text-muted">{[p.place, p.state].filter(Boolean).join(", ")}</p>
      <p className="text-xs text-muted">
        Posted {localDate(p.created_at)} by {p.owner.name}
        {p.bids_due ? ` · bids due ${p.bids_due}` : ""}
      </p>
    </a>
  );
}

/** /projects: projects taking bids, my projects, and the ones I've bid on. */
export function ProjectsPage() {
  const user = useAccountStore((s) => s.user);
  const [tab, setTab] = useState<"open" | "mine" | "bidding">("open");
  const [state, setState] = useState("");
  // Whose bids: a builder sees build work first, a designer design work, a supplier quotes.
  const [forKind, setForKind] = useState<BidKind | "" | null>(null);
  const kind = forKind ?? (user ? (ROLE_KIND[user.role] ?? "") : "");
  const key = JSON.stringify([tab, state, kind]);
  const [answer, setAnswer] = useState<{ key: string; data: Project[] | "error" } | null>(null);
  const got = answer?.key === key ? answer.data : null;
  useEffect(() => {
    let live = true;
    api
      .projects({
        mine: tab === "mine" || undefined,
        bidding: tab === "bidding" || undefined,
        state: state || undefined,
        taking: (tab === "open" && kind) || undefined,
      })
      .then((data) => live && setAnswer({ key, data }))
      .catch(() => live && setAnswer({ key, data: "error" }));
    return () => {
      live = false;
    };
  }, [tab, state, kind, key]);
  return (
    <MarketShell title="Projects">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-1">
          <h1 className="font-serif text-2xl">Projects to bid on</h1>
          <p className="text-sm text-muted">
            Owners post their plan (land report, drawings, materials). Licensed builders bid on the
            build, designers on the design, and suppliers quote the materials.
          </p>
        </div>
        <a href={user ? "/projects/new" : "/settings"} className={BTN}>
          {user ? "Post a project" : "Sign in to post a project"}
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(
          [
            ["open", "Taking bids"],
            ["mine", "My projects"],
            ["bidding", "My bids"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            disabled={id !== "open" && !user}
            onClick={() => setTab(id)}
            className={`rounded-full border px-3 py-1 disabled:opacity-50 ${tab === id ? "border-contour bg-contour text-on-contour" : "border-rule hover:bg-sheet"}`}
          >
            {label}
          </button>
        ))}
        {tab === "open" && (
          <select
            value={kind}
            onChange={(e) => setForKind(e.target.value as BidKind | "")}
            className="rounded border border-rule bg-paper px-2 py-1"
            aria-label="Bids from"
          >
            <option value="">Any project taking bids</option>
            <option value="build">Taking build bids</option>
            <option value="design">Taking design bids</option>
            <option value="supply">Taking materials quotes</option>
          </select>
        )}
        <select
          value={state}
          onChange={(e) => setState(e.target.value)}
          className="rounded border border-rule bg-paper px-2 py-1"
          aria-label="State"
        >
          <option value="">Any state</option>
          {STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {got === null && <p className="text-muted">Loading…</p>}
      {got === "error" && <p className="text-muted">Couldn&apos;t reach the Havenland API.</p>}
      {Array.isArray(got) &&
        (got.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {got.map((p) => (
              <ProjectCard key={p.id} p={p} />
            ))}
          </div>
        ) : (
          <p className="text-muted">Nothing here yet.</p>
        ))}
      <NoFee />
    </MarketShell>
  );
}

function LicenceLine({ b }: { b: Bid }) {
  if (kindOf(b) === "supply") return null;
  if (kindOf(b) === "design" && !b.licence)
    return <span>Building designer: the title needs no licence</span>;
  if (b.no_state_licence) return <span>No state licence for this trade (their word)</span>;
  if (!b.licence) return <span>No licence given</span>;
  const n = `${b.licence}${b.licence_state ? ` (${b.licence_state})` : ""}`;
  if (b.licence_status === "verified")
    return (
      <span className="text-[#1C8A64]">
        ✓ {n} active on the {b.licence_source} record
      </span>
    );
  if (b.licence_status === "inactive" || b.licence_status === "not_found")
    return (
      <span className="text-[#9a3d1d]">
        ⚠ {n} {b.licence_status === "inactive" ? "isn't active" : "wasn't found"} on the
        state&apos;s record
      </span>
    );
  return <span>{n}, as entered (no open state record to check)</span>;
}

function BidCard({ b, p, onAnswer }: { b: Bid; p: Project; onAnswer?: (accept: boolean) => void }) {
  const k = kindOf(b);
  const who = [
    k === "design" && b.discipline ? DISCIPLINE_LABEL[b.discipline] : null,
    b.firm && b.firm !== b.builder.name ? b.firm : null,
  ].filter(Boolean);
  return (
    <div className="space-y-1 rounded border border-rule p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        {b.builder.listed ? (
          <a href={`/directory/${b.builder.id}`} className="font-medium underline">
            {b.builder.name}
          </a>
        ) : (
          <span className="font-medium">{b.builder.name}</span>
        )}
        <span className="text-lg tabular-nums">{usd(b.amount_usd)}</span>
        {b.weeks && (
          <span className="text-muted">
            · {k === "supply" ? `delivers in ${b.weeks} weeks` : `${b.weeks} weeks`}
          </span>
        )}
        <Pill>{BID_STATUS[b.status]}</Pill>
      </div>
      {who.length > 0 && <p className="text-xs text-muted">{who.join(" · ")}</p>}
      <p className="text-xs">
        <LicenceLine b={b} />
      </p>
      {b.valid_until && (
        <p className="text-xs text-muted">
          Price good until {b.valid_until}
          {expired(b) ? " (passed: ask for a new price before accepting)" : ""}
        </p>
      )}
      {b.includes && <p className="whitespace-pre-line">Includes: {b.includes}</p>}
      {b.note && <p className="whitespace-pre-line text-muted">{b.note}</p>}
      {b.scam_flags.length > 0 && (
        <p className="rounded border border-[#B4532A]/50 bg-[#B4532A]/10 px-2 py-1 text-xs text-[#7a3317] dark:text-[#f0b49a]">
          Warning signs: {b.scam_flags.map((f) => f.reason).join("; ")}. Never pay a deposit on
          instructions in a bid or message.
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        {onAnswer && b.status === "pending" && takingOf(p).includes(k) && !expired(b) && (
          <>
            <button type="button" onClick={() => onAnswer(true)} className={BTN}>
              {k === "supply" ? "Accept this quote" : "Accept this bid"}
            </button>
          </>
        )}
        {onAnswer && b.status === "pending" && (
          <button type="button" onClick={() => onAnswer(false)} className={BTN2}>
            Decline
          </button>
        )}
        {p.mine && b.status !== "withdrawn" && (
          <MessageButton to={b.builder.id} name={b.builder.name} />
        )}
      </div>
    </div>
  );
}

function BidForm({
  p,
  kind,
  mine,
  onDone,
}: {
  p: Project;
  kind: BidKind;
  mine: Bid | null;
  onDone: (p: Project) => void;
}) {
  const w = WORDS[kind];
  const [f, setF] = useState<BidIn>(
    mine
      ? {
          amount_usd: mine.amount_usd,
          weeks: mine.weeks,
          includes: mine.includes,
          note: mine.note,
          valid_until: mine.valid_until ?? null,
        }
      : { amount_usd: 0, weeks: null, includes: "", note: "", valid_until: null },
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      onDone(await api.bid(p.id, f));
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-rule bg-card p-4 text-sm">
      <h2 className="font-medium">
        {mine
          ? `Change your ${w.one}`
          : kind === "supply"
            ? "Quote the materials for this project"
            : kind === "design"
              ? "Bid on the design"
              : "Bid on this project"}
      </h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="space-y-1">
          <span className="text-muted">{w.price}</span>
          <input
            className={INPUT}
            inputMode="numeric"
            required
            value={f.amount_usd || ""}
            onChange={(e) =>
              setF({ ...f, amount_usd: Number(e.target.value.replace(/[^\d]/g, "")) })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">{w.weeks}</span>
          <input
            className={INPUT}
            inputMode="numeric"
            value={f.weeks ?? ""}
            onChange={(e) => setF({ ...f, weeks: e.target.value ? Number(e.target.value) : null })}
          />
        </label>
        <label className="space-y-1">
          <span className="text-muted">Price good until (optional)</span>
          <input
            className={INPUT}
            type="date"
            value={f.valid_until ?? ""}
            onChange={(e) => setF({ ...f, valid_until: e.target.value || null })}
          />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-muted">{w.includes}</span>
        <textarea
          className={INPUT}
          rows={3}
          maxLength={3000}
          value={f.includes}
          onChange={(e) => setF({ ...f, includes: e.target.value })}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-muted">Note to the owner</span>
        <textarea
          className={INPUT}
          rows={3}
          maxLength={3000}
          value={f.note}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </label>
      {err && <p className="text-[#b5442f]">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !f.amount_usd} className={BTN}>
          {busy ? "…" : mine ? `Update the ${w.one}` : w.send}
        </button>
        {mine?.status === "pending" && (
          <button
            type="button"
            onClick={() => void api.withdrawBid(p.id).then(onDone)}
            className={BTN2}
          >
            Withdraw
          </button>
        )}
      </div>
    </form>
  );
}

/** /projects/<id>: the project, its plan, and the bids (as the owner, a builder, or a visitor). */
export function ProjectPage({ id }: { id: string }) {
  const user = useAccountStore((s) => s.user);
  const [p, setP] = useState<Project | "error" | null>(null);
  useEffect(() => {
    api
      .project(id)
      .then(setP)
      .catch(() => setP("error"));
  }, [id, user]);
  const answer = async (b: Bid, accept: boolean) => {
    if (accept && !window.confirm(WORDS[kindOf(b)].accept)) return;
    if (p && p !== "error") setP(await api.answerBid(p.id, b.id, accept));
  };
  const stop = async (k: BidKind) => {
    if (!p || p === "error") return;
    if (!window.confirm(`Stop taking ${WORDS[k].many.toLowerCase()}? Pending ones are declined.`))
      return;
    setP(await api.putProject(p.id, { ...p, wants: wantsOf(p).filter((x) => x !== k) }));
  };
  const mine =
    p && p !== "error" && user ? (p.bids.find((b) => b.builder.id === user.id) ?? null) : null;
  const myKind = user ? ROLE_KIND[user.role] : undefined;
  return (
    <MarketShell title="Projects">
      <a href="/projects" className="text-sm underline">
        ← All projects
      </a>
      {p === null && <p className="text-muted">Loading…</p>}
      {p === "error" && <p className="text-muted">No such project.</p>}
      {p && p !== "error" && (
        <>
          <section className="space-y-2 rounded-xl border border-rule bg-card p-5">
            <div className="flex flex-wrap gap-2">
              <Pill>{STATUS[p.status]}</Pill>
              <Counts p={p} />
            </div>
            <h1 className="font-serif text-2xl">{p.title}</h1>
            <p className="text-sm">
              Asking for:{" "}
              {wantsOf(p)
                .map((k) => WORDS[k].who)
                .join("; ")}
            </p>
            <p className="text-sm text-muted">
              {[
                [p.place, p.state].filter(Boolean).join(", "),
                `posted ${localDate(p.created_at)} by ${p.owner.name}`,
                p.bids_due ? `bids due ${p.bids_due}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {budget(p) && <p>Owner&apos;s budget: {budget(p)}</p>}
            {p.description && <p className="whitespace-pre-line">{p.description}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              {p.site_id && (
                <>
                  <a href={`/report/${p.site_id}`} className={BTN2}>
                    Land report
                  </a>
                  <a href={`/packet/${p.site_id}`} className={BTN2}>
                    Drawing set
                  </a>
                  <a href={`/app#site=${p.site_id}`} className={BTN2}>
                    The plan in 3D
                  </a>
                </>
              )}
              {!p.site_id && (
                <a href={`/app#at=${p.lat},${p.lon}`} className={BTN2}>
                  The land in Havenland
                </a>
              )}
              {p.mine && p.status === "open" && (
                <button
                  type="button"
                  onClick={() => void api.closeProject(p.id).then(setP)}
                  className={BTN2}
                >
                  Close without awarding
                </button>
              )}
            </div>
            {!p.mine && (p.owner_reachable || !user) && (
              <div className="pt-1">
                <MessageButton to={p.owner.id} name={p.owner.name} />
              </div>
            )}
          </section>
          {/* The owner and the accepted builder's board; anyone's once the owner makes it public. */}
          {p.status === "awarded" && <BuildBoardPanel projectId={p.id} key={user?.id ?? "-"} />}
          {p.mine &&
            KINDS.filter((k) => wantsOf(p).includes(k) || p.bids.some((b) => kindOf(b) === k)).map(
              (k) => {
                const these = p.bids.filter((b) => kindOf(b) === k);
                return (
                  <section key={k} className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-mono text-[11px] tracking-widest text-muted uppercase">
                        {WORDS[k].many} ({these.length})
                      </h2>
                      {k !== "build" && takingOf(p).includes(k) && wantsOf(p).length > 1 && (
                        <button
                          type="button"
                          onClick={() => void stop(k)}
                          className="text-xs underline"
                        >
                          Stop taking {WORDS[k].many.toLowerCase()}
                        </button>
                      )}
                    </div>
                    {these.length === 0 && (
                      <p className="text-sm text-muted">
                        {takingOf(p).includes(k) ? "None yet." : "None."}
                      </p>
                    )}
                    {these
                      .slice()
                      .sort((a, b) => a.amount_usd - b.amount_usd)
                      .map((b) => (
                        <BidCard key={b.id} b={b} p={p} onAnswer={(ok) => void answer(b, ok)} />
                      ))}
                  </section>
                );
              },
            )}
          {!p.mine && myKind && wantsOf(p).includes(myKind) && (
            <>
              {mine && mine.status !== "pending" && mine.status !== "withdrawn" ? (
                <BidCard b={mine} p={p} />
              ) : p.past_due && !mine ? (
                <p className="text-sm text-muted">Bids on this project were due {p.bids_due}.</p>
              ) : takingOf(p).includes(myKind) && !p.past_due ? (
                <BidForm p={p} kind={myKind} mine={mine} onDone={setP} />
              ) : (
                <p className="text-sm text-muted">
                  This project isn&apos;t taking {WORDS[myKind].many.toLowerCase()} now.
                </p>
              )}
            </>
          )}
          {!p.mine && myKind && !wantsOf(p).includes(myKind) && (
            <p className="text-sm text-muted">
              This project isn&apos;t asking for {WORDS[myKind].many.toLowerCase()}.
            </p>
          )}
          {!p.mine && user && !myKind && (
            <p className="text-sm text-muted">
              Builders, designers and suppliers bid here: set your profile type in Settings.
            </p>
          )}
          {!user && (
            <p className="text-sm text-muted">
              <a href="/settings" className="underline">
                Sign in
              </a>{" "}
              as a builder, designer or supplier to bid.
            </p>
          )}
          <NoFee />
        </>
      )}
    </MarketShell>
  );
}

const EMPTY: ProjectIn = {
  title: "",
  description: "",
  site_id: null,
  lat: 0,
  lon: 0,
  place: null,
  state: null,
  budget_low: null,
  budget_high: null,
  bids_due: null,
  trades: [],
  wants: ["build"],
};

/** /projects/new (from ?site=<id>): post a project for builders to bid on. */
export function ProjectForm() {
  const { user, loaded } = useAccountStore();
  const [f, setF] = useState<ProjectIn>(() => {
    // ?at=lat,lon (from a point in the app) starts the project there.
    const at = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(
      new URLSearchParams(window.location.search).get("at") ?? "",
    );
    return at ? { ...EMPTY, lat: Number(at[1]), lon: Number(at[2]) } : EMPTY;
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const find = async () => {
    if (!where.trim()) return;
    setFound("Searching…");
    try {
      const r = await api.geocode(where.trim());
      const pl = r.places[0];
      if (!pl) return setFound(`${where} wasn't found: give the latitude and longitude instead.`);
      setF((x) => ({ ...x, lat: pl.lat, lon: pl.lon, place: x.place ?? (pl.name || null) }));
      setFound(`${pl.label} (${r.source})`);
    } catch {
      setFound("The place search didn't answer: give the latitude and longitude instead.");
    }
  };
  useEffect(() => {
    const site = new URLSearchParams(window.location.search).get("site");
    if (!site) return;
    api
      .site(site)
      .then((s) =>
        setF((x) => ({
          ...x,
          title: x.title || `Build on ${s.name}`,
          site_id: s.id,
          lat: s.lat,
          lon: s.lon,
          state: s.parcel_source?.state?.length === 2 ? s.parcel_source.state : null,
          place: s.parcel_source?.county ?? null,
        })),
      )
      .catch(() => setErr("That saved site couldn't be loaded."));
  }, []);
  if (loaded && !user)
    return (
      <MarketShell title="Projects">
        <p>
          <a href="/settings" className="underline">
            Sign in
          </a>{" "}
          to post a project.
        </p>
      </MarketShell>
    );
  const num = (v: string) => (v.trim() ? Number(v.replace(/[^\d]/g, "")) : null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.lat && !f.lon) return setErr("Find the place, or give its latitude and longitude.");
    setBusy(true);
    setErr(null);
    try {
      const out = await api.postProject(f);
      window.location.href = `/projects/${out.id}`;
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };
  return (
    <MarketShell title="Projects">
      <h1 className="font-serif text-2xl">Post a project</h1>
      <form
        onSubmit={submit}
        className="space-y-3 rounded-xl border border-rule bg-card p-4 text-sm"
      >
        {f.site_id ? (
          <p className="text-muted">
            From your saved site: builders see its land report, drawing set and the plan in 3D.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="text-muted">
              Tip: post from a saved site (its Ask for bids button), so bidders see the land report,
              drawings and plan. Or say where the land is:
            </p>
            <div className="flex gap-2">
              <input
                className={INPUT}
                placeholder="Address, town, or lat, lon"
                aria-label="Where the land is"
                value={where}
                onChange={(e) => setWhere(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void find();
                  }
                }}
              />
              <button type="button" onClick={() => void find()} className={BTN2}>
                Find
              </button>
            </div>
            {found && <p className="text-xs text-muted">{found}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-muted">Latitude</span>
                <input
                  className={INPUT}
                  inputMode="decimal"
                  value={f.lat || ""}
                  onChange={(e) => setF({ ...f, lat: Number(e.target.value) || 0 })}
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted">Longitude</span>
                <input
                  className={INPUT}
                  inputMode="decimal"
                  value={f.lon || ""}
                  onChange={(e) => setF({ ...f, lon: Number(e.target.value) || 0 })}
                />
              </label>
            </div>
          </div>
        )}
        <label className="block space-y-1">
          <span className="text-muted">Title</span>
          <input
            className={INPUT}
            required
            minLength={3}
            maxLength={120}
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-muted">What you want built</span>
          <textarea
            className={INPUT}
            rows={5}
            maxLength={5000}
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            placeholder="The house and cabin on the plan, the septic and well, the drive…"
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-muted">Budget from ($, optional)</span>
            <input
              className={INPUT}
              inputMode="numeric"
              value={f.budget_low ?? ""}
              onChange={(e) => setF({ ...f, budget_low: num(e.target.value) })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Budget to ($, optional)</span>
            <input
              className={INPUT}
              inputMode="numeric"
              value={f.budget_high ?? ""}
              onChange={(e) => setF({ ...f, budget_high: num(e.target.value) })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Bids due (optional)</span>
            <input
              className={INPUT}
              type="date"
              value={f.bids_due ?? ""}
              onChange={(e) => setF({ ...f, bids_due: e.target.value || null })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">Place</span>
            <input
              className={INPUT}
              value={f.place ?? ""}
              maxLength={120}
              onChange={(e) => setF({ ...f, place: e.target.value || null })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted">State</span>
            <select
              className={INPUT}
              value={f.state ?? ""}
              onChange={(e) => setF({ ...f, state: e.target.value || null })}
            >
              <option value="">—</option>
              {STATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="space-y-1">
          <legend className="text-muted">Ask for bids from</legend>
          {KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={wantsOf(f).includes(k)}
                onChange={(e) =>
                  setF({
                    ...f,
                    wants: KINDS.filter((x) =>
                      x === k ? e.target.checked : wantsOf(f).includes(x),
                    ),
                  })
                }
              />
              {WORDS[k].who}
            </label>
          ))}
        </fieldset>
        {err && <p className="text-[#b5442f]">{err}</p>}
        <button type="submit" disabled={busy || wantsOf(f).length === 0} className={BTN}>
          {busy ? "…" : "Post the project"}
        </button>
        <NoFee />
      </form>
    </MarketShell>
  );
}
