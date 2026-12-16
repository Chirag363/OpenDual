// What changed in the workspace's Git repository, read-only and without asking. A repository can name programs for Git
// to run (filters, hooks, fsmonitor, external diffs) and other places to read, so both are switched off or refused first.
import { execFile } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { defineTool, type Tool } from "@opendual/core/tools";
import { z } from "zod";
import { childEnv } from "./shell.ts";
import { locate, regularFile, workspaceParts } from "./workspace.ts";

const MAX_DIFF_CHARS = 60_000;
const MAX_FILES = 2_000;
const TIMEOUT_MS = 20_000;

const SAFE_CONFIG = {
  "core.fsmonitor": "false", "core.quotePath": "false",
  // Diff would otherwise write the index, and that starts the repository's post-index-change hook.
  "diff.autoRefreshIndex": "false", "core.hooksPath": "/dev/null",
  // Either could name a file on another computer.
  "core.attributesFile": "", "core.excludesFile": "",
};

function git(root: string, args: string[], config: Record<string, string>, signal: AbortSignal): Promise<{ code: number; out: string }> {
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
        GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", LC_ALL: "C",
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

/** Why this folder's repository is not read, checked before Git opens it. Undefined when it is self-contained. */
async function refusal(root: string): Promise<string | undefined> {
  const dir = join(root, ".git");
  const found = await info(dir);
  if (!found) return "This folder is not the top of a Git repository.";
  // A .git file, as in linked worktrees and submodules, keeps the history somewhere else.
  if (!found.isDirectory()) return "This repository keeps its history outside the folder, so it is not read.";
  for (const part of ["objects", "objects/info", "objects/pack", "refs", "HEAD", "index", "config"]) {
    if ((await info(join(dir, part)))?.isSymbolicLink()) return "This repository links to files outside the folder, so it is not read.";
  }
  for (const part of ["commondir", "objects/info/alternates", "objects/info/http-alternates"]) {
    if (await info(join(dir, part))) return "This repository borrows its history from another one, so it is not read.";
  }
  for (const part of ["config", "config.worktree"]) {
    const text = await readFile(join(dir, part), "utf8").catch(() => "");
    if (/\[\s*include/i.test(text)) return "This repository's settings include another file, so it is not read.";
  }
  return undefined;
}

/** Empty values for every filter program the config names, so comparing files never starts one. */
async function withoutFilters(root: string, signal: AbortSignal): Promise<Record<string, string>> {
  const { out } = await git(root, ["config", "--null", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"], {}, signal);
  return Object.fromEntries(out.split("\0").filter(Boolean).map((key) => [key, key.endsWith(".required") ? "false" : ""]));
}

/** Whether a changed path is a plain file in the workspace, or gone. Git follows Windows junctions; the file tools do not. */
async function plain(root: string, path: string): Promise<boolean> {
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
      const refused = await refusal(root);
      if (refused) return refused;
      // Older versions ignore the settings passed through the environment, so nothing below would be switched off.
      const version = /(\d+)\.(\d+)/.exec((await git(root, ["version"], {}, signal)).out);
      if (!version || Number(version[1]) * 1000 + Number(version[2]) < 2031) return "Update Git to version 2.31 or newer to read changes.";
      const top = await git(root, ["rev-parse", "--show-toplevel"], {}, signal);
      if (top.code) return "Git could not open this repository, or does not trust its owner.";
      // core.worktree can name any folder.
      if (await realpath(top.out.trim()) !== root) return "This repository's files are outside the folder, so it is not read.";
      const config = await withoutFilters(root, signal);
      const commit = await git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${against}^{commit}`], config, signal);
      if (commit.code) return against === "HEAD" ? "This repository has no commits yet, so there is nothing to compare with." : `No commit or branch is named ${against}.`;
      const diffArgs = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--ignore-submodules=all"];
      const target = [commit.out.trim(), "--", only];
      const [status, names] = await Promise.all([
        git(root, ["status", "--porcelain", "--no-renames", "--untracked-files=all", "--ignore-submodules=all", "-z", "--", only], config, signal),
        git(root, [...diffArgs, "--name-only", "-z", ...target], config, signal),
      ]);
      if (status.code || names.code) throw new Error("Git could not read the changes.");
      const changed = names.out.split("\0").filter(Boolean);
      const entries = status.out.split("\0").filter(Boolean);
      if (changed.length + entries.length > MAX_FILES) throw new Error("Too many files changed to read at once. Ask for one folder.");
      for (const file of changed) if (!await plain(root, file)) throw new Error(`${file} is a link or not a regular file, so the change is not read. Ask for another path.`);
      const listed: string[] = [];
      for (const entry of entries) if (await plain(root, entry.slice(3))) listed.push(entry);
      const diff = await git(root, [...diffArgs, ...target], config, signal);
      if (diff.code) throw new Error("Git could not read the changes.");
      if (!listed.length && !diff.out) return "No changes.";
      const cut = diff.out.length - MAX_DIFF_CHARS;
      return `Changed files:\n${listed.join("\n").slice(0, 20_000) || "(none since the last commit)"}\n\nDiff against ${against}:\n${diff.out.slice(0, MAX_DIFF_CHARS) || "(none)"}`
        + (cut > 0 ? `\n[cut: ${cut} more characters. Ask for one path at a time.]` : "");
    },
  });
}
