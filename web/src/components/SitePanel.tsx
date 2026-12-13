import { useState } from "react";
import { apiUrl } from "../api/client";
import { useActiveSite, useSiteStore } from "../store/site";
import { confirmLeaveLayout } from "../store/layout";
import { BriefPanel } from "./BriefPanel";
import { BTN, BTN_DANGER, BTN_PRIMARY } from "./buttons";
import { ListingSection } from "./ListingSection";
import { ParcelSection } from "./ParcelSection";

/** Saved sites, plus save / rename / scan / open-3D / delete for the one being viewed. */
export function SiteList() {
  const sites = useSiteStore((s) => s.sites);
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const selectSite = useSiteStore((s) => s.selectSite);
  const [open, setOpen] = useState(true);
  // Phones: opening a site folds the list away so its card shows in the sheet's first screen.
  const [seen, setSeen] = useState(activeSiteId);
  if (seen !== activeSiteId) {
    setSeen(activeSiteId);
    if (activeSiteId && window.matchMedia("(max-width: 767.98px)").matches) setOpen(false);
  }

  return (
    <div className="border-b border-rule">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-5 py-2.5 font-mono text-[11px] tracking-widest text-muted uppercase hover:bg-card/60 pointer-coarse:min-h-11"
        aria-expanded={open}
      >
        <span>Saved sites · {sites.length}</span>
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {open && (
        <ul className="max-h-48 overflow-y-auto pb-2">
          {sites.length === 0 && (
            <li className="px-5 pb-1 text-xs text-muted">
              None yet. Click the map, then save the point as a site.
            </li>
          )}
          {sites.map((site) => (
            <li key={site.id}>
              <button
                type="button"
                onClick={() =>
                  (site.id === activeSiteId || confirmLeaveLayout()) && selectSite(site.id)
                }
                aria-current={site.id === activeSiteId ? "true" : undefined}
                className={`flex w-full items-baseline justify-between gap-3 px-5 py-1.5 text-left text-sm hover:bg-card/70 pointer-coarse:min-h-11 pointer-coarse:items-center ${
                  site.id === activeSiteId ? "bg-contour-soft font-medium" : ""
                }`}
              >
                <span className="truncate">{site.name}</span>
                <span className="shrink-0 text-[11px] text-muted">
                  {site.parcel &&
                    `${site.parcel.acres < 10 ? site.parcel.acres.toFixed(1) : Math.round(site.parcel.acres)} ac · `}
                  {site.splat_url ? "3D scan" : "no scan"}
                </span>
              </button>
            </li>
          ))}
          {sites.length >= 2 && (
            <li className="px-5 pt-1">
              <a
                href={`/compare?sites=${sites.map((s) => s.id).join(",")}`}
                className="inline-block py-1 text-xs text-contour underline pointer-coarse:py-3"
              >
                Compare all {sites.length} side by side →
              </a>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export function SiteActions({
  onOpen3D,
  suggestedName,
}: {
  onOpen3D: () => void;
  /** A name to start from (the address searched for); the parent keys this by point. */
  suggestedName?: string | null;
}) {
  const target = useSiteStore((s) => s.target);
  const site = useActiveSite();
  const splats = useSiteStore((s) => s.splats);
  const saveSite = useSiteStore((s) => s.saveSite);
  const updateSite = useSiteStore((s) => s.updateSite);
  const deleteSite = useSiteStore((s) => s.deleteSite);
  const [name, setName] = useState(suggestedName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [briefOpen, setBriefOpen] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!target) return null;

  if (!site) {
    return (
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const label = name.trim() || `Site at ${target.lat.toFixed(3)}, ${target.lon.toFixed(3)}`;
          run(async () => {
            await saveSite(label);
            setName("");
          });
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name this site"
          aria-label="Site name"
          maxLength={120}
          className="min-w-0 flex-1 rounded border border-rule bg-card px-2 py-1 text-sm pointer-coarse:min-h-11"
        />
        <button type="submit" disabled={busy} className={BTN_PRIMARY}>
          Save site
        </button>
        {error && <p className="basis-full text-xs text-red-700">{error}</p>}
      </form>
    );
  }

  const known = splats.some((s) => s.url === site.splat_url);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onOpen3D}
          className={BTN_PRIMARY}
          title="The real land in 3D, with the parcel's boundary and trees"
        >
          Open 3D
        </button>
        <a
          href={`/report/${site.id}`}
          className={BTN}
          title="A printable report: the buyer's summary, data with sources, fit checks, and what to verify"
        >
          Land report
        </a>
        <a
          href={`/listings/new?site=${encodeURIComponent(site.id)}`}
          className={BTN}
          title="Post this place on Havenland's listings, linked to its land report"
        >
          List for sale
        </a>
        <a
          href={`/projects/new?site=${encodeURIComponent(site.id)}`}
          className={BTN}
          title="Post this plan for licensed builders to bid on"
        >
          Ask for bids
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const next = window.prompt("Rename site", site.name)?.trim();
            if (next && next !== site.name) run(() => updateSite(site.id, { name: next }));
          }}
          className={BTN}
        >
          Rename
        </button>
      </div>
      <ListingSection key={`listing-${site.id}`} site={site} />
      <ParcelSection key={site.id} site={site} />
      {/* Builder tools, folded away so a buyer's first screen is the land itself. */}
      <details className="group rounded-lg border border-rule bg-card/40">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 font-mono text-[11px] tracking-widest text-muted uppercase hover:text-ink pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
          <span>Design tools</span>
          <span className="flex items-center gap-2 font-sans text-[11px] tracking-normal normal-case">
            3D scan · permit packet · site brief
            <span aria-hidden className="transition-transform group-open:rotate-45">
              +
            </span>
          </span>
        </summary>
        <div className="space-y-2 border-t border-rule px-3 py-2.5">
          <label className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted">3D scan</span>
            <select
              value={site.splat_url ?? ""}
              disabled={busy}
              onChange={(e) =>
                run(() => updateSite(site.id, { splat_url: e.target.value || null }))
              }
              className="min-w-0 flex-1 rounded border border-rule bg-card px-2 py-1 pointer-coarse:min-h-11"
              title={
                site.splat_url ? `Attached: ${apiUrl(site.splat_url)}` : "No scan attached yet"
              }
            >
              <option value="">None yet</option>
              {!known && site.splat_url && <option value={site.splat_url}>{site.splat_url}</option>}
              {splats.map((s) => (
                <option key={s.name} value={s.url}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {import.meta.env.DEV && splats.length === 0 && (
            <p className="text-xs text-muted">
              Put a .spz/.ply in data/splats/ to attach it (see pipeline/README.md).
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <a
              href={`/packet/${site.id}`}
              className={BTN}
              title="A permit-prep drawing set for a licensed professional: site plan, floor plans, door/window/room schedules, site conditions"
            >
              Permit packet
            </a>
            <button
              type="button"
              onClick={() => setBriefOpen(true)}
              className={BTN}
              title="A plain-English summary written by a local Ollama model"
            >
              Site brief
            </button>
          </div>
        </div>
      </details>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Delete "${site.name}" and its layout? This can't be undone.`)) {
              run(() => deleteSite(site.id));
            }
          }}
          className={BTN_DANGER}
        >
          Delete site
        </button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
      {briefOpen && <BriefPanel siteId={site.id} onClose={() => setBriefOpen(false)} />}
    </div>
  );
}
