import { watch, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, existsSync } from "node:fs";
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

function isLockError(error) {
  return Boolean(error && (error.code === "EPERM" || error.code === "EBUSY" || error.code === "EACCES"));
}

// Retry transient Windows locks (antivirus, indexer, exiting Electron) when swapping build folders.
async function renameWithRetry(from, to, attempts = 8) {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!isLockError(error) || attempt >= attempts) throw error;
      await new Promise((done) => setTimeout(done, 150 * attempt));
    }
  }
}

// Swap entries inside `target` when Windows lets children move but holds a handle on `target` itself.
async function swapContents(target, staged, backupTarget) {
  mkdirSync(backupTarget, { recursive: true });
  const movedOut = [];
  const movedIn = [];
  try {
    for (const entry of readdirSync(target)) {
      await renameWithRetry(join(target, entry), join(backupTarget, entry));
      movedOut.push(entry);
    }
    for (const entry of readdirSync(staged)) {
      await renameWithRetry(join(staged, entry), join(target, entry));
      movedIn.push(entry);
    }
  } catch (error) {
    for (const entry of movedIn.reverse()) rmSync(join(target, entry), { recursive: true, force: true });
    for (const entry of movedOut.reverse()) await renameWithRetry(join(backupTarget, entry), join(target, entry)).catch(() => undefined);
    throw error;
  }
}

// Move only a successful build into place; restore the previous build if moving fails.
async function promote(stage) {
  const backup = join(stage, "previous");
  mkdirSync(backup);
  const moved = [];
  const installed = [];
  const swapped = [];
  try {
    for (const name of ["shell", "renderer"]) {
      const target = join(dist, name);
      const staged = join(stage, name);
      const backupTarget = join(backup, name);
      if (!existsSync(target)) {
        await renameWithRetry(staged, target);
        installed.push(name);
        continue;
      }
      try {
        await renameWithRetry(target, backupTarget, 3);
        moved.push(name);
      } catch (error) {
        if (!isLockError(error)) throw error;
        await swapContents(target, staged, backupTarget);
        swapped.push(name);
        continue;
      }
      await renameWithRetry(staged, target);
      installed.push(name);
    }
  } catch (error) {
    for (const name of swapped.reverse()) {
      const target = join(dist, name);
      const backupTarget = join(backup, name);
      for (const entry of readdirSync(target)) rmSync(join(target, entry), { recursive: true, force: true });
      for (const entry of readdirSync(backupTarget)) await renameWithRetry(join(backupTarget, entry), join(target, entry)).catch(() => undefined);
    }
    for (const name of installed.reverse()) rmSync(join(dist, name), { recursive: true, force: true });
    for (const name of moved.reverse()) await renameWithRetry(join(backup, name), join(dist, name)).catch(() => undefined);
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
        await promote(stage);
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
