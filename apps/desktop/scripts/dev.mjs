import { watch } from "node:fs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const electron = createRequire(import.meta.url)("electron");

// Rebuild both Electron and the renderer, then restart so changes to either take effect.
const roots = ["src", "../../packages", "../host", "../companion"];
let app;
let building = false;
let pending = false;
let stopping = false;
let timer;

function stopApp() {
  if (!app || app.exitCode !== null) return Promise.resolve();
  const child = app;
  return new Promise((done) => {
    child.once("exit", done);
    child.kill();
  });
}
async function rebuild() {
  if (building || stopping) { pending = true; return; }
  building = true;
  await stopApp();
  if (stopping) { building = false; return; }
  console.log("\nBuilding OpenDual desktop…");
  const build = spawn(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" });
  const code = await new Promise((done) => build.once("exit", done));
  if (!stopping && code === 0 && !pending) {
    app = spawn(electron, [".", ...process.argv.slice(2)], { stdio: "inherit" });
    app.once("exit", () => { if (!building && !stopping) shutdown(); });
  } else if (code !== 0) console.error("Build failed; waiting for another change.");
  building = false;
  if (pending && !stopping) { pending = false; void rebuild(); }
}
const watchers = roots.map((root) => watch(resolve(root), { recursive: true }, (_event, filename) => {
  if (!filename || /(^|[\\/])(node_modules|dist|\.git)([\\/]|$)/.test(filename)) return;
  clearTimeout(timer);
  timer = setTimeout(() => void rebuild(), 300);
}));
function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  watchers.forEach((watcher) => watcher.close());
  void stopApp();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
void rebuild();
