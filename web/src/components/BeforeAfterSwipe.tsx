import { useState } from "react";

/**
 * Before and after from the same camera, one over the other with a divider to drag: the land
 * as the elevation data has it on the left, the design on the right.
 */
export function BeforeAfterSwipe({
  before,
  after,
  onClose,
}: {
  before: string;
  after: string;
  onClose: () => void;
}) {
  const [at, setAt] = useState(50);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.type !== "pointerdown") return;
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div className="absolute inset-0 z-30 bg-black" role="dialog" aria-label="Before and after">
      <div
        className="absolute inset-0 cursor-ew-resize touch-none select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={drag}
      >
        <img
          src={after}
          alt="The design"
          className="absolute inset-0 h-full w-full object-cover"
          draggable={false}
        />
        <img
          src={before}
          alt="The land before"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}
          draggable={false}
        />
        <div className="absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${at}%` }}>
          <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xs text-black shadow">
            ⇆
          </div>
        </div>
        <span className="absolute top-3 left-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
          Before
        </span>
        <span className="absolute top-3 right-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
          The design
        </span>
      </div>
      <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded bg-black/70 px-3 py-1.5 text-sm text-white shadow backdrop-blur">
        <label className="flex items-center gap-2">
          <span className="sr-only">Divider</span>
          <input
            type="range"
            min={0}
            max={100}
            value={at}
            onChange={(e) => setAt(Number(e.target.value))}
            aria-label="Divider between before and after"
          />
        </label>
        <button
          type="button"
          onClick={onClose}
          className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
        >
          Close
        </button>
      </div>
    </div>
  );
}
