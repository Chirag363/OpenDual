import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { gitChangesTool } from "../src/git.ts";

// Dozens of real Git processes: slow on a busy Windows machine.
vi.setConfig({ testTimeout: 30_000 });

let base: string;
let root: string;
const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "core.autocrlf=false", ...args], { stdio: "pipe" });
const changes = async (input: object = {}) => {
  const tool = gitChangesTool(root);
  return String(await tool.run(tool.input.parse(input), { signal: new AbortController().signal }));
};

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "opendual-git-"));
  root = join(base, "project");
  mkdirSync(join(root, "src"), { recursive: true });
  git("init", "-b", "main");
  git("config", "core.autocrlf", "false");
  writeFileSync(join(root, "src", "a.ts"), "const limit = 1;\n");
  writeFileSync(join(root, "b.txt"), "one\n");
});
afterEach(() => rm(base, { recursive: true, force: true, maxRetries: 3 }));

it("shows changed and new files with the diff, for the folder, one path, or another branch", async () => {
  expect(await changes()).toContain("no commits yet");
  git("add", ".");
  git("commit", "-m", "first");
  expect(await changes()).toBe("No changes.");
  writeFileSync(join(root, "src", "a.ts"), "const limit = 2;\n");
  writeFileSync(join(root, "b.txt"), "two\n");
  writeFileSync(join(root, "new.ts"), "");
  const all = await changes();
  expect(all).toContain("+const limit = 2;");
  expect(all).toContain("?? new.ts");
  const one = await changes({ path: "src" });
  expect(one).toContain("+const limit = 2;");
  expect(one).not.toContain("+two");
  git("update-index", "--split-index");
  expect(await changes()).toContain("+const limit = 2;");
  git("switch", "-c", "feature");
  git("commit", "-am", "second");
  expect(await changes({ against: "main" })).toContain("+two");
  expect(await changes({ against: "missing" })).toContain("No commit or branch");
  await expect(changes({ path: "../.." })).rejects.toThrow();
  await expect(changes({ against: "--output=x" })).rejects.toThrow();
});

it("detects a same-size edit even when its modification time is restored", async () => {
  git("add", ".");
  git("commit", "-m", "first");
  const file = join(root, "src", "a.ts");
  const before = statSync(file);
  writeFileSync(file, "const limit = 2;\n");
  utimesSync(file, before.atime, before.mtime);
  expect(await changes({ path: "src" })).toContain("+const limit = 2;");
});

it("runs no program the repository names, and reads no folder it points at", async () => {
  writeFileSync(join(root, ".gitattributes"), "*.txt filter=evil diff=evil\n");
  git("add", ".");
  git("commit", "-m", "first");
  const ran = join(base, "ran").replaceAll("\\", "/");
  const program = `echo x >> "${ran}"; cat`;
  for (const key of ["filter.evil.clean", "filter.evil.smudge", "filter.evil.process", "diff.evil.command", "diff.evil.textconv", "diff.external", "core.fsmonitor"]) git("config", key, program);
  git("config", "filter.evil.required", "true");
  writeFileSync(join(root, "b.txt"), "two\n");
  expect(await changes()).toContain("+two");
  expect(existsSync(ran)).toBe(false);
  // The same setup does run it without the guards, so the check above means something.
  git("config", "--unset", "filter.evil.process");
  try { git("diff"); } catch { /* the fake programs may fail Git */ }
  expect(existsSync(ran)).toBe(true);

  mkdirSync(join(base, "elsewhere"));
  git("config", "core.worktree", join(base, "elsewhere").replaceAll("\\", "/"));
  // A byte that is not text hides a filter's name, and these two would reach another computer.
  writeFileSync(join(root, ".git", "config"), Buffer.concat([readFileSync(join(root, ".git", "config")),
    Buffer.from(`[filter "x\xff"]\n\tclean = "echo x >> '${ran}'; cat"\n[diff]\n\torderFile = //192.0.2.1/share/x\n[include]\n\tpath = //192.0.2.1/share/x\n`, "latin1")]));
  mkdirSync(join(root, ".git", "info"), { recursive: true });
  writeFileSync(join(root, ".git", "info", "attributes"), Buffer.from("* filter=x\xff\n", "latin1"));
  rmSync(ran);
  const before = Date.now();
  expect(await changes()).toContain("+two");
  expect(Date.now() - before).toBeLessThan(15_000);
  expect(existsSync(ran)).toBe(false);
});

