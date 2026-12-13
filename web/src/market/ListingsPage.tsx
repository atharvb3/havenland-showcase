import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { ListingKind, MarketListing, MarketListingIn, SavedSearch } from "../api/types";
import { BuildRecord } from "./BuildBoard";
import { useAccountStore } from "../store/account";
import { useSavedStore } from "../store/saved";

// The map loads only when the Map view is opened (MapLibre is large).
const ListingsMap = lazy(() => import("./ListingsMap"));
import { ExampleBadge, MarketShell, Pill } from "./MarketShell";
import { MessageButton } from "./MessagesPage";
import { ReportButton } from "./Report";
import { acres, KIND_LABEL, localDate, perAcre, price, STATUS_LABEL, TYPE_LABEL } from "./format";

const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );
const INPUT = "w-full rounded border border-rule bg-paper px-2 py-1.5";
const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-3 py-1.5 hover:bg-sheet";

/** A heart to save a listing (signed in). */
function SaveHeart({ id }: { id: string }) {
  const user = useAccountStore((s) => s.user);
  const { ids, load, toggle } = useSavedStore();
  useEffect(() => {
    if (user) void load();
  }, [user, load]);
  if (!user) return null;
  const on = ids.has(id);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void toggle(id);
      }}
      aria-pressed={on}
      aria-label={on ? "Saved: remove from saved" : "Save this listing"}
      title={on ? "Saved" : "Save"}
      className={`ml-auto text-lg leading-none ${on ? "text-[#b5442f]" : "text-muted hover:text-ink"}`}
    >
      {on ? "♥" : "♡"}
    </button>
  );
}

