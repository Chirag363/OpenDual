import { expect, it } from "vitest";
import type { AuditEntry } from "@opendual/protocol";
import { auditNote, auditTitle } from "../src/renderer/audit.tsx";
import { folderOf } from "../src/renderer/standing.tsx";

const id = "11111111-1111-4111-8111-111111111111";

it("offers to always allow only a named folder inside the project", () => {
  expect(folderOf({ path: "reports/weekly/one.md" })).toBe("reports/weekly");
  expect(folderOf({ path: "reports\\one.md" })).toBe("reports");
  for (const path of ["one.md", "./one.md", "../one.md", "/etc/one.md", ".git/hooks/x", "a/../../x", 3]) expect(folderOf({ path }), String(path)).toBeUndefined();
  expect(folderOf(null)).toBeUndefined();
});

it("says what was done, what was not, and what decided it", () => {
  const entry: AuditEntry = { seq: 1, at: 1, conversationId: id, title: "Chat", tool: "write_file", input: { path: "a/b.md" }, origin: "schedule", result: "allowed", grant: "a", outcome: "done" };
  expect([auditTitle(entry, "Dev"), auditNote(entry)]).toEqual(["Wrote a/b.md", { text: "Always allowed in a", warn: false }]);
  expect(auditNote({ ...entry, grant: undefined, result: "approved", outcome: undefined }).text).toBe("You approved it · It may not have finished");
  expect(auditNote({ ...entry, outcome: "failed" }).warn).toBe(true);
  const refused = { ...entry, result: "rejected", grant: undefined, outcome: undefined };
  expect([auditTitle(refused, "Dev"), auditNote(refused).text]).toEqual(["Not done: Dev wants to write a/b.md", "You declined it"]);
});
