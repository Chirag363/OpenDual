import type { MessageParam } from "@opendual/core/types";
import { expect, it } from "vitest";
import { fixtureFromRun, leaks, redactInput, redactor, stringsIn } from "../evals/redact.ts";
import { scenarioSchema, score } from "../evals/scenario.ts";
import { runScenario } from "../evals/world.ts";

const known = [{ value: "Priya Raman", as: "Sam" }, { value: "Priya", as: "Sam" }, { value: "C:\\Users\\priya", as: "[private]" }];

it("replaces identifiers the same way each time and leaves nothing a scan finds", () => {
  const redact = redactor(known);
  const text = redact([
    "Priya, mail ravi.k@corp.example and RAVI.K@corp.example about https://docs.google.com/d/1AbC/edit?usp=x.",
    "Event 3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b, call +91 98765 43210, token sk-abc123def456ghi789, file C:\\Users\\priya\\notes.md.",
    "Again https://docs.google.com/d/1AbC/edit?usp=x and id 18c2f9a7b3d4e5f60718293a.",
  ].join("\n"));
  expect(text).toBe([
    "Sam, mail person1@example.com and person1@example.com about https://example.com/1.",
    "Event id1, call [phone], token id2, file [private]\\notes.md.",
    "Again https://example.com/1 and id id3.",
  ].join("\n"));
  expect(leaks(text, known.map(({ value }) => value))).toEqual([]);
  expect(leaks("Hi Priya, see https://evil.example/x from a@b.co with Bearer abcdefghijkl, run 3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b", ["Priya"]).sort())
    .toEqual(["a key or token", "a known name or folder", "a link", "an email address", "an id"]);
});

it("redacts inside a tool call's input, whatever JSON would escape", () => {
  const input = redactInput({ path: "C:\\Users\\priya\\a.md", phone: 919876543210, limit: 20, all: true, to: ["ravi.k@corp.example\nhi"] }, redactor(known));
  expect(input).toEqual({ path: "[private]\\a.md", phone: 0, limit: 20, all: true, to: ["person1@example.com\nhi"] });
  expect(leaks(stringsIn({ deep: [{ path: "C:\\Users\\priya\\a.md" }] }), ["C:\\Users\\priya"])).toEqual(["a known name or folder"]);
});

it("builds a scenario from a stored run that replays with its own model turns", async () => {
  const messages: MessageParam[] = [
    { role: "user", content: "Priya here: what did ravi.k@corp.example send?" },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read_from_app", input: { query: "from:ravi.k@corp.example" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "Subject: Q3 numbers https://sheets.example/abc" }] }] },
    { role: "assistant", content: [{ type: "text", text: "Ravi sent the Q3 numbers: https://sheets.example/abc" }] },
  ];
  const fixture = scenarioSchema.parse(fixtureFromRun(messages, { id: "q3-numbers", about: "Reads the mail it was asked about.", timeZone: "Asia/Kolkata", redact: redactor(known) }));
  expect(fixture.turns).toEqual([{ text: "Sam here: what did person1@example.com send?" }]);
  expect(fixture.standIns.read_from_app?.result).toBe("Subject: Q3 numbers https://example.com/1");
  expect(fixture.scripted).toEqual([
    { calls: [{ name: "read_from_app", input: { query: "from:person1@example.com" } }] },
    { text: "Ravi sent the Q3 numbers: https://example.com/1" },
  ]);
  expect(leaks(JSON.stringify(fixture), known.map(({ value }) => value))).toEqual([]);
  expect(score(fixture, await runScenario(fixture, { runMs: 10_000 }))).toEqual([]);
  expect(() => fixtureFromRun(messages.slice(1), { id: "x", about: "x", timeZone: "UTC", redact: (text) => text })).toThrow(/owner/);
}, 20_000);