/** My saved searches, each with its new matches; opening one shows it and marks it seen. */
function SavedSearches() {
  const [list, setList] = useState<SavedSearch[]>([]);
  useEffect(() => {
    api
      .searches()
      .then(setList)
      .catch(() => setList([]));
  }, []);
  if (!list.length) return null;
  const label = (x: SavedSearch) =>
    [
      x.kind ? KIND_LABEL[x.kind] : "Land and homes",
      x.state,
      x.max_price ? `under $${x.max_price.toLocaleString("en-US")}` : null,
      x.q ? `"${x.q}"` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted">Saved searches:</span>
      {list.map((x) => (
        <span
          key={x.id}
          className="flex items-center gap-1 rounded-full border border-rule px-2 py-0.5"
        >
          <a
            href={`/listings?${new URLSearchParams(
              Object.entries({ kind: x.kind, state: x.state, q: x.q, max: x.max_price })
                .filter(([, v]) => v != null && v !== "")
                .map(([k, v]) => [k, String(v)]),
            ).toString()}`}
            onClick={() => void api.searchSeen(x.id)}
            className="underline"
          >
            {label(x)}
          </a>
          {x.new > 0 && (
            <span className="rounded-full bg-contour px-1.5 text-[10px] text-on-contour">
              {x.new} new
            </span>
          )}
          <button
            type="button"
            aria-label="Stop this search"
            onClick={() =>
              void api.dropSearch(x.id).then(() => setList(list.filter((y) => y.id !== x.id)))
            }
            className="text-muted hover:text-ink"
          >
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}

export function ListingCard({ l }: { l: MarketListing }) {
  const per = perAcre(l);
  return (
    <a
      href={`/listings/${encodeURIComponent(l.id)}`}
      className="block space-y-1.5 overflow-hidden rounded-xl border border-rule bg-card p-4 hover:border-contour"
    >
      {l.photos?.length > 0 && (
        <img
          src={api.photoUrl(l.photos[0], true)}
          alt=""
          loading="lazy"
          className="-mx-4 -mt-4 mb-2 aspect-[3/2] w-[calc(100%+2rem)] max-w-none object-cover"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Pill>{KIND_LABEL[l.kind]}</Pill>
        {l.status !== "active" && <Pill>{STATUS_LABEL[l.status]}</Pill>}
        {l.scan && <Pill>3D scan</Pill>}
        {l.example && <ExampleBadge what="Example · not for sale" />}
        <SaveHeart id={l.id} />
      </div>
      <p className="font-medium">{l.title}</p>
      <p className="text-lg tabular-nums">
        {price(l.price_usd)}
        {acres(l.acres) && <span className="text-sm text-muted"> · {acres(l.acres)}</span>}
        {per && <span className="text-sm text-muted"> · {per}</span>}
      </p>
      {l.place && <p className="text-sm text-muted">{l.place}</p>}
      <p className="text-xs text-muted">
        Listed by {l.lister.name} ({TYPE_LABEL[l.lister.type].toLowerCase()}
        {l.lister.brokerage ? `, ${l.lister.brokerage}` : ""})
      </p>
    </a>
  );
}

/** /listings: places for sale on Havenland, land, homes and land with plans. */
export function ListingsPage() {
  const examples = useAccountStore((s) => s.settings.show_examples ?? true);
  const user = useAccountStore((s) => s.user);
  const start = new URLSearchParams(window.location.search);
  const [kind, setKind] = useState<ListingKind | "">((start.get("kind") as ListingKind) || "");
  const [state, setState] = useState(start.get("state") ?? "");
  const [maxPrice, setMaxPrice] = useState(start.get("max") ?? "");
  const [q, setQ] = useState(start.get("q") ?? "");
  const [f, setF] = useState({ q: start.get("q") ?? "", max: start.get("max") ?? "" });
  const [scanOnly, setScanOnly] = useState(start.get("scan") === "1");
  const [view, setView] = useState<"list" | "map" | "saved">("list");
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const key = JSON.stringify([kind, state, f, examples, view, scanOnly]);
  const [answer, setAnswer] = useState<{ key: string; data: MarketListing[] | "error" } | null>(
    null,
  );
  const got = answer?.key === key ? answer.data : null;
  useEffect(() => {
    let live = true;
    (view === "saved"
      ? api.savedListings()
      : api.listings({
          kind: kind || undefined,
          state: state || undefined,
          q: f.q || undefined,
          max_price: f.max ? Number(f.max) : undefined,
          examples,
          scan: scanOnly || undefined,
        })
    )
      .then((r) => live && setAnswer({ key, data: r }))
      .catch(() => live && setAnswer({ key, data: "error" }));
    return () => {
      live = false;
    };
  }, [kind, state, f, examples, view, scanOnly, key]);
  const alertMe = async () => {
    const search = {
      kind: kind || null,
      state: state || null,
      q: f.q || null,
      max_price: f.max ? Number(f.max) : null,
    };
    try {
      await api.addSearch(search);
      setSearchMsg(
        "Saved. New listings that match show in your saved searches (and by email, if you turned alerts on in Settings).",
      );
    } catch (e) {
      setSearchMsg(errText(e));
    }
  };
  return (
    <MarketShell title="Listings">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-1">
          <h1 className="font-serif text-2xl">Places for sale</h1>
          <p className="text-sm text-muted">
            Land, homes, and land that comes with Havenland plans, posted by owners and agents.
            Prices and acres are the lister&apos;s; open the land in Havenland to check it.
          </p>
        </div>
        <a href={user ? "/listings/new" : "/settings"} className={BTN}>
          {user ? "List a place" : "Sign in to list a place"}
        </a>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setF({ q: q.trim(), max: maxPrice.replace(/[^\d]/g, "") });
        }}
        className="flex flex-wrap items-center gap-2 text-sm"
      >
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as ListingKind | "")}
          className="rounded border border-rule bg-paper px-2 py-1"
          aria-label="Kind"
        >
          <option value="">Land and homes</option>
          {(Object.keys(KIND_LABEL) as ListingKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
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
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={scanOnly}
            onChange={(e) => setScanOnly(e.target.checked)}
          />
          With a 3D scan
        </label>
        <input
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max price ($)"
          aria-label="Max price"
          inputMode="numeric"
          className="w-32 rounded border border-rule bg-paper px-2 py-1"
        />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search: creek, well, cabin…"
          aria-label="Search listings"
          className="w-56 rounded border border-rule bg-paper px-2 py-1"
        />
        <button type="submit" className={BTN2}>
          Search
        </button>
        {user && view !== "saved" && (
          <button
            type="button"
            onClick={() => void alertMe()}
            className={BTN2}
            title="Keep this search and be told about new listings that match"
          >
            Alert me about new matches
          </button>
        )}
      </form>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(
          [
            ["list", "List"],
            ["map", "Map"],
            ["saved", "Saved"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            disabled={id === "saved" && !user}
            onClick={() => setView(id)}
            className={`rounded-full border px-3 py-1 disabled:opacity-50 ${view === id ? "border-contour bg-contour text-on-contour" : "border-rule hover:bg-sheet"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {searchMsg && <p className="text-sm text-muted">{searchMsg}</p>}
      {user && <SavedSearches />}
      {got === null && <p className="text-muted">Loading…</p>}
      {got === "error" && <p className="text-muted">Couldn&apos;t reach the Havenland API.</p>}
      {Array.isArray(got) && view === "map" && (
        <Suspense fallback={<p className="text-muted">Loading the map…</p>}>
          <ListingsMap listings={got} />
        </Suspense>
      )}
      {Array.isArray(got) &&
        view !== "map" &&
        (got.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {got.map((l) => (
              <ListingCard key={l.id} l={l} />
            ))}
          </div>
        ) : (
          <p className="text-muted">
            {view === "saved" ? "No saved listings yet: tap ♡ on one." : "No listings match."}
          </p>
        ))}
      {examples && (
        <p className="text-xs text-muted">
          Listings marked Example are made up to show the page and aren&apos;t for sale; hide them
          in Settings.
        </p>
      )}
    </MarketShell>
  );
}

/** /listings/<id>: one listing, with the land to open in Havenland and its lister. */
export function ListingPage({ id }: { id: string }) {
  const user = useAccountStore((s) => s.user);
  const [l, setL] = useState<MarketListing | "error" | null>(null);
  useEffect(() => {
    api
      .listing(id)
      .then(setL)
      .catch(() => setL("error"));
  }, [id]);
  const per = l && l !== "error" ? perAcre(l) : null;
  return (
    <MarketShell title="Listings">
      <a href="/listings" className="text-sm underline">
        ← All listings
      </a>
      {l === null && <p className="text-muted">Loading…</p>}
      {l === "error" && <p className="text-muted">No such listing.</p>}
      {l && l !== "error" && (
        <section className="space-y-3 rounded-xl border border-rule bg-card p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Pill>{KIND_LABEL[l.kind]}</Pill>
            <Pill>{STATUS_LABEL[l.status]}</Pill>
            {l.scan && <Pill>3D scan</Pill>}
            {l.example && <ExampleBadge what="Example · not for sale" />}
          </div>
          <h1 className="font-serif text-2xl">{l.title}</h1>
          {l.photos?.length > 0 && <Gallery ids={l.photos} title={l.title} />}
          <p className="text-xl tabular-nums">
            {price(l.price_usd)}
            {acres(l.acres) && <span className="text-base text-muted"> · {acres(l.acres)}</span>}
            {per && <span className="text-base text-muted"> · {per}</span>}
          </p>
          <p className="text-sm text-muted">
            {[l.place, `${l.lat.toFixed(5)}°, ${l.lon.toFixed(5)}°`].filter(Boolean).join(" · ")}
          </p>
          {l.description && <p className="whitespace-pre-line">{l.description}</p>}
          <div className="flex flex-wrap gap-2">
            <a href={`/app#at=${l.lat},${l.lon}`} className={BTN}>
              Open this land in Havenland
            </a>
            {l.site_id && !l.example && (
              <>
                <a href={`/report/${l.site_id}`} className={BTN2}>
                  Land report
                </a>
                <a href={`/packet/${l.site_id}`} className={BTN2}>
                  Drawing set
                </a>
                <a
                  href={`/app#site=${l.site_id}`}
                  className={BTN2}
                  title={
                    l.scan ? "The site's 3D scan, with the planned buildings on it" : undefined
                  }
                >
                  {l.scan ? "Walk through the 3D scan" : "The plan in 3D"}
                </a>
              </>
            )}
            {user && user.id === l.lister.id && (
              <a href={`/listings/${l.id}/edit`} className={BTN2}>
                Edit
              </a>
            )}
          </div>
          <p className="text-xs text-muted">
            Price, acres and description are the lister&apos;s own, not checked by Havenland.
            Havenland&apos;s land data (parcel, zoning, flood, water) opens with the land; it&apos;s
            a guide, not a survey or an appraisal. Listed {localDate(l.created_at)}
            {l.updated_at !== l.created_at ? `, updated ${localDate(l.updated_at)}` : ""}.
          </p>
          <div className="rounded border border-rule p-3 text-sm">
            <span className="text-muted">Listed by </span>
            {l.lister.listed || l.example ? (
              <a href={`/directory/${encodeURIComponent(l.lister.id)}`} className="underline">
                {l.lister.name}
              </a>
            ) : (
              <span>{l.lister.name}</span>
            )}
            <span className="text-muted">
              {" "}
              · {TYPE_LABEL[l.lister.type]}
              {l.lister.brokerage ? `, ${l.lister.brokerage}` : ""}
            </span>
            <div className="pt-2">
              <MessageButton
                to={l.lister.id}
                name={l.lister.name}
                listingId={l.example ? null : l.id}
                example={l.example}
                open={l.lister.messages}
              />
            </div>
            {!l.example && user?.id !== l.lister.id && (
              <div className="pt-2">
                <ReportButton kind="listing" targetId={l.id} label="Report this listing" small />
              </div>
            )}
          </div>
        </section>
      )}
      {l && l !== "error" && l.site_id && !l.example && <BuildRecord listingId={l.id} />}
    </MarketShell>
  );
}

function errText(e: unknown): string {
  const d = (e as { detail?: unknown }).detail;
  return typeof d === "string" ? d : String(e);
}

const EMPTY: MarketListingIn = {
  title: "",
  kind: "land",
  status: "active",
  price_usd: null,
  acres: null,
  lat: 0,
  lon: 0,
  place: null,
  state: null,
  site_id: null,
  description: "",
};

/** /listings/new (from ?site=<id>, or ?at=lat,lon) and /listings/<id>/edit. */
export function ListingForm({ editId }: { editId?: string }) {
  const { user, loaded } = useAccountStore();
  // The point from ?at= is read once, as the form's first state.
  const [f, setF] = useState<MarketListingIn>(() => {
    const at = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(
      new URLSearchParams(window.location.search).get("at") ?? "",
    );
    return at ? { ...EMPTY, lat: Number(at[1]), lon: Number(at[2]) } : EMPTY;
  });
  const [ready, setReady] = useState(!editId);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (editId) {
      api
        .listing(editId)
        .then((l) => {
          setF({ ...EMPTY, ...l });
          setReady(true);
        })
        .catch(() => setErr("That listing couldn't be loaded."));
      return;
    }
    const site = new URLSearchParams(window.location.search).get("site");
    if (!site) return;
    api
      .site(site)
      .then((s) =>
        setF((x) => ({
          ...x,
          title: x.title || s.name,
          lat: s.lat,
          lon: s.lon,
          site_id: s.id,
          acres:
            s.parcel_source?.acres_assessor ??
            (s.parcel ? Math.round(s.parcel.acres * 100) / 100 : null),
          price_usd: s.listing?.price_usd ?? null,
          state: s.parcel_source?.state?.length === 2 ? s.parcel_source.state : null,
          place: s.parcel_source?.county ?? null,
        })),
      )
      .catch(() => setErr("That saved site couldn't be loaded; enter the point instead."));
  }, [editId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!f.lat && !f.lon) return setErr("Give the land's point (latitude and longitude).");
    setBusy(true);
    try {
      const out = editId ? await api.putListing(editId, f) : await api.postListing(f);
      // A new listing goes on to its edit page, where photos are added.
      window.location.href = editId ? `/listings/${out.id}` : `/listings/${out.id}/edit?new=1`;
    } catch (e2) {
      const d = (e2 as { detail?: unknown }).detail;
      setErr(
        typeof d === "string"
          ? d
          : Array.isArray(d)
            ? (d as { msg?: string }[])
                .map((x) => (x.msg ?? "").replace(/^Value error, /, ""))
                .join("; ")
            : String(e2),
      );
    } finally {
      setBusy(false);
    }
  };
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const draft = async () => {
    if (!f.site_id) return;
    if (f.description.trim() && !window.confirm("Replace the description with a new draft?"))
      return;
    setDrafting(true);
    setDraftNote(null);
    try {
      const d = await api.draftListing({
        site_id: f.site_id,
        kind: f.kind,
        price_usd: f.price_usd,
        acres: f.acres,
      });
      setF((x) => ({ ...x, description: d.text }));
      setDraftNote(
        "A first draft from the land report: every number in it comes from the report or your own price and acres. Read it and make it yours before posting." +
          (d.removed_sentences.length ? " A sentence about who should buy was taken out." : ""),
      );
    } catch (e2) {
      setDraftNote(`No draft: ${errText(e2)}`);
    } finally {
      setDrafting(false);
    }
  };
  const remove = async () => {
    if (!editId || !window.confirm("Remove this listing for good?")) return;
    await api.deleteListing(editId);
    window.location.href = "/listings";
  };

  if (loaded && !user) {
    return (
      <MarketShell title="Listings">
        <p>
          <a href="/settings" className="underline">
            Sign in
          </a>{" "}
          to list a place.
        </p>
      </MarketShell>
    );
  }
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[^\d.]/g, "")));
  return (
    <MarketShell title="Listings">
      <h1 className="font-serif text-2xl">{editId ? "Edit the listing" : "List a place"}</h1>
      {editId && new URLSearchParams(window.location.search).has("new") && (
        <p className="text-sm text-[#1C8A64]">
          Posted. Add photos below, or{" "}
          <a href={`/listings/${editId}`} className="underline">
            see the listing
          </a>
          .
        </p>
      )}
      {editId && ready && <PhotoManager lid={editId} />}
      {!ready ? (
        <p className="text-muted">{err ?? "Loading…"}</p>
      ) : (
        <form
          onSubmit={submit}
          className="space-y-3 rounded-xl border border-rule bg-card p-4 text-sm"
        >
          {f.site_id && (
            <p className="text-muted">
              From your saved site: the listing links to its land report. Open the land in Havenland
              from the listing to see the rest.
            </p>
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
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-muted">What it is</span>
              <select
                className={INPUT}
                value={f.kind}
                onChange={(e) => setF({ ...f, kind: e.target.value as ListingKind })}
              >
                {(Object.keys(KIND_LABEL) as ListingKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted">Asking price ($, blank: on request)</span>
              <input
                className={INPUT}
                inputMode="numeric"
                value={f.price_usd ?? ""}
                onChange={(e) => setF({ ...f, price_usd: num(e.target.value) })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted">Acres</span>
              <input
                className={INPUT}
                inputMode="decimal"
                value={f.acres ?? ""}
                onChange={(e) => setF({ ...f, acres: num(e.target.value) })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted">Place (nearest town, county)</span>
              <input
                className={INPUT}
                maxLength={120}
                value={f.place ?? ""}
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
            {editId && (
              <label className="space-y-1">
                <span className="text-muted">Status</span>
                <select
                  className={INPUT}
                  value={f.status}
                  onChange={(e) =>
                    setF({ ...f, status: e.target.value as MarketListingIn["status"] })
                  }
                >
                  {(Object.keys(STATUS_LABEL) as MarketListingIn["status"][]).map((k) => (
                    <option key={k} value={k}>
                      {STATUS_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="space-y-1">
              <span className="text-muted">Latitude</span>
              <input
                className={INPUT}
                inputMode="decimal"
                required
                value={f.lat || ""}
                onChange={(e) => setF({ ...f, lat: Number(e.target.value) || 0 })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted">Longitude</span>
              <input
                className={INPUT}
                inputMode="decimal"
                required
                value={f.lon || ""}
                onChange={(e) => setF({ ...f, lon: Number(e.target.value) || 0 })}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-muted">Description</span>
              {f.site_id && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    void draft();
                  }}
                  disabled={drafting}
                  className="text-xs underline disabled:opacity-60"
                  title="The local AI writes a first draft from the land report; every number comes from it"
                >
                  {drafting ? "Drafting (about 20 s)…" : "Draft it from the land report"}
                </button>
              )}
            </span>
            <textarea
              className={INPUT}
              rows={6}
              maxLength={5000}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </label>
          {draftNote && <p className="text-xs text-[#7a520a] dark:text-[#f0c27a]">{draftNote}</p>}
          <p className="text-xs text-muted">
            Describe the place, not who should buy it: the Fair Housing Act forbids ads that state a
            preference or limit by race, colour, religion, sex, disability, family status or
            national origin (42 U.S.C. 3604(c)).
          </p>
          {err && <p className="text-[#b5442f]">{err}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={BTN}>
              {busy ? "…" : editId ? "Save" : "Post the listing"}
            </button>
            <a href={editId ? `/listings/${editId}` : "/listings"} className={BTN2}>
              Cancel
            </a>
            {editId && (
              <button type="button" onClick={() => void remove()} className={`${BTN2} ml-auto`}>
                Remove
              </button>
            )}
          </div>
        </form>
      )}
    </MarketShell>
  );
}

/** A listing's photos: one large, the rest as thumbnails to pick. */
function Gallery({ ids, title }: { ids: string[]; title: string }) {
  const [at, setAt] = useState(0);
  const shown = ids[Math.min(at, ids.length - 1)];
  return (
    <div className="space-y-2">
      <img
        src={api.photoUrl(shown)}
        alt={`${title}, photo ${at + 1} of ${ids.length}`}
        className="max-h-[60vh] w-full rounded-lg bg-sheet object-contain"
      />
      {ids.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {ids.map((id, i) => (
            <button
              key={id}
              type="button"
              onClick={() => setAt(i)}
              aria-label={`Photo ${i + 1}`}
              className={`shrink-0 rounded border-2 ${i === at ? "border-contour" : "border-transparent"}`}
            >
              <img src={api.photoUrl(id, true)} alt="" className="h-16 w-24 rounded object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Add, remove and pick the cover of a listing's photos (the lister only). */
function PhotoManager({ lid }: { lid: string }) {
  const [photos, setPhotos] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api
      .listing(lid)
      .then((l) => setPhotos(l.photos ?? []))
      .catch(() => setPhotos([]));
  }, [lid]);
  const run = async (what: string, f: () => Promise<MarketListing>) => {
    setBusy(what);
    setErr(null);
    try {
      setPhotos((await f()).photos);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const add = async (files: FileList) => {
    for (const f of Array.from(files)) {
      await run(`Adding ${f.name}…`, () => api.addListingPhoto(lid, f));
    }
  };
  if (photos === null) return null;
  return (
    <section className="space-y-2 rounded-xl border border-rule bg-card p-4 text-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="font-mono text-[11px] tracking-widest text-muted uppercase">
          Photos ({photos.length} of 12)
        </h2>
        <button
          type="button"
          disabled={!!busy || photos.length >= 12}
          onClick={() => file.current?.click()}
          className={BTN2}
        >
          Add photos
        </button>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {photos.map((id, i) => (
            <figure key={id} className="space-y-1">
              <img
                src={api.photoUrl(id, true)}
                alt=""
                className="aspect-[3/2] w-full rounded object-cover"
              />
              <figcaption className="flex justify-between text-xs">
                {i === 0 ? (
                  <span className="text-muted">Cover</span>
                ) : (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      void run("Setting the cover…", () => api.coverListingPhoto(lid, id))
                    }
                    className="underline"
                  >
                    Make cover
                  </button>
                )}
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void run("Removing…", () => api.removeListingPhoto(lid, id))}
                  className="underline"
                >
                  Remove
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {busy && <p className="text-muted">{busy}</p>}
      {err && <p className="text-[#b5442f]">{err}</p>}
      <p className="text-xs text-muted">
        Photos are re-saved without their hidden data (a phone photo&apos;s GPS position, camera and
        time), so they don&apos;t give away where you are. Post only photos you took or have the
        right to use.
      </p>
    </section>
  );
}
