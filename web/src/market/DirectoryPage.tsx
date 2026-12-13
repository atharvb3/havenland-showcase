import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { MarketListing, Person, ProfileType } from "../api/types";
import { useAccountStore } from "../store/account";
import { ListingCard } from "./ListingsPage";
import { MessageButton } from "./MessagesPage";
import { ReportButton } from "./Report";
import { useAccountStore as useAccount } from "../store/account";
import { ExampleBadge, MarketShell, Pill } from "./MarketShell";
import { localDate, personLine, TYPE_LABEL } from "./format";

const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );
const TABS: { id: ProfileType | ""; label: string }[] = [
  { id: "", label: "Everyone" },
  { id: "builder", label: "Builders" },
  { id: "agent", label: "Agents" },
  { id: "designer", label: "Designers" },
  { id: "supplier", label: "Suppliers" },
  { id: "regular", label: "Buyers & sellers" },
];

function Licence({ p }: { p: Person }) {
  if (p.no_state_licence) {
    return <span className="text-xs text-muted">No state licence for this trade (their word)</span>;
  }
  if (!p.licence) return null;
  const n = `${p.licence}${p.licence_state ? ` (${p.licence_state})` : ""}`;
  const when = p.licence_checked ? `, checked ${localDate(p.licence_checked)}` : "";
  const src = p.licence_source_url ? (
    <a href={p.licence_source_url} target="_blank" rel="noreferrer" className="underline">
      {p.licence_source}
    </a>
  ) : (
    p.licence_source
  );
  if (p.licence_status === "verified") {
    return (
      <span className="text-xs text-[#1C8A64]">
        ✓ Licence {n} active on the {src} record{when}
        {p.licence_expires ? `; expires ${localDate(p.licence_expires)}` : ""}
        {p.licence_name_matches === false && (
          <span className="text-[#9a6a10]">
            {" "}
            · the name on the record differs from this profile
          </span>
        )}
      </span>
    );
  }
  if (p.licence_status === "inactive" || p.licence_status === "not_found") {
    return (
      <span className="text-xs text-[#9a3d1d]">
        ⚠ Licence {n} {p.licence_status === "inactive" ? "isn't active" : "wasn't found"} on the{" "}
        {src} record{when}
      </span>
    );
  }
  return (
    <span className="text-xs text-muted" title="No open state record to check it against">
      Licence {n}, as entered
      {p.licence_status === "no_source" ? " (no open state record to check)" : ""}
    </span>
  );
}

function PersonCard({ p }: { p: Person }) {
  return (
    <a
      href={`/directory/${encodeURIComponent(p.id)}`}
      className="block space-y-1.5 rounded-xl border border-rule bg-card p-4 hover:border-contour"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{p.name}</span>
        <Pill>{TYPE_LABEL[p.type]}</Pill>
        {p.example && <ExampleBadge />}
      </div>
      <p className="text-sm">{personLine(p)}</p>
      {(p.area || p.state) && (
        <p className="text-sm text-muted">{[p.area, p.state].filter(Boolean).join(", ")}</p>
      )}
      {p.about && <p className="line-clamp-2 text-sm text-muted">{p.about}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Licence p={p} />
        {p.listings > 0 && (
          <span className="text-xs text-muted">
            {p.listings} listing{p.listings === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </a>
  );
}

/** /directory: builders, designers, suppliers, agents, buyers and sellers who chose to be found. */
export function DirectoryPage() {
  const examples = useAccountStore((s) => s.settings.show_examples ?? true);
  const [type, setType] = useState<ProfileType | "">("");
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [shownQ, setShownQ] = useState("");
  const key = JSON.stringify([type, state, shownQ, examples]);
  const [answer, setAnswer] = useState<{ key: string; data: Person[] | "error" } | null>(null);
  const got = answer?.key === key ? answer.data : null;
  useEffect(() => {
    let live = true;
    api
      .directory({
        type: type || undefined,
        state: state || undefined,
        q: shownQ || undefined,
        examples,
      })
      .then((r) => live && setAnswer({ key, data: r }))
      .catch(() => live && setAnswer({ key, data: "error" }));
    return () => {
      live = false;
    };
  }, [type, state, shownQ, examples, key]);
  return (
    <MarketShell title="Directory">
      <div className="space-y-1">
        <h1 className="font-serif text-2xl">
          Find builders, designers, suppliers, agents, buyers and sellers
        </h1>
        <p className="text-sm text-muted">
          People who chose to be listed. Licences are shown as each person entered them: check them
          with the state before you hire. To be listed, turn it on in{" "}
          <a href="/settings" className="underline">
            Settings
          </a>
          .
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setType(t.id)}
            className={`rounded-full border px-3 py-1 ${type === t.id ? "border-contour bg-contour text-on-contour" : "border-rule hover:bg-sheet"}`}
          >
            {t.label}
          </button>
        ))}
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
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setShownQ(q.trim());
          }}
          className="flex gap-1"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search: septic, Bozeman, off-grid…"
            aria-label="Search the directory"
            className="w-60 rounded border border-rule bg-paper px-2 py-1"
          />
          <button type="submit" className="rounded border border-rule px-2 py-1 hover:bg-sheet">
            Search
          </button>
        </form>
      </div>
      {got === null && <p className="text-muted">Loading…</p>}
      {got === "error" && <p className="text-muted">Couldn&apos;t reach the Havenland API.</p>}
      {Array.isArray(got) &&
        (got.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {got.map((p) => (
              <PersonCard key={p.id} p={p} />
            ))}
          </div>
        ) : (
          <p className="text-muted">No one matches yet.</p>
        ))}
      {examples && (
        <p className="text-xs text-muted">
          Entries marked Example are made up to show how the directory works; hide them in Settings.
        </p>
      )}
    </MarketShell>
  );
}

