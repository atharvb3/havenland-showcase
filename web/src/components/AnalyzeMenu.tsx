import { useEffect, useRef, useState } from "react";

export interface AnalyzeItem {
  id: string;
  label: string;
  hint: string;
  active: boolean;
  onToggle: () => void;
  /** Items in the same group replace each other (they share the land's one overlay). */
  group?: "overlay";
}

/** The 3D view's land analyses in one menu: what each shows, and which are on. */
export function AnalyzeMenu({ items }: { items: AnalyzeItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const on = items.filter((i) => i.active).length;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded px-2.5 py-1 shadow-sm backdrop-blur transition ${
          on ? "bg-[#7cc2aa] text-[#0f1512]" : "bg-black/55 text-white hover:bg-black/70"
        }`}
      >
        Analyze
        {on > 0 && (
          <span className="rounded-full bg-[#0f1512]/15 px-1.5 text-[11px] tabular-nums">{on}</span>
        )}
        <span aria-hidden className="text-[11px]">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-1.5 w-72 overflow-hidden rounded-lg bg-[#121a16]/95 text-white shadow-xl ring-1 ring-white/10 backdrop-blur">
          {(["overlay", undefined] as const).map((group) => (
            <div key={String(group)} className="border-b border-white/10 py-1 last:border-0">
              <div className="px-3 pt-1.5 pb-1 font-mono text-[11px] tracking-widest text-white/45 uppercase">
                {group ? "Maps on the land · one at a time" : "Lines and zones"}
              </div>
              {items
                .filter((i) => i.group === group)
                .map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={i.onToggle}
                    aria-pressed={i.active}
                    className="flex w-full items-start gap-2.5 px-3 py-1.5 text-left hover:bg-white/5"
                  >
                    <span
                      className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center ${group ? "rounded-full" : "rounded-sm"} border text-[11px] ${
                        i.active
                          ? "border-[#7cc2aa] bg-[#7cc2aa] text-[#0f1512]"
                          : "border-white/30"
                      }`}
                    >
                      {i.active ? "✓" : ""}
                    </span>
                    <span>
                      <span className="block text-sm">{i.label}</span>
                      <span className="block text-[11px] leading-snug text-white/55">{i.hint}</span>
                    </span>
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
