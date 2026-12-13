import { useEffect, useRef, useState } from "react";
import { useAccountStore } from "../store/account";
import { mapHandle } from "./mapHandle";

/** The header's account control: Sign in, or the person's name with a small menu. */
export function AccountButton() {
  const { user, loaded, load, signOut, saveSettings } = useAccountStore();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  const homeHere = () => {
    const map = mapHandle();
    if (!map) return setNote("Open the Map tab first.");
    const c = map.getCenter();
    void saveSettings({ home: [c.lat, c.lng, Math.round(map.getZoom() * 10) / 10] }).then(() =>
      setNote("The map will open here."),
    );
  };
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="rounded-lg border border-rule bg-card px-2.5 py-1 text-sm hover:bg-paper"
        aria-expanded={open}
      >
        {user ? user.name : "Sign in"}
      </button>
      {open && (
        <div className="absolute top-full right-0 z-40 mt-1 w-60 rounded-lg border border-rule bg-card p-1 text-sm shadow-lg">
          {user && <div className="px-2.5 py-1.5 text-xs text-muted">{user.email}</div>}
          <a href="/settings" className="block rounded px-2.5 py-1.5 hover:bg-paper">
            {user ? "Settings" : "Sign in or create an account"}
          </a>
          {!user && (
            <a href="/settings" className="block rounded px-2.5 py-1.5 hover:bg-paper">
              Settings
            </a>
          )}
          <button type="button" onClick={homeHere} className="block w-full rounded px-2.5 py-1.5 text-left hover:bg-paper">
            Open the map here next time
          </button>
          {user && (
            <button type="button" onClick={() => void signOut().then(() => setOpen(false))} className="block w-full rounded px-2.5 py-1.5 text-left hover:bg-paper">
              Sign out
            </button>
          )}
          {note && <div className="px-2.5 py-1 text-xs text-muted">{note}</div>}
        </div>
      )}
    </div>
  );
} // prettier-ignore
