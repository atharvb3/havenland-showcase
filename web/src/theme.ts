/** The theme choice: light, dark, or the system's setting (see components/ThemeToggle.tsx). */

export type ThemeChoice = "auto" | "light" | "dark";

const KEY = "havenland-theme";

export function readTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "auto";
  } catch {
    return "auto";
  }
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "auto") delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage blocked (private window): the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(CHANGED));
}

const CHANGED = "havenland-theme-change";
const media = () =>
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

/** Whether the page is dark right now: the choice on <html>, else the system's setting. */
export function themeIsDark(): boolean {
  const t = document.documentElement.dataset.theme;
  if (t === "dark" || t === "light") return t === "dark";
  return media()?.matches ?? false;
}

/** Calls back with the new darkness when the choice or the system's setting changes. */
export function onThemeChange(cb: (dark: boolean) => void): () => void {
  const fire = () => cb(themeIsDark());
  const mq = media();
  window.addEventListener(CHANGED, fire);
  mq?.addEventListener("change", fire);
  return () => {
    window.removeEventListener(CHANGED, fire);
    mq?.removeEventListener("change", fire);
  };
}
