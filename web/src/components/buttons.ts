/** One size for the site panel's buttons, so a primary and a plain one line up side by side. */
const BASE =
  "inline-flex items-center justify-center rounded px-3 py-1 text-sm leading-5 disabled:opacity-50 pointer-coarse:min-h-11";

/** The main action (contour green). */
export const BTN_PRIMARY = `${BASE} border border-contour bg-contour text-on-contour hover:bg-contour/85`;
/** A plain action (white, ruled). */
export const BTN = `${BASE} border border-rule bg-card text-ink hover:bg-paper`;
/** A quiet action (no box): cancel, not this one. */
export const BTN_QUIET = `${BASE} border border-transparent text-muted hover:text-ink`;
/** A destructive action, kept small and out of the way. */
export const BTN_DANGER =
  "rounded px-2 py-1 text-xs text-muted hover:text-red-700 disabled:opacity-50 pointer-coarse:min-h-11";