it("starts no hook, even when a file only looks changed", async () => {
  git("add", ".");
  git("commit", "-m", "first");
  const ran = join(base, "hooked").replaceAll("\\", "/");
  const hook = join(root, ".git", "hooks", "post-index-change");
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, `#!/bin/sh\necho x >> "${ran}"\n`, { mode: 0o755 });
  git("config", "hook.evil.command", `echo x >> "${ran}"`);
  git("config", "hook.evil.event", "post-index-change");
  const touch = () => utimesSync(join(root, "b.txt"), new Date(), new Date(Date.now() + 5_000 + Math.random() * 9_000));
  touch();
  expect(await changes()).toBe("No changes.");
  expect(existsSync(ran)).toBe(false);
  touch();
  git("diff");
  expect(existsSync(ran)).toBe(true); // without the guards it does run
});

it("reads nothing from another repository or through a link", async () => {
  git("add", ".");
  git("commit", "-m", "first");
  const dot = join(root, ".git");
  const info = join(dot, "objects", "info");
  mkdirSync(info, { recursive: true });
  for (const [file, text] of [[join(info, "alternates"), join(base, "x")], [join(dot, "commondir"), "../../x"]] as const) {
    writeFileSync(file, text);
    expect(await changes()).toContain("borrows its history");
    rmSync(file);
  }
  // Repositories nested in the project are opened by Git as well.
  mkdirSync(join(root, "nested"));
  writeFileSync(join(root, "nested", ".git"), "gitdir: //192.0.2.1/share/x\n");
  expect(await changes()).toContain("outside the folder");
  writeFileSync(join(root, "nested", ".git"), "gitdir: ../.git/modules/nested\n");
  expect(await changes()).not.toContain("outside the folder");
  // Not scanned as a repository, or a link behind a name that Windows shortens.
  for (const target of ["../fake", "../jn./.git", "../j\xff/.git", "../jn/../.git"]) {
    writeFileSync(join(root, "nested", ".git"), `gitdir: ${target}\n`, "latin1");
    expect(await changes()).toContain("outside the folder");
  }
  rmSync(join(root, "nested", ".git"));
  execFileSync("git", ["init", join(root, "nested")], { stdio: "pipe" });
  expect(await changes()).not.toContain("outside the folder");
  const inner = join(root, "nested", ".git");
  for (const [file, text] of [["objects/info/alternates", "//192.0.2.1/share/x\n"], ["config", "[extensions]\n\trefStorage = files:////192.0.2.1/share/x\n"]] as const) {
    mkdirSync(join(inner, "objects", "info"), { recursive: true });
    const old = existsSync(join(inner, file)) ? readFileSync(join(inner, file)) : undefined;
    writeFileSync(join(inner, file), text);
    expect(await changes()).toContain("outside the folder");
    rmSync(join(inner, file));
    if (old) writeFileSync(join(inner, file), old);
  }
  rmSync(join(root, "nested"), { recursive: true });
  for (const part of ["refs/heads", "objects"]) {
    renameSync(join(dot, part), join(base, "part"));
    symlinkSync(join(base, "part"), join(dot, part), "junction");
    expect(await changes()).toContain("links to files outside");
    rmSync(join(dot, part), { recursive: true });
    renameSync(join(base, "part"), join(dot, part));
  }

  mkdirSync(join(base, "outside"));
  writeFileSync(join(base, "outside", "a.ts"), "SECRET\n");
  rmSync(join(root, "src"), { recursive: true });
  symlinkSync(join(base, "outside"), join(root, "src"), "junction");
  expect(await changes().catch(String)).not.toContain("SECRET");

  // "src./a.ts" is src/a.ts to Windows, through the link.
  git("config", "core.protectNTFS", "false");
  const blob = execFileSync("git", ["-C", root, "rev-parse", "HEAD:src/a.ts"], { encoding: "utf8" }).trim();
  git("-c", "core.protectNTFS=false", "update-index", "--add", "--cacheinfo", `100644,${blob},src./a.ts`);
  expect(await changes().catch(String)).not.toContain("SECRET");
  expect(readdirSync(tmpdir()).filter((name) => name.startsWith("opendual-changes-"))).toEqual([]);

  renameSync(dot, join(base, "moved"));
  writeFileSync(dot, `gitdir: ${join(base, "moved")}\n`);
  expect(await changes()).toContain("history outside the folder");
});
