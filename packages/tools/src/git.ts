// What changed in the workspace's Git repository, read-only. A repository's own config can name programs for Git to
// run (filters, fsmonitor, external diffs), so every one of those is switched off: looking at a change runs nothing.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { defineTool, type Tool } from "@opendual/core/tools";
import { z } from "zod";
import { childEnv } from "./shell.ts";
import { workspaceParts } from "./workspace.ts";

const MAX_DIFF_CHARS = 60_000;
const TIMEOUT_MS = 20_000;

function git(root: string, args: string[], config: Record<string, string>, signal: AbortSignal): Promise<{ code: number; out: string }> {
  // Inherited GIT_* variables could point Git at another repository or program.
  const env = Object.fromEntries(Object.entries(childEnv()).filter(([name]) => !/^GIT_/i.test(name)));
  const settings = Object.entries({ "core.fsmonitor": "false", "core.quotePath": "false", ...config });
  settings.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return new Promise((resolve, reject) => {
    // -C, not cwd: Windows looks for git.exe in the working folder first, and a project may hold anything.
    execFile("git", ["--no-pager", "-C", root, ...args], {
      env: {
        ...env, GIT_CONFIG_COUNT: String(settings.length), GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1",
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

/** Empty values for every filter program the config names, so comparing files never starts one. */
async function withoutFilters(root: string, signal: AbortSignal): Promise<Record<string, string>> {
  const { out } = await git(root, ["config", "--null", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"], {}, signal);
  return Object.fromEntries(out.split("\0").filter(Boolean).map((key) => [key, key.endsWith(".required") ? "false" : ""]));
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
      const top = await git(root, ["rev-parse", "--show-toplevel"], {}, signal);
      if (top.code) return "This folder is not a Git repository, or Git does not trust its owner.";
      // core.worktree can name any folder; only a repository that really holds the workspace is read.
      const within = relative(await realpath(top.out.trim()), root);
      if (within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within)) throw new Error("The repository's files are outside the workspace.");
      const config = await withoutFilters(root, signal);
      const commit = await git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${against}^{commit}`], config, signal);
      if (commit.code) return against === "HEAD" ? "This repository has no commits yet, so there is nothing to compare with." : `No commit or branch is named ${against}.`;
      const status = await git(root, ["status", "--short", "--untracked-files=all", "--ignore-submodules=all", "--", only], config, signal);
      const diff = await git(root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=all", "--relative",
        commit.out.trim(), "--", only], config, signal);
      if (status.code || diff.code) throw new Error("Git could not read the changes.");
      if (!status.out && !diff.out) return "No changes.";
      const cut = diff.out.length - MAX_DIFF_CHARS;
      return `Changed files:\n${status.out.slice(0, 20_000) || "(none since the last commit)\n"}\nDiff against ${against}:\n${diff.out.slice(0, MAX_DIFF_CHARS) || "(none)"}`
        + (cut > 0 ? `\n[cut: ${cut} more characters. Ask for one path at a time.]` : "");
    },
  });
}
