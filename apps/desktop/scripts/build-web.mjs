// The same screens as a page for a browser tab, which apps/web serves.
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

await build({
  plugins: [react(), tailwindcss()],
  logLevel: "warn",
  build: { outDir: "dist/web", emptyOutDir: true, assetsInlineLimit: 0, rolldownOptions: { input: "web.html" } },
});
