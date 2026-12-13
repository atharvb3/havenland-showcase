import type { WaterRight } from "../api/types";

const CFS_GPM = 448.831;

/** "1866-06-01 · Irrigation · 59 cfs · Gallatin River": what's known about a right, in order. */
export function rightLine(r: WaterRight): string {
  const flow =
    r.flow_cfs == null
      ? null
      : r.flow_cfs < 1
        ? `${Math.round(r.flow_cfs * CFS_GPM).toLocaleString("en-US")} gpm (${r.flow_cfs} cfs)`
        : `${r.flow_cfs.toLocaleString("en-US", { maximumFractionDigits: 2 })} cfs`;
  const volume =
    r.volume_af == null
      ? null
      : `${r.volume_af.toLocaleString("en-US", { maximumFractionDigits: 2 })} acre-ft a year`;
  return [
    r.priority ? `priority ${r.priority}` : "priority unknown",
    r.uses,
    flow,
    volume,
    r.acres != null
      ? `${r.acres.toLocaleString("en-US")} acre${r.acres === 1 ? "" : "s"} in the right`
      : null,
    r.source,
    r.kind,
    r.status && r.status.toLowerCase() !== "active" ? r.status : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
