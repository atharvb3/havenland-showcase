import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ForSale, LandSales, ParcelRecord, SalePage } from "../api/types";
import { useParcelStore } from "../store/parcel";

type Tab = "ar" | "blm" | "pages";
const money = (v: number | null) =>
  v == null
    ? "—"
    : `$${v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Public land for sale, from the government sources that publish it in a form Havenland can
 * read (Arkansas's state land sales, BLM's competitive sales), and a directory of official sale
 * pages to link to. Prices and acres as each source publishes them, with when they were read.
 * Listings from commercial sites stay on those sites: paste their text under "From a listing".
 */
export function LandForSalePanel({
  onClose,
  onFound,
}: {
  onClose: () => void;
  onFound: (lat: number, lon: number, record: ParcelRecord) => void;
}) {
  const [tab, setTab] = useState<Tab>("ar");
  const [county, setCounty] = useState("Baxter");
  const [bigOnly, setBigOnly] = useState(true);
  const [ar, setAr] = useState<LandSales | "loading" | string | null>("loading");
  const [blm, setBlm] = useState<LandSales | "loading" | string | null>(null);
  const [pages, setPages] = useState<SalePage[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAr = (c: string) => {
    setAr("loading");
    api
      .landSalesArkansas(c.trim() || undefined)
      .then(setAr)
      .catch((e) => setAr(`Couldn't read the list: ${String(e?.detail ?? e)}`));
  };
  // The first tab's list starts loading as the panel opens (its state starts as "loading").
  useEffect(() => {
    api
      .landSalesArkansas("Baxter")
      .then(setAr)
      .catch((e) => setAr(`Couldn't read the list: ${String(e?.detail ?? e)}`));
  }, []);
  const pick = (t: Tab) => {
    setTab(t);
    if (t === "blm" && blm === null) {
      setBlm("loading");
      api
        .landSalesBlm()
        .then(setBlm)
        .catch((e) => setBlm(`Couldn't read the notices: ${String(e?.detail ?? e)}`));
    }
    if (t === "pages" && pages === null) void api.landSalesDirectory().then(setPages);
  };

  const show = async (item: ForSale) => {
    if (!item.parcel_number) return;
    setMsg(`Finding ${item.parcel_number}…`);
    try {
      const r = await api.parcelByNumber(item.state, item.parcel_number, item.county ?? undefined);
      if (r.record && r.lat != null && r.lon != null) {
        useParcelStore.getState().setPreview(r.record.ring);
        onFound(r.lat, r.lon, r.record);
        setMsg(`${item.parcel_number}: ${r.record.acres_mapped} acres mapped (${r.record.source}).`);
      } else setMsg(`${item.parcel_number} isn't in the state's parcel layer.`);
    } catch (e) {
      setMsg(`Couldn't search: ${String((e as { detail?: unknown }).detail ?? e)}`);
    }
  };

  const arItems =
    ar && typeof ar === "object"
      ? ar.items
          .filter((i) => !bigOnly || i.acres == null || i.acres >= 1)
          .sort((a, b) => (b.acres ?? -1) - (a.acres ?? -1))
      : [];

  return (
    <div className="flex max-h-full w-96 flex-col overflow-hidden rounded-xl border border-rule bg-card/95 text-sm shadow-md backdrop-blur">
      <div className="flex items-center justify-between border-b border-rule px-3 py-2">
        <span className="font-serif text-base">Land for sale</span>
        <button type="button" onClick={onClose} className="text-muted" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="flex gap-1 border-b border-rule px-3 py-1.5 text-xs">
        {(
          [
            ["ar", "Arkansas state land"],
            ["blm", "BLM sales"],
            ["pages", "Official sale pages"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => pick(id)}
            className={`rounded px-2 py-0.5 ${tab === id ? "bg-contour text-on-contour" : "hover:bg-sheet"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-2 overflow-y-auto px-3 py-2 text-xs">
        {msg && <p className="text-muted">{msg}</p>}
        {tab === "ar" && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadAr(county);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                placeholder="County (blank: statewide)"
                className="min-w-0 flex-1 rounded border border-rule bg-paper px-1.5 py-1"
              />
              <button type="submit" className="rounded border border-rule px-2 py-1 hover:bg-sheet">
                Show
              </button>
            </form>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={bigOnly} onChange={(e) => setBigOnly(e.target.checked)} />
              1 acre or more (or acres not given)
            </label>
            {ar === "loading" && <p className="text-muted">Reading the state&apos;s list…</p>}
            {typeof ar === "string" && ar !== "loading" && <p className="text-[#b5442f]">{ar}</p>}
            {ar && typeof ar === "object" && (
              <>
                <p className="text-muted">
                  {arItems.length} of {ar.items.length} parcels · {ar.source}, read{" "}
                  {ar.retrieved_at.slice(0, 10)}. {ar.note}
                </p>
                <ul className="space-y-1.5">
                  {arItems.slice(0, 150).map((i) => (
                    <li key={i.parcel_number} className="rounded border border-rule p-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <b className="font-mono">{i.parcel_number}</b>
                        <span className="tabular-nums">{money(i.price)}</span>
                      </div>
                      <div className="text-muted">
                        {i.county} County · {i.acres != null ? `${i.acres} ac` : "acres not given"}
                        {i.plss && ` · ${i.plss}`}
                        {i.bids ? ` · ${i.bids} bid${i.bids === 1 ? "" : "s"}, now ${money(i.current_bid)}` : ""}
                        {i.ends && ` · ends ${i.ends.slice(0, 10)}`}
                      </div>
                      <div className="mt-1 flex gap-2">
                        <button type="button" onClick={() => void show(i)} className="rounded border border-rule px-1.5 py-0.5 hover:bg-sheet">
                          Show on map
                        </button>
                        <a href={i.url} target="_blank" rel="noreferrer" className="rounded border border-rule px-1.5 py-0.5 hover:bg-sheet">
                          Official sale site
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-muted">
                  Tax-sale land: have the title checked by a title company or attorney before you
                  bid. Search the parcel number on the official site to bid.
                </p>
              </>
            )}
          </>
        )}
        {tab === "blm" && (
          <>
            {blm === "loading" && <p className="text-muted">Reading the Federal Register…</p>}
            {typeof blm === "string" && blm !== "loading" && <p className="text-[#b5442f]">{blm}</p>}
            {blm && typeof blm === "object" && (
              <>
                <p className="text-muted">
                  {blm.items.length} notice{blm.items.length === 1 ? "" : "s"} · {blm.source}, read{" "}
                  {blm.retrieved_at.slice(0, 10)}. {blm.note}
                </p>
                <ul className="space-y-1.5">
                  {blm.items.map((i) => (
                    <li key={i.url} className="rounded border border-rule p-1.5">
                      <a href={i.url} target="_blank" rel="noreferrer" className="underline">
                        {i.title}
                      </a>
                      <div className="text-muted">{i.note}</div>
                    </li>
                  ))}
                </ul>
                {blm.items.length === 0 && (
                  <p className="text-muted">
                    No competitive BLM sale notices in the latest hundred: most recent notices are
                    direct sales to a named buyer.
                  </p>
                )}
              </>
            )}
          </>
        )}
        {tab === "pages" && pages && (
          <ul className="space-y-1.5">
            {pages.map((p) => (
              <li key={p.url} className="rounded border border-rule p-1.5">
                <a href={p.url} target="_blank" rel="noreferrer" className="font-medium underline">
                  {p.name}
                </a>
                <div className="text-muted">
                  {p.covers} · {p.what} · {p.format} · checked {p.checked}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-rule pt-2 text-[11px] text-muted">
          Commercial listings (Zillow, Land.com, brokers) stay on their sites: copy a listing&apos;s
          text into &ldquo;From a listing or document&rdquo; to bring it in.
        </p>
      </div>
    </div>
  );
} // prettier-ignore
