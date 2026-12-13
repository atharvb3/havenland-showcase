import { useIntakeStore } from "../store/intake";
import { useState } from "react";
import type { Site } from "../api/types";
import { useSiteStore } from "../store/site";
import { listingNoteOk, usSpelling } from "../report/summary";
import { BTN, BTN_DANGER, BTN_PRIMARY, BTN_QUIET } from "./buttons";

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** What the land listing says (price, acres, link), checked against the county's records. */
export function ListingSection({ site }: { site: Site }) {
  const updateSite = useSiteStore((s) => s.updateSite);
  const l = site.listing;
  const check = site.listing_check;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ url: "", price: "", acres: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = () => {
    // Empty details start from the listing or document just read, if any.
    const read = l ? null : useIntakeStore.getState().listing;
    setForm({
      url: l?.url ?? read?.url ?? "",
      price:
        l?.price_usd != null ? String(l.price_usd) : read?.price != null ? String(read.price) : "",
      acres: l?.acres != null ? String(l.acres) : read?.acres != null ? String(read.acres) : "",
    });
    setError(null);
    setEditing(true);
  };
  const num = (v: string) => {
    const n = Number(v.replace(/[$,\s]/g, ""));
    return v.trim() === "" ? null : Number.isFinite(n) ? n : NaN;
  };
  const save = async (clear = false) => {
    const price = num(form.price);
    const acres = num(form.acres);
    if (!clear && (Number.isNaN(price) || Number.isNaN(acres))) {
      return setError("Price and acres take numbers, like 549995 and 21.7.");
    }
    const url = form.url.trim();
    if (!clear && url && !/^https?:\/\//.test(url)) {
      return setError("The link should start with https://");
    }
    setBusy(true);
    setError(null);
    try {
      await updateSite(site.id, {
        listing: clear ? null : { url: url || null, price_usd: price, acres },
      });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const input = "w-full rounded border border-rule bg-card px-2 py-1 text-sm";
  return (
    <div className="rounded-lg border border-rule bg-card/70 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[11px] tracking-widest text-muted uppercase">Listing</span>
        {l && !editing && (
          <span className="text-[11px] text-muted">as entered {l.entered_at.slice(0, 10)}</span>
        )}
      </div>
      {editing ? (
        <form
          className="mt-1.5 space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="block text-xs text-muted">
            Link to the listing
            <input
              className={input}
              type="url"
              placeholder="https://"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
          </label>
          <div className="flex gap-2">
            <label className="block flex-1 text-xs text-muted">
              Asking price ($)
              <input
                className={input}
                inputMode="decimal"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </label>
            <label className="block flex-1 text-xs text-muted">
              Acres (as listed)
              <input
                className={input}
                inputMode="decimal"
                value={form.acres}
                onChange={(e) => setForm({ ...form, acres: e.target.value })}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <button type="submit" disabled={busy} className={BTN_PRIMARY}>
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)} className={BTN_QUIET}>
              Cancel
            </button>
            {l && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(true)}
                className={`ml-auto ${BTN_DANGER}`}
              >
                Remove
              </button>
            )}
          </div>
        </form>
      ) : l ? (
        <div className="mt-1 text-sm">
          <p className="tabular-nums">
            {l.price_usd != null ? usd(l.price_usd) : "Price not entered"}
            {" · "}
            {l.acres != null ? `${l.acres} acres` : "acres not entered"}
            {check?.price_per_acre != null && (
              <span className="text-muted"> · {usd(check.price_per_acre)}/acre listed</span>
            )}
          </p>
          {check?.price_per_mapped_acre != null && (
            <p className="text-xs text-muted tabular-nums">
              {usd(check.price_per_mapped_acre)}/acre of the boundary's measured area
            </p>
          )}
          {check?.notes.map((n) => (
            <p
              key={n}
              className={`mt-1 text-xs ${listingNoteOk(n) ? "text-contour" : "text-brass"}`}
            >
              {listingNoteOk(n) ? "✓ " : "! "}
              {usSpelling(n)}
            </p>
          ))}
          <div className="mt-1.5 flex gap-3 text-xs">
            {l.url && (
              <a href={l.url} target="_blank" rel="noreferrer noopener" className="underline">
                Open the listing ↗
              </a>
            )}
            <button type="button" onClick={open} className="text-muted underline hover:text-ink">
              Edit
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1 text-xs text-muted">
          <p>Copy the asking price and acres from the listing to check them against the county.</p>
          <button type="button" onClick={open} className={`mt-1.5 ${BTN}`}>
            + Add listing details
          </button>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
