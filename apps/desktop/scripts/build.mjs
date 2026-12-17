import { build as bundle } from "esbuild";
import { build as render } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

await Promise.all([
  bundle({
    entryPoints: { main: "src/main/main.ts", preload: "src/preload/preload.ts", host: "src/main/host-worker.ts", companion: "src/main/companion-worker.ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    external: ["electron"],
    outExtension: { ".js": ".cjs" },
    outdir: "dist/shell",
  }),
  render({
    base: "./",
    plugins: [react(), tailwindcss()],
    // The page may load images only from its own files, so none are inlined as data: addresses.
    build: { outDir: "dist/renderer", emptyOutDir: true, assetsInlineLimit: 0 },
  }),
]);
