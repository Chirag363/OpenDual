// Runs before every test file (see vitest.config.ts). On Windows, restricting a data directory starts PowerShell:
// about 0.8 s alone, but up to 3 s each while the suite's files start in parallel, so a test that starts a host and
// a companion could spend its whole time limit there. Tests that need the real step call vi.unmock on this module.
import { vi } from "vitest";

vi.mock("../src/windows-acl.ts", () => ({ restrictWindowsAccess: () => {} }));
