import { useEffect, useRef, useState } from "react";
import { fetchLegend, LAYERS, type LayerId, type LegendItem } from "./mapLayers";

/** Map layer switches, each with its publisher's own legend when it's on. */
export function LayersControl({
  on,
  onChange,
}: {
  on: Record<LayerId, boolean>;
  onChange: (next: Record<LayerId, boolean>) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const [legends, setLegends] = useState<Partial<Record<LayerId, LegendItem[] | string>>>({});

  useEffect(() => {
    for (const def of LAYERS) {
      if (!on[def.id] || !def.legend || legends[def.id]) continue;
      fetchLegend(def)
        .then((items) => setLegends((l) => ({ ...l, [def.id]: items })))
        .catch((err: unknown) =>
          setLegends((l) => ({ ...l, [def.id]: `Legend unavailable (${String(err)})` })),
        );
    }
  }, [on, legends]);

  const count = LAYERS.filter((d) => on[d.id]).length;
  return (
    <div
      className="w-64 rounded-xl border border-rule bg-card/95 text-sm shadow-md backdrop-blur"
      onKeyDown={(e) => {
        // Esc closes the open menu and hands focus back to its button.
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button
        ref={toggle}
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between rounded-xl px-3 py-2 pointer-coarse:min-h-11"
        aria-expanded={open}
      >
        <span className="font-medium">Layers</span>
        <span className="text-xs text-muted">
          {count ? `${count} on` : "off"} {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        // Phones: the map is short, so the open list scrolls rather than climbing over search.
        <div className="space-y-2 border-t border-rule px-3 py-2.5 max-md:max-h-[20vh] max-md:overflow-y-auto">
          {LAYERS.map((def) => {
            const legend = legends[def.id];
            return (
              <div key={def.id}>
                <label className="flex cursor-pointer items-center gap-2 pointer-coarse:min-h-10">
                  <input
                    type="checkbox"
                    checked={on[def.id]}
                    onChange={(e) => onChange({ ...on, [def.id]: e.target.checked })}
                    className="accent-[#2e6b59] pointer-coarse:h-5 pointer-coarse:w-5"
                  />
                  <span>{def.label}</span>
                </label>
                {on[def.id] && def.hint && (
                  <p className="mt-0.5 pl-6 text-[11px] text-muted">{def.hint}</p>
                )}
                {on[def.id] && Array.isArray(legend) && (
                  <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto pl-6">
                    {legend.map((item) => (
                      <li key={item.label} className="flex items-center gap-1.5 text-[11px]">
                        <img src={item.image} alt="" className="h-3.5 w-3.5 rounded-sm" />
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {on[def.id] && typeof legend === "string" && (
                  <p className="mt-0.5 pl-6 text-[11px] text-muted">{legend}</p>
                )}
                {on[def.id] && (
                  <p className="mt-0.5 pl-6 text-[11px] leading-snug text-muted">
                    {def.attribution}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
