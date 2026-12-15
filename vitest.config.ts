import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: ["./apps/host/test/stub-windows-acl.ts"] },
});
