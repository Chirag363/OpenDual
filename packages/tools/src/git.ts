// What changed in the workspace's Git repository, read-only and without asking. A repository's settings can name programs
// for Git to run and other places to read, so Git never sees them: it works from a temporary copy of the repository's
// bookkeeping with settings of our own, and from the repository's stored objects.
import { execFile } from "node:child_process";
import { copyFile, cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { defineTool, type Tool } from "@opendual/core/tools";
import { z } from "zod";
import { childEnv } from "./shell.ts";
import { locate, regularFile, workspaceParts } from "./workspace.ts";

const MAX_DIFF_CHARS = 60_000;
const MAX_FILES = 2_000;
const TIMEOUT_MS = 20_000;

const SAFE_CONFIG = {
  "core.fsmonitor": "false", "core.quotePath": "false", "core.hooksPath": "/dev/null", "diff.autoRefreshIndex": "false", "diff.orderFile": "/dev/null",
  // Without it an index can name "link./file", which Windows opens through the link.
  "core.protectNTFS": "true", "core.protectHFS": "true",
};
/** The repository's own settings that are kept: they only say how files are compared, and take one of a few words. */
const KEPT = /^core\.(autocrlf|eol|filemode|ignorecase|symlinks|precomposeunicode)$/;

function git(root: string, dir: string, args: string[], config: Record<string, string>, signal: AbortSignal): Promise<{ code: number; out: string }> {
  // Inherited GIT_* variables could point Git at another repository or program.
  const env = Object.fromEntries(Object.entries(childEnv()).filter(([name]) => !/^GIT_/i.test(name)));
  const settings = Object.entries({ ...SAFE_CONFIG, ...config });
  settings.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return new Promise((resolve, reject) => {
    // -C, not cwd: Windows looks for git.exe in the working folder first, and a project may hold anything.
    execFile("git", ["--no-pager", "-C", root, ...args], {
      env: {
        ...env, GIT_CONFIG_COUNT: String(settings.length), GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "none",
        GIT_DIR: dir, GIT_WORK_TREE: root, GIT_OBJECT_DIRECTORY: join(root, ".git", "objects"), GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", LC_ALL: "C",
      },
      signal, timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: "utf8",
    }, (error, stdout) => {
      if (!error) return resolve({ code: 0, out: stdout });
      if (typeof error.code === "number") return resolve({ code: error.code, out: stdout });
      const code: unknown = error.code;
      reject(new Error(code === "ENOENT" ? "Git is not installed on this computer."
        : code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "The change is too large to read at once. Ask for one path." : "Git did not finish."));
    });
  });
}

const info = (path: string) => lstat(path).catch(() => undefined);

/** Whether a path written in a .git or commondir file leads to a .git folder in the project, which the walk below checks. By name only: opening it could reach another computer. */
async function staysInside(root: string, from: string, target: string): Promise<boolean> {
  // A byte that is not text hides the real name, and "link/.." leads outside where the link is followed first.
  if (target.includes("\uFFFD") || /(^|[\\/])(?!\.{1,2}[\\/])[^\\/]+[\\/]+(\.[\\/]+)*\.\.([\\/]|$)/.test(target)) return false;
  const path = relative(root, resolve(from, target));
  if (!path || isAbsolute(path) || path.startsWith("..")) return false;
  const parts = path.toLowerCase().split(/[\\/]/);
  // Windows reads "link." and "link::$DATA" as other names, so a link behind one would look missing.
  if (!parts.includes(".git") || parts.some((part) => /[. ]$|:/.test(part))) return false;
  return locate(root, path).then(() => true, () => false);
}

/** Why this folder's repositories are not read, checked before Git opens anything. Undefined when nothing leads outside. */
async function refusal(root: string, signal: AbortSignal): Promise<string | undefined> {
  const found = await info(join(root, ".git"));
  if (!found) return "This folder is not the top of a Git repository.";
  // A .git file, as in linked worktrees and submodules, keeps the history somewhere else.
  if (!found.isDirectory()) return "This repository keeps its history outside the folder, so it is not read.";
  for (const part of ["commondir", "objects/info/alternates"]) {
    if (await info(join(root, ".git", part))) return "This repository borrows its history from another one, so it is not read.";
  }
  const outside = "This folder holds a Git repository that links to files outside the folder, so it is not read.";
  // Git looks into repositories nested in the project too, so each one is checked.
  // ponytail: walks the whole folder, ignored ones included. Skip those Git ignores if this is slow on large projects.
  async function walk(dir: string, inGit: boolean): Promise<string | undefined> {
    signal.throwIfAborted();
    const folders: [string, boolean][] = [];
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      const name = entry.name.toLowerCase();
      if (entry.isSymbolicLink()) {
        // Cloud folders mark ordinary files this way too, so the file itself decides.
        if ((inGit || name.startsWith(".git")) && (await info(path))?.isSymbolicLink()) return outside;
      } else if (entry.isDirectory()) folders.push([path, inGit || name === ".git"]);
      else if (name === ".git" || (inGit && name === "commondir")) {
        const target = (await readFile(path, "utf8").catch(() => "")).replace(/^gitdir:/, "").trim();
        if (!await staysInside(root, dir, target)) return outside;
      } else if (inGit && name === "alternates") return outside;
      else if (inGit && dir !== join(root, ".git") && /^config(\.worktree)?$/.test(name)) {
        // The top one is never shown to Git. These are, and either setting can name a place on another computer.
        if (/refstorage|\[\s*include/i.test(await readFile(path, "utf8").catch(() => ""))) return outside;
      }
    }
    for (const [path, git] of folders) {
      const refused = await walk(path, git);
      if (refused) return refused;
    }
    return undefined;
  }
  return walk(root, false);
}

/** A stand-in for .git at `dir`: the branches, the index and the ignore rules, with none of the repository's other settings. */
async function standIn(root: string, dir: string, signal: AbortSignal): Promise<string | undefined> {
  const source = join(root, ".git");
  await mkdir(join(dir, "info"));
  await writeFile(join(dir, "HEAD"), "ref: refs/heads/main\n");
  await cp(join(source, "refs"), join(dir, "refs"), { recursive: true });
  const shared = (await readdir(source)).filter((name) => name.startsWith("sharedindex."));
  for (const part of ["HEAD", "packed-refs", "index", ...shared, "shallow", "info/exclude", "info/attributes"]) {
    if ((await info(join(source, part)))?.isFile()) await copyFile(join(source, part), join(dir, part));
  }
  // Copying an index gives it a new timestamp. Git uses that timestamp to detect racy
  // same-size edits, so make the temporary index conservatively older than its entries.
  // Use a nonzero time: Git treats a zero index timestamp as unavailable.
  if ((await info(join(dir, "index")))?.isFile()) await utimes(join(dir, "index"), 1, 1);
  // --file reads that one file, and no file it includes.
  const { code, out } = await git(root, dir, ["config", "--file", join(source, "config"), "--null", "--list"], {}, signal);
  if (code) return "Git could not read this repository's settings.";
  const kept: string[] = [];
  let sha256 = false;
  for (const line of out.split("\0")) {
    const [key = "", value = "true"] = line.split("\n");
    if (KEPT.test(key) && /^(true|false|input|lf|crlf|native)$/i.test(value)) kept.push(`\t${key.slice(5)} = ${value}`);
    if (key === "extensions.objectformat") sha256 = value.toLowerCase() === "sha256";
    if (key === "extensions.refstorage" && value.toLowerCase() !== "files") return "This repository stores its branches in a newer way that is not read yet.";
  }
  await writeFile(join(dir, "config"), `[core]\n\trepositoryformatversion = ${sha256 ? 1 : 0}\n${kept.join("\n")}\n${sha256 ? "[extensions]\n\tobjectformat = sha256\n" : ""}`);
  return undefined;
}

/** Empty values for every filter program the owner's own settings name: files here may be meant to harm one. */
async function withoutFilters(root: string, dir: string, signal: AbortSignal): Promise<Record<string, string>> {
  const { out } = await git(root, dir, ["config", "--null", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"], {}, signal);
  return Object.fromEntries(out.split("\0").filter(Boolean).map((key) => [key, key.endsWith(".required") ? "false" : ""]));
}

/** Whether a changed path is a plain file in the workspace, or gone. Git follows Windows junctions; the file tools do not. */
async function plain(root: string, path: string): Promise<boolean> {
  // Windows drops a dot or space at the end of a name, so such a path can lead somewhere else.
  if (/[. ](\/|$)/.test(path)) return false;
  try {
    const file = await locate(root, path);
    if (await info(file)) await regularFile(file);
    return true;
  } catch {
    return false;
  }
}

export function gitChangesTool(workspace: string): Tool {
  return defineTool({
    name: "git_changes",
    description: "Show what changed in the owner's workspace folder: the changed and new files, then the diff. "
      + "Compares with the last commit, or with another commit or branch. Read new files with read_file.",
    actionClass: "read",
    input: z.object({
      path: z.string().min(1).max(1024).default(".").describe("Only this file or folder, relative to the workspace"),
      against: z.string().max(200).regex(/^[A-Za-z0-9][\w./~^@{}-]*$/, "Name a commit or branch.").default("HEAD")
        .describe("The commit or branch to compare with, such as main"),
    }),
    run: async ({ path, against }, { signal }) => {
      const root = await realpath(workspace);
      const only = workspaceParts(path).join("/") || ".";
      const refused = await refusal(root, signal);
      if (refused) return refused;
      const dir = await mkdtemp(join(tmpdir(), "opendual-changes-"));
      try {
        // Older versions ignore the settings passed through the environment, so nothing below would be switched off.
        const version = /(\d+)\.(\d+)/.exec((await git(root, dir, ["version"], {}, signal)).out);
        if (!version || Number(version[1]) * 1000 + Number(version[2]) < 2031) return "Update Git to version 2.31 or newer to read changes.";
        const problem = await standIn(root, dir, signal);
        if (problem) return problem;
        const config = await withoutFilters(root, dir, signal);
        const commit = await git(root, dir, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${against}^{commit}`], config, signal);
        if (commit.code) return against === "HEAD" ? "This repository has no commits yet, so there is nothing to compare with." : `No commit or branch is named ${against}.`;
        const diffArgs = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--ignore-submodules=all"];
        const target = [commit.out.trim(), "--", only];
        const [status, names] = await Promise.all([
          git(root, dir, ["status", "--porcelain", "--no-renames", "--untracked-files=all", "--ignore-submodules=all", "-z", "--", only], config, signal),
          git(root, dir, [...diffArgs, "--name-only", "-z", ...target], config, signal),
        ]);
        if (status.code || names.code) throw new Error("Git could not read the changes.");
        const changed = names.out.split("\0").filter(Boolean);
        const entries = status.out.split("\0").filter(Boolean);
        if (changed.length + entries.length > MAX_FILES) throw new Error("Too many files changed to read at once. Ask for one folder.");
        for (const file of changed) if (!await plain(root, file)) throw new Error(`${file} is a link or not a regular file, so the change is not read. Ask for another path.`);
        const listed: string[] = [];
        for (const entry of entries) if (await plain(root, entry.slice(3))) listed.push(entry);
        const diff = await git(root, dir, [...diffArgs, ...target], config, signal);
        if (diff.code) throw new Error("Git could not read the changes.");
        if (!listed.length && !diff.out) return "No changes.";
        const cut = diff.out.length - MAX_DIFF_CHARS;
        return `Changed files:\n${listed.join("\n").slice(0, 20_000) || "(none since the last commit)"}\n\nDiff against ${against}:\n${diff.out.slice(0, MAX_DIFF_CHARS) || "(none)"}`
          + (cut > 0 ? `\n[cut: ${cut} more characters. Ask for one path at a time.]` : "");
      } finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      }
    },
  });
}
