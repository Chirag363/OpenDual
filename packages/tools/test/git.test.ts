import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { gitChangesTool } from "../src/git.ts";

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
  git("switch", "-c", "feature");
  git("commit", "-am", "second");
  expect(await changes({ against: "main" })).toContain("+two");
  expect(await changes({ against: "missing" })).toContain("No commit or branch");
  await expect(changes({ path: "../.." })).rejects.toThrow();
  await expect(changes({ against: "--output=x" })).rejects.toThrow();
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
  await expect(changes()).rejects.toThrow("outside the workspace");
});