/** /directory/<id>: one person's public profile and their listings. */
export function PersonPage({ id }: { id: string }) {
  const [p, setP] = useState<Person | "error" | null>(null);
  const [listings, setListings] = useState<MarketListing[]>([]);
  useEffect(() => {
    api
      .person(id)
      .then(setP)
      .catch(() => setP("error"));
    api
      .listings({ lister: id, include_closed: true })
      .then(setListings)
      .catch(() => setListings([]));
  }, [id]);
  return (
    <MarketShell title="Directory">
      <a href="/directory" className="text-sm underline">
        ← The directory
      </a>
      {p === null && <p className="text-muted">Loading…</p>}
      {p === "error" && <p className="text-muted">No one listed with that link.</p>}
      {p && p !== "error" && (
        <section className="space-y-2 rounded-xl border border-rule bg-card p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-2xl">{p.name}</h1>
            <Pill>{TYPE_LABEL[p.type]}</Pill>
            {p.example && <ExampleBadge />}
          </div>
          <p>{personLine(p)}</p>
          {(p.area || p.state) && (
            <p className="text-muted">{[p.area, p.state].filter(Boolean).join(", ")}</p>
          )}
          {p.about && <p className="whitespace-pre-line">{p.about}</p>}
          <Licence p={p} />
          <div className="flex flex-wrap gap-4 pt-1 text-sm">
            {p.email && (
              <a className="underline" href={`mailto:${p.email}`}>
                {p.email}
              </a>
            )}
            {p.phone && (
              <a className="underline" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>
                {p.phone}
              </a>
            )}
            {p.website && (
              <a className="underline" href={p.website} target="_blank" rel="noreferrer nofollow">
                {p.website.replace(/^https?:\/\//, "")}
              </a>
            )}
            {!p.email && !p.phone && !p.website && (
              <span className="text-muted">No contact details shown.</span>
            )}
          </div>
          <p className="text-xs text-muted">On Havenland since {localDate(p.joined)}.</p>
          <div className="pt-1">
            <MessageButton to={p.id} name={p.name} example={p.example} open={p.messages} />
          </div>
          {!p.example && <ReportProfile id={p.id} />}
        </section>
      )}
      {listings.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-mono text-[11px] tracking-widest text-muted uppercase">Listings</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {listings.map((l) => (
              <ListingCard key={l.id} l={l} />
            ))}
          </div>
        </section>
      )}
    </MarketShell>
  );
}

/** "Report this profile", for signed-in people looking at someone else's. */
function ReportProfile({ id }: { id: string }) {
  const me = useAccount((s) => s.user);
  if (!me || me.id === id) return null;
  return (
    <div className="pt-1">
      <ReportButton kind="person" targetId={id} label="Report this profile" small />
    </div>
  );
}
