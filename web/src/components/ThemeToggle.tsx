import { useState } from "react";
import { applyTheme, readTheme, type ThemeChoice } from "../theme";

/**
 * Light, dark, or the system's setting (the default). The choice is kept in this browser only
 * and set on <html data-theme> (index.html applies it before first paint). The land report and
 * the permit packet stay light: they're paper.
 */
const NEXT: Record<ThemeChoice, ThemeChoice> = { auto: "light", light: "dark", dark: "auto" };
const LABEL: Record<ThemeChoice, string> = {
  auto: "Theme: system",
  light: "Theme: light",
  dark: "Theme: dark",
};

/** One button that cycles system → light → dark. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  const next = () => {
    const c = NEXT[choice];
    applyTheme(c);
    setChoice(c);
  };
  return (
    <button
      type="button"
      onClick={next}
      aria-label={`${LABEL[choice]}. Switch to ${LABEL[NEXT[choice]].toLowerCase().replace("theme: ", "")}`}
      title={LABEL[choice]}
      className={`inline-flex items-center justify-center rounded border border-rule bg-card px-2 py-1 text-xs text-ink hover:bg-tint pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${className}`}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="shrink-0">
        {choice === "dark" ? (
          <path d="M11.5 10.5A5 5 0 0 1 5.5 4.5a5 5 0 1 0 6 6Z" fill="currentColor" />
        ) : choice === "light" ? (
          <g stroke="currentColor" strokeWidth="1.4" fill="none">
            <circle cx="8" cy="8" r="3" fill="currentColor" />
            <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3" />
          </g>
        ) : (
          <g>
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" />
          </g>
        )}
      </svg>
      <span className="ml-1.5 hidden sm:inline">
        {choice === "auto" ? "Auto" : choice === "light" ? "Light" : "Dark"}
      </span>
    </button>
  );
}
