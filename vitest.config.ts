import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
    setupFiles: ["./apps/host/test/stub-windows-acl.ts"],
    // Many tests start programs of their own (node, shells, PowerShell). With a worker on every core those programs
    // wait for a turn long enough to miss real time limits. Half the cores takes about as long and leaves them room.
    maxWorkers: "50%",
  },
});
