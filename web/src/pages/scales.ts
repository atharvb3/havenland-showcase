/** Engineering scales for site plans: 1″ = this many feet. */
export const ENG_SCALES = [10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 1000, 2000];

/** A round number of feet for a scale bar about this long. */
export function niceBar(ft: number): number {
  return (
    [4, 8, 10, 16, 20, 40, 50, 100, 200, 400, 500, 1000, 2000].filter((v) => v <= ft).pop() ?? 4
  );
}

/** Architectural scales for floor plans (paper inches per foot as 1:r), largest first. */
export const ARCH_SCALES: [number, string][] = [
  [48, "1/4″ = 1′-0″"],
  [64, "3/16″ = 1′-0″"],
  [96, "1/8″ = 1′-0″"],
  [128, "3/32″ = 1′-0″"],
  [192, "1/16″ = 1′-0″"],
  [384, "1/32″ = 1′-0″"],
];

/** Scales for details (a wall section), largest first, then the plan scales. */
export const DETAIL_SCALES: [number, string][] = [
  [12, "1″ = 1′-0″"],
  [16, "3/4″ = 1′-0″"],
  [24, "1/2″ = 1′-0″"],
  [32, "3/8″ = 1′-0″"],
  ...ARCH_SCALES,
];
