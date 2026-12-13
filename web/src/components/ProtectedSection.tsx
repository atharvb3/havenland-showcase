import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Protected } from "../api/types";

/**
 * Public or protected land on the site card: a national park or forest, state or tribal land,
 * or a conservation easement (USGS PAD-US). Shown loudly when the point is in one; a quiet line
 * otherwise, since PAD-US not listing land doesn't prove it's private.
 */
export function ProtectedSection({ lat, lon }: { lat: number; lon: number }) {
  const [got, setGot] = useState<{ at: string; data: Protected | "error" } | null>(null);
  const at = `${lat},${lon}`;
  useEffect(() => {
    let live = true;
    api
      .protectedAt(lat, lon)
      .then((data) => live && setGot({ at, data }))
      .catch(() => live && setGot({ at, data: "error" }));
    return () => {
      live = false;
    };
  }, [lat, lon, at]);
  const p = got?.at === at ? got.data : null;
  if (!p) return null;
  if (p === "error" || p.status === "unknown") {
    return (
      <p className="px-5 pt-3 text-xs text-muted">
        Public or protected land: unknown{p !== "error" && p.note ? ` · ${p.note}` : ""}
      </p>
    );
  }
  if (p.status === "none") {
    return (
      <p className="px-5 pt-3 text-xs text-muted" title={p.note ?? undefined}>
        Not public or protected land in PAD-US (not proof it&apos;s private). {p.source}, read{" "}
        {p.retrieved_at.slice(0, 10)}.
      </p>
    );
  }
  const a = p.areas[0];
  return (
    <section
      role="alert"
      className="mx-5 mt-3 space-y-1 rounded-lg border border-[#B4532A]/50 bg-[#B4532A]/10 px-3 py-2 text-sm text-[#7a3317] dark:text-[#f0b49a]"
    >
      <p className="font-medium">
        {p.status === "public" ? "Public land, not for sale or building" : "A recorded easement"}
      </p>
      <p>{p.warning}</p>
      {a && (
        <p className="text-xs">
          {[a.access && `Access: ${a.access}`, a.gap_status && `GAP status ${a.gap_status}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      <p className="text-xs opacity-80">
        {p.source}, read {p.retrieved_at.slice(0, 10)}.
      </p>
    </section>
  );
}
