import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Router } from "./pages/Router";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Router />
  </StrictMode>,
);

// Dev-only handle for debugging and headless checks.
if (import.meta.env.DEV) {
  Promise.all([import("./store/layout"), import("./store/site")]).then(([layout, site]) => {
    Object.assign(window, {
      __havenland: { layout: layout.useLayoutStore, site: site.useSiteStore },
    });
  });
}
