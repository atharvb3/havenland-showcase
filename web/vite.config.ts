import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The FastAPI backend runs on :8000 (HAVENLAND_API_URL overrides it, e.g. when Docker holds
// that port). Proxying /api keeps the browser on one origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Spark inlines its WASM sort/decode workers and MapLibre is large: ~4.5 MB by design (local v0).
  build: { chunkSizeWarningLimit: 5000 },
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.HAVENLAND_API_URL ?? "http://127.0.0.1:8000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
