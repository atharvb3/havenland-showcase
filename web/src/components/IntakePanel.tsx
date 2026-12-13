import { useRef, useState } from "react";
import { api } from "../api/client";
import { alsoIn, searchMiss } from "../parcel/searchMessage";
import type { Intake, ParcelRecord } from "../api/types";
import { useIntakeStore } from "../store/intake";
import { useParcelStore } from "../store/parcel";

/**
 * Bring in a listing or a land document: paste the listing page's text (copied from any listing
 * site), or upload a PDF (deed, plat notes, flyer, tax bill). Havenland reads out parcel
 * numbers, addresses, acres, price and the legal description, each shown with the words around
 * it, and turns them into the app's own lookups: find the parcel by number, search the address,
 * plot the legal description, keep the price and acres for the listing check. Nothing is
 * fetched from listing sites.
 */
export function IntakePanel({
  onFound,
  onPlace,
}: {
  onFound: (lat: number, lon: number, record: ParcelRecord) => void;
  onPlace: (lat: number, lon: number, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [got, setGot] = useState<Intake | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const setLegal = useIntakeStore((s) => s.setLegal);
  const setListing = useIntakeStore((s) => s.setListing);

  const read = async (go: () => Promise<Intake>) => {
    setBusy("Reading… (a scanned page takes about half a minute on the local AI)");
    setMsg(null);
    try {
      const r = await go();
      setGot(r);
      if (r.legal_description) setLegal(r.legal_description);
      const price = r.prices[0] ? Number(r.prices[0].value) : null;
      const acres = r.acres[0] ? Number(r.acres[0].value) : null;
      if (price != null || acres != null || url.trim())
        setListing({ url: url.trim() || null, price, acres });
    } catch (err) {
      setMsg(`Couldn't read it: ${String((err as { detail?: unknown }).detail ?? err)}`);
    } finally {
      setBusy(null);
    }
  };

  const findNumber = async (number: string) => {
    if (!got?.state) return setMsg("No state found in the text: use Search by parcel number.");
    setBusy(`Looking for ${number}…`);
    try {
      const r = await api.parcelByNumber(got.state, number, got.county ?? undefined);
      if (r.record && r.lat != null && r.lon != null) {
        useParcelStore.getState().setPreview(r.record.ring);
        onFound(r.lat, r.lon, r.record);
        setMsg(
          `Found ${r.record.parcel_id}${r.record.county ? `, ${r.record.county} County` : ""} (${r.record.source}). Save the site to keep it.${alsoIn(r, got.county)}`,
        );
      } else setMsg(searchMiss(r, got.state, number, got.county));
    } catch (err) {
      setMsg(`Couldn't search: ${String((err as { detail?: unknown }).detail ?? err)}`);
    } finally {
      setBusy(null);
    }
  };

  const findAddress = async (address: string) => {
    setBusy(`Searching ${address}…`);
    try {
      const r = await api.geocode(address);
      const p = r.places[0];
      if (p) onPlace(p.lat, p.lon, address);
      else setMsg(`${address} wasn't found.`);
    } catch (err) {
      setMsg(`Couldn't search: ${String((err as { detail?: unknown }).detail ?? err)}`);
    } finally {
      setBusy(null);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1.5 ml-1.5 rounded-lg border border-rule bg-card/95 px-2.5 py-1 text-xs shadow-sm backdrop-blur hover:bg-card"
      >
        From a listing or document
      </button>
    );
  }
  const row = (label: string, items: { value: string; context: string }[], act?: (v: string) => void, actLabel?: string) =>
    items.length > 0 && (
      <div>
        <div className="text-muted">{label}</div>
        <ul className="space-y-1">
          {items.map((f, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="flex-1">
                <b className="font-mono">{f.value}</b>
                <span className="block text-[11px] text-muted">{f.context}</span>
              </span>
              {act && (
                <button type="button" onClick={() => void act(f.value)} disabled={!!busy} className="shrink-0 rounded border border-rule px-1.5 py-0.5 hover:bg-sheet">
                  {actLabel}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    ); // prettier-ignore

  return (
    <div className="mt-1.5 max-h-[70vh] w-96 space-y-2 overflow-y-auto rounded-xl border border-rule bg-card/95 p-2.5 text-xs shadow-md backdrop-blur">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">From a listing or document</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-muted"
          aria-label="Close"
        >
          ✕
        </button>
      </div>
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Listing link (optional: kept with the listing details)"
        className="w-full rounded border border-rule bg-paper px-1.5 py-1"
      />
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder="Paste the listing's text (select all on the listing page, copy, paste here), or an email or tax bill"
        className="w-full rounded border border-rule bg-paper p-1.5"
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!!busy || !text.trim()}
          onClick={() => void read(() => api.intakeText(text))}
          className="rounded bg-contour px-2 py-1 text-on-contour disabled:opacity-60"
        >
          Read the text
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => fileRef.current?.click()}
          className="rounded border border-rule px-2 py-1 hover:bg-sheet"
        >
          Upload a PDF or photo
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/tiff"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            void read(() =>
              file.type.startsWith("image/") ? api.intakeImage(file) : api.intakePdf(file),
            );
          }}
        />
      </div>
      {busy && <p className="text-muted">{busy}</p>}
      {msg && <p className="text-muted">{msg}</p>}
      {got && (
        <div className="space-y-2 border-t border-rule pt-2">
          {got.note && <p className="text-[#9a6a10]">{got.note}</p>}
          {got.scan_text && (
            <details className="text-[11px]">
              <summary className="cursor-pointer text-muted">
                What the vision model read (compare it with the document)
              </summary>
              <pre className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap">
                {got.scan_text}
              </pre>
            </details>
          )}
          <p className="text-muted">
            {got.pages != null && `${got.pages} page${got.pages === 1 ? "" : "s"} · `}
            {got.county ? `${got.county} County` : "County not found"}
            {got.state ? `, ${got.state}` : ", state not found"}
          </p>
          {row("Parcel numbers", got.parcel_numbers, findNumber, "Find parcel")}
          {row("Addresses", got.addresses, findAddress, "Search")}
          {row("Acres", got.acres)}
          {row(
            "Prices",
            got.prices.map((p) => ({ ...p, value: `$${Number(p.value).toLocaleString("en-US")}` })),
          )}
          {row("Township, range, section", got.plss)}
          {got.legal_description && (
            <div>
              <div className="text-muted">
                Legal description ({got.calls} call{got.calls === 1 ? "" : "s"})
              </div>
              <p className="max-h-24 overflow-y-auto font-mono text-[11px]">
                {got.legal_description}
              </p>
              <p className="text-[11px] text-muted">
                Kept for the deed plotter: on the saved site, Parcel → From the deed starts with it.
              </p>
            </div>
          )}
          {(got.prices.length > 0 || got.acres.length > 0) && (
            <p className="text-[11px] text-muted">
              The first price and acres are kept for the site&apos;s listing details, to check
              against the county&apos;s acres.
            </p>
          )}
          {!got.parcel_numbers.length && !got.addresses.length && !got.legal_description && (
            <p className="text-muted">
              No parcel number, address or legal description found. Check the text, or search the
              place by name.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
