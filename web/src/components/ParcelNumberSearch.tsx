import { useState } from "react";
import { api } from "../api/client";
import { alsoIn, searchMiss } from "../parcel/searchMessage";
import type { ParcelRecord } from "../api/types";
import { useParcelStore } from "../store/parcel";
import { useAccountStore } from "../store/account";

const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );

/**
 * Find a parcel by its number (APN, PIN, tax ID): the state, optionally the county, and the
 * number as the deed, tax bill or listing writes it. Found, the map flies there, the site card
 * opens on it and its outline shows; "Look up parcel" then takes it as the boundary.
 */
export function ParcelNumberSearch({
  onFound,
}: {
  onFound: (lat: number, lon: number, record: ParcelRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  // The settings' state until one is picked here (the account loads after this mounts).
  const fromSettings = useAccountStore((s) => s.settings.default_state) ?? "AZ";
  const [picked, setState] = useState<string | null>(null);
  const state = picked ?? fromSettings;
  const [county, setCounty] = useState("");
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const find = async () => {
    if (number.trim().length < 3) return setMsg("Type the parcel number.");
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.parcelByNumber(state, number.trim(), county.trim() || undefined);
      if (r.record && r.lat != null && r.lon != null) {
        useParcelStore.getState().setPreview(r.record.ring);
        onFound(r.lat, r.lon, r.record);
        setMsg(
          `Found ${r.record.parcel_id ?? "it"}${r.record.county ? `, ${r.record.county} County` : ""} (${r.record.source}).${alsoIn(r, county.trim() || null)}`,
        );
      } else {
        setMsg(searchMiss(r, state, number.trim(), county.trim() || null));
      }
    } catch (err) {
      setMsg(`Couldn't search: ${String((err as { detail?: unknown }).detail ?? err)}`);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1.5 rounded-lg border border-rule bg-card/95 px-2.5 py-1 text-xs shadow-sm backdrop-blur hover:bg-card"
      >
        Search by parcel number
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void find();
      }}
      className="mt-1.5 w-80 space-y-1.5 rounded-xl border border-rule bg-card/95 p-2.5 text-xs shadow-md backdrop-blur"
    >
      <div className="flex items-baseline justify-between">
        <span className="font-medium">Parcel number</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-muted"
          aria-label="Close"
        >
          ✕
        </button>
      </div>
      <div className="flex gap-1.5">
        <select
          value={state}
          onChange={(e) => setState(e.target.value)}
          className="rounded border border-rule bg-paper px-1 py-1"
          aria-label="State"
        >
          {STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          value={county}
          onChange={(e) => setCounty(e.target.value)}
          placeholder="County (optional)"
          className="w-28 rounded border border-rule bg-paper px-1.5 py-1"
        />
        <input
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="e.g. 100-17-015G"
          className="min-w-0 flex-1 rounded border border-rule bg-paper px-1.5 py-1 font-mono"
          aria-label="Parcel number"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded bg-contour px-2 py-1 text-on-contour disabled:opacity-60"
      >
        {busy ? "Searching the county's records…" : "Find the parcel"}
      </button>
      {msg && <p className="leading-snug text-muted">{msg}</p>}
      <p className="text-[11px] leading-snug text-muted">
        From the same public county and state parcel layers as Look up parcel. The number as the tax
        bill or deed writes it; dashes and spaces don&apos;t matter.
      </p>
    </form>
  );
}
