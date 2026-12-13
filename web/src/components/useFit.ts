import { useEffect, useState } from "react";
import { api, type DataTarget } from "../api/client";
import type { FitReport } from "../api/types";
import { useSiteStore } from "../store/site";

export interface FitState {
  data: FitReport | null;
  error?: string;
  /** True until the checks for this target are in. */
  loading: boolean;
}

/**
 * The fit checks for the Site Card's point or site, once its fields are in (the API reuses
 * their cached answers). Re-checks when the parcel's boundary changes (parcel size is a check).
 */
export function useFit(target: DataTarget | null, ready: boolean): FitState {
  const [report, setReport] = useState<{ key: string; data: FitReport | null; error?: string }>();
  const key = target ? (target.siteId ?? `${target.lat},${target.lon}`) : "";
  const parcelArea = useSiteStore(
    (s) => s.sites.find((x) => x.id === target?.siteId)?.parcel?.area_m2 ?? null,
  );

  useEffect(() => {
    if (!ready || !target) return;
    let cancelled = false;
    api
      .fit(target)
      .then((data) => !cancelled && setReport({ key, data }))
      .catch((err: unknown) => !cancelled && setReport({ key, data: null, error: String(err) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, parcelArea]);

  const current = report?.key === key ? report : undefined;
  return { data: current?.data ?? null, error: current?.error, loading: !current };
}
