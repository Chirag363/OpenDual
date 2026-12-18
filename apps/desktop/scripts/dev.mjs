import { watch, mkdirSync, mkdtempSync, renameSync, rmSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";

const electron = createRequire(import.meta.url)("electron");
const roots = ["src", "../../packages", "../host", "../companion"];
const dist = resolve("dist");
let app;
let building = false;
let pending = false;
let stopping = false;
let timer;

function stopApp() {
  const child = app;
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((done) => {
    child.once("exit", done);
    if (child.connected) child.send("opendual:dev-quit");
    else child.kill();
  });
}

// Move only a successful build into place; restore the previous build if moving fails.
function promote(stage) {
  const backup = join(stage, "previous");
  mkdirSync(backup);
  const moved = [];
  const installed = [];
  try {
    for (const name of ["shell", "renderer"]) {
      const target = join(dist, name);
      if (existsSync(target)) { renameSync(target, join(backup, name)); moved.push(name); }
      renameSync(join(stage, name), target);
      installed.push(name);
    }
  } catch (error) {
    for (const name of installed.reverse()) rmSync(join(dist, name), { recursive: true, force: true });
    for (const name of moved.reverse()) renameSync(join(backup, name), join(dist, name));
    throw error;
  }
}

async function rebuild() {
  if (building || stopping) { pending = true; return; }
  building = true;
  mkdirSync(dist, { recursive: true });
  const stage = mkdtempSync(join(dist, ".dev-build-"));
  try {
    console.log("\nBuilding OpenDual desktop…");
    const build = spawn(process.execPath, ["scripts/build.mjs"], { stdio: "inherit", env: { ...process.env, OPENDUAL_BUILD_DIR: stage } });
    const code = await new Promise((done, reject) => { build.once("error", reject); build.once("exit", done); });
    if (code !== 0) console.error("Build failed. The current app stays open; waiting for another change.");
    else if (!stopping && !pending) {
      await stopApp();
      if (!stopping) {
        promote(stage);
        console.log("Starting OpenDual desktop…");
        const child = spawn(electron, [".", ...process.argv.slice(2)], { stdio: ["inherit", "inherit", "inherit", "ipc"], env: { ...process.env, OPENDUAL_DEV_RESTART: "1" } });
        app = child;
        child.once("exit", (code, signal) => {
          if (app === child) app = undefined;
          if (!building && !stopping) {
            if (code !== 0) { console.error(`OpenDual exited (${signal ?? code}).`); process.exitCode = 1; }
            shutdown();
          }
        });
        child.once("error", (error) => { console.error("Could not start OpenDual:", error.message); shutdown(); });
      }
    }
  } catch (error) {
    console.error("Could not rebuild OpenDual:", error);
  } finally {
    rmSync(stage, { recursive: true, force: true });
    building = false;
    if (pending && !stopping) { pending = false; void rebuild(); }
  }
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
