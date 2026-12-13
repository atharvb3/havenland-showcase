import type { BuildingPlan } from "./plan";
import { bestOf, optionMetrics, type OptionMetrics } from "./options";

/**
 * The AI Architect's options side by side: a small plan of each, the model's one-line idea,
 * and what the app measured on each (best on each measure marked), with a button to use one.
 */

export interface DesignOption {
  plan: BuildingPlan;
  idea: string | null;
}

const fmt = (n: number, d = 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

const ROWS: [keyof OptionMetrics, string, (m: OptionMetrics) => string, string][] = [
  ["floorM2", "Floor", (m) => `${fmt(m.floorM2)} m²`, "most space"],
  ["costUsd", "Rough cost", (m) => (m.costUsd == null ? "not priced" : `$${fmt(Math.round(m.costUsd / 1000))}k`), "lowest"],
  ["uaWK", "Heat loss", (m) => `${fmt(m.uaWK)} W/K`, "lowest"],
  ["southGlassM2", "South glass", (m) => `${fmt(m.southGlassM2, 1)} m²`, "most sun"],
  ["roofM2", "Roofing", (m) => `${fmt(m.roofM2)} m²`, "least"],
]; // prettier-ignore

function Thumb({ plan }: { plan: BuildingPlan }) {
  const pad = 0.4;
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${plan.width + 2 * pad} ${plan.depth + 2 * pad}`}
      className="h-28 w-full"
      aria-label={`Plan of ${plan.name}`}
    >
      {plan.rooms.map((r) => (
        <g key={r.id}>
          <rect
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.d}
            fill={r.type === "bedroom" ? "#e9e1cf" : r.type === "bath" ? "#dbe7ee" : "#f6f3ea"}
            stroke="#1b2a23"
            strokeWidth={0.08}
          />
          {r.w > 1.8 && r.d > 1 && (
            <text
              x={r.x + r.w / 2}
              y={r.y + r.d / 2}
              fontSize={Math.min(0.55, r.w / 6)}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#1b2a23"
            >
              {r.name}
            </text>
          )}
        </g>
      ))}
      <text
        x={plan.width / 2}
        y={plan.depth + pad - 0.05}
        fontSize={0.4}
        textAnchor="middle"
        fill="#56665d"
      >
        S
      </text>
    </svg>
  );
}

export function OptionsCompare({
  options,
  onUse,
  onClose,
}: {
  options: DesignOption[];
  onUse: (plan: BuildingPlan) => void;
  onClose: () => void;
}) {
  const metrics = options.map((o) => optionMetrics(o.plan));
  const best = bestOf(metrics);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-widest text-muted uppercase">
          {options.length} options
        </span>
        <button type="button" onClick={onClose} className="text-xs text-muted hover:text-ink">
          Close
        </button>
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((o, i) => (
          <div key={i} className="flex flex-col rounded-lg border border-rule bg-card p-2">
            <div className="truncate text-sm font-medium" title={o.plan.name}>
              {o.plan.name}
            </div>
            <div className="min-h-[2.4em] text-[11px] leading-snug text-muted">
              {o.idea ?? `${metrics[i].bedrooms} bedrooms, ${o.plan.width} × ${o.plan.depth} m`}
            </div>
            <Thumb plan={o.plan} />
            <dl className="mt-1 space-y-0.5 text-[11px]">
              {ROWS.map(([key, label, show, why]) => (
                <div key={key} className="flex justify-between gap-1">
                  <dt className="text-muted">{label}</dt>
                  <dd
                    className={`tabular-nums ${best[key].includes(i) ? "font-semibold text-good" : ""}`}
                  >
                    {show(metrics[i])}
                    {best[key].includes(i) && <span className="sr-only"> ({why})</span>}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between gap-1">
                <dt className="text-muted">Rooms</dt>
                <dd>
                  {metrics[i].bedrooms} bed · {metrics[i].baths} bath
                </dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => onUse(o.plan)}
              className="mt-2 rounded bg-contour px-2 py-1 text-xs text-white"
            >
              Use this one
            </button>
          </div>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-muted">
        The ideas are the model&apos;s; every number is measured off the plans by Havenland (green:
        best on that measure). Cost: $166/ft² US median for custom homes; heat loss with the default
        insulation assumptions.
      </p>
    </div>
  );
}
