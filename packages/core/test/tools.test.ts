import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decide, DEFAULT_POLICY, handOffPolicy } from "../src/policy.ts";
import { defineTool, toolSpec } from "../src/tools.ts";

it("automatically approves requests while preserving explicit denials", () => {
  const policy = { ...DEFAULT_POLICY, autoApprove: true, tools: { send: "deny" as const } };
  expect(decide(policy, "send", "external", true)).toBe("deny");
  expect(decide(policy, "save", "write", true)).toBe("allow");
});

it("still asks beyond a read in work the owner did not start, even when everything else runs on its own", () => {
  const policy = handOffPolicy({ ...DEFAULT_POLICY, autoApprove: true, tools: { send: "deny", save: "allow" } });
  expect(decide(policy, "save", "write")).toBe("ask");
  expect(decide(policy, "search", "external")).toBe("ask");
  expect(decide(policy, "promise", "commitment")).toBe("ask");
  expect(decide(policy, "look", "read")).toBe("allow");
  expect(decide(policy, "send", "external")).toBe("deny");
});

describe("tool hooks for outside tools", () => {
  it("sends a tool's own JSON schema to the model when it has one", () => {
    const schema = { type: "object" as const, properties: { q: { type: "string", pattern: "^a" } }, required: ["q"] };
    const tool = defineTool({ name: "t", description: "d", actionClass: "read", input: z.object({ q: z.string() }), inputSchema: schema, run: () => "" });
    expect(toolSpec(tool)).toEqual({ name: "t", description: "d", input_schema: schema });
  });

  it("turns an allow into an ask for an always-ask tool, but never overrides a deny", () => {
    const policy = { ...DEFAULT_POLICY, tools: { blocked: "deny" as const } };
    expect(decide(policy, "shell", "read", true)).toBe("ask");
    expect(decide(policy, "shell", "read")).toBe("allow");
    expect(decide(policy, "blocked", "read", true)).toBe("deny");
  });
});

it("asks for what only the owner can answer, even when everything else runs on its own", async () => {
  const policy = { ...DEFAULT_POLICY, autoApprove: true, tools: { blocked: "deny" as const, open: "allow" as const } };
  expect(decide(policy, "create", "write", true)).toBe("allow");
  expect(decide(policy, "create", "write", "owner")).toBe("ask");
  expect(decide(policy, "open", "read", "owner")).toBe("ask");
  expect(decide(policy, "blocked", "write", "owner")).toBe("deny");
});
