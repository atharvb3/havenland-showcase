import { useRef, useState } from "react";
import type { Site } from "../api/types";
import { api } from "../api/client";
import { useIntakeStore } from "../store/intake";
import { useParcelStore } from "../store/parcel";
import { usePlatStore } from "../store/plat";
import { SNAP_M, snapToCorner } from "../parcel/georef";
import { BTN, BTN_PRIMARY, BTN_QUIET } from "./buttons";

const FT = 0.3048;
const ft = (m: number) => `${(m / FT).toFixed(m / FT < 10 ? 1 : 0)} ft`;

/**
 * Lay a scanned plat over the map: load the image, click a point on it, then the same point
 * on the map (a section corner, a road crossing, a found pin); two matches place it, more show
 * how well it agrees. Then trace the boundary over it. The image stays in this browser.
 */
export function PlatPanel({ site, onClose }: { site: Site; onClose: () => void }) {
  const plat = usePlatStore();
  const picking = useParcelStore((s) => s.picking !== null);
  const pickOnMap = useParcelStore((s) => s.pickOnMap);
  const startDraw = useParcelStore((s) => s.start);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  // Take a click near a corner of the saved boundary as that corner (county lines can be off:
  // turn it off to click the plat's own corner).
  const [snap, setSnap] = useState(true);
  const corners = snap ? (site.boundary ?? []) : [];
  const readText = async () => {
    if (!plat.image) return;
    setReading("Reading the plat's text on the local AI (about half a minute)…");
    try {
      const blob = await (await fetch(plat.image.url)).blob();
      const got = await api.intakeImage(blob);
      if (got.legal_description) useIntakeStore.getState().setLegal(got.legal_description);
      const found = [
        got.parcel_numbers.length
          ? `parcel ${got.parcel_numbers.map((p) => p.value).join(", ")}`
          : null,
        got.acres.length ? `${got.acres[0].value} acres` : null,
        got.plss.length ? got.plss[0].value : null,
      ].filter(Boolean);
      setReading(
        (got.calls
          ? `Read ${got.calls} bearing-and-distance call${got.calls === 1 ? "" : "s"}: From the deed now starts with them (check each against the plat before you plot). `
          : "No bearing-and-distance calls read. ") +
          (found.length ? `Also read: ${found.join("; ")}.` : "") +
          (got.note && !got.scanned_pages?.length ? ` ${got.note}` : ""),
      );
    } catch (e) {
      setReading(`Couldn't read the plat (${String((e as { detail?: unknown }).detail ?? e)}).`);
    }
  };
  const waiting = plat.matches.findIndex((m) => m.at === null);

  const load = (file: File) => {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError(
        "Load the plat as an image (PNG or JPEG). For a PDF, export or screenshot the page first.",
      );
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      plat.load({ url, name: file.name, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("That image couldn't be read.");
    };
    img.src = url;
  };

  const clickImage = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!plat.image || waiting >= 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * plat.image.width;
    const y = ((e.clientY - box.top) / box.height) * plat.image.height;
    const i = plat.matches.length;
    plat.addPixel([x, y]);
    pickOnMap((p) => {
      const s = snapToCorner(p, corners);
      usePlatStore.getState().setMapPoint(i, s.at, s.corner !== null);
    });
  };

  const fit = plat.fit;
  return (
    <div className="mt-2 space-y-2 rounded border border-rule bg-card/60 p-2.5 text-xs">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">Lay a plat over the map</span>
        <button type="button" onClick={onClose} className="text-muted" aria-label="Close">
          ✕
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) load(f);
        }}
      />
      {!plat.image ? (
        <>
          <p className="text-muted">
            A recorded plat, a survey or a subdivision map as an image. It stays in this browser:
            nothing is uploaded.
          </p>
          <button type="button" onClick={() => fileRef.current?.click()} className={BTN}>
            Choose an image
          </button>
        </>
      ) : (
        <>
          <p className="text-muted">
            {waiting >= 0
              ? `Now click point ${waiting + 1} on the map.`
              : "Click a point you can find on both (a section corner, a road crossing, a pin) on the image, then on the map."}
          </p>
          {!!site.boundary?.length && (
            <label
              className="flex items-center gap-1.5 text-muted"
              title="County parcel lines can be off by several feet: turn this off to click the plat's corner where you see it"
            >
              <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
              Take a map click within {Math.round(SNAP_M / FT)} ft of a boundary corner as that
              corner
            </label>
          )}
          <div className="relative">
            <img
              src={plat.image.url}
              alt={plat.image.name}
              onClick={clickImage}
              className={`w-full rounded border border-rule ${waiting >= 0 ? "" : "cursor-crosshair"}`}
            />
            {plat.matches.map((m, i) => (
              <span
                key={i}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#B4532A] px-1 text-[10px] font-bold text-white"
                style={{
                  left: `${(m.px[0] / plat.image!.width) * 100}%`,
                  top: `${(m.px[1] / plat.image!.height) * 100}%`,
                }}
              >
                {i + 1}
              </span>
            ))}
          </div>
          {plat.matches.length > 0 && (
            <ol className="space-y-0.5 font-mono text-[11px] tabular-nums">
              {plat.matches.map((m, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="flex-1">
                    {i + 1}.{" "}
                    {m.at
                      ? `${m.at[1].toFixed(6)}°, ${m.at[0].toFixed(6)}°${m.corner ? " (parcel corner)" : ""}${
                          fit && fit.rms != null
                            ? ` · misses by ${ft(fit.misses[plat.matches.slice(0, i).filter((x) => x.at).length] ?? 0)}`
                            : ""
                        }`
                      : "waiting for the map…"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (m.at === null && picking) pickOnMap(null);
                      plat.remove(i);
                    }}
                    className="text-muted"
                    aria-label={`Remove match ${i + 1}`}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ol>
          )}
          {fit && (
            <p className={fit.rms != null && fit.rms > 3 ? "text-[#9a6a10]" : ""}>
              Placed by{" "}
              {fit.kind === "affine"
                ? "an affine fit (allows a skewed scan)"
                : "move, turn and scale"}{" "}
              · {ft(fit.mPerPx * 100)} per 100 pixels
              {fit.rms != null
                ? ` · matches miss by ${ft(fit.rms)} on average${fit.rms > 3 ? ": check the points, or the plat isn't to scale" : ""}`
                : " · add a third point to check the fit"}
              .
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={plat.shown}
                onChange={(e) => plat.setShown(e.target.checked)}
              />
              Show
            </label>
            <label className="flex items-center gap-1">
              Opacity
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={plat.opacity}
                onChange={(e) => plat.setOpacity(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!fit}
              onClick={() => startDraw(site.id)}
              className={BTN_PRIMARY}
              title="Click the corners over the plat; the map draws the boundary as you go"
            >
              Trace the boundary
            </button>
            <button
              type="button"
              onClick={() => void readText()}
              className={BTN}
              title="The local vision model reads the plat's bearings, distances and parcel numbers"
            >
              Read the plat&apos;s text
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className={BTN}>
              Another image
            </button>
            <button
              type="button"
              onClick={() => {
                if (picking) pickOnMap(null);
                plat.clear();
              }}
              className={BTN_QUIET}
            >
              Remove the plat
            </button>
          </div>
        </>
      )}
      {error && <p className="text-red-700">{error}</p>}
      {reading && <p className="text-muted">{reading}</p>}
      <p className="text-[11px] leading-snug text-muted">
        A plat placed by hand is a guide, not a survey: the map&apos;s imagery and the plat both
        carry errors, and a surveyor sets the corners.
      </p>
    </div>
  );
}
