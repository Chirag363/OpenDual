import { expect, it } from "vitest";
import { z } from "zod";
import { replyChecker, type CallRecord } from "../src/reply-checks.ts";
import { defineTool } from "../src/tools.ts";

const mail = defineTool({ name: "read_mail", description: "Read mail", actionClass: "read", input: z.object({}), run: () => "" });
const check = replyChecker([{ words: /\b(?:e-?mails?|gmail)\b/iu, covers: ({ name }) => name === "read_mail", looked: ["status"] }]);
const found = (reply: string, calls: CallRecord[] = [], offered = [mail]) => check({ reply, offered, calls })?.check;
const read: CallRecord = { tool: "read_mail", ok: true, changes: false };
const saved: CallRecord = { tool: "save", ok: true, changes: true };

it.each([
  "✅ Created", "✅ **Scheduled** for 9 AM.", "I've added it to your list.", "I have just sent the email to Ana.", "Done.\n\nI scheduled it for Friday.",
  "The reminder has been created.", "Saved.",
])("flags a claim when nothing changed: %s", (reply) => {
  expect(found(reply, [read])).toBe("claimed");
  expect(found(reply, [{ ...saved, ok: false }])).toBe("claimed");
  expect(found(reply, [saved])).toBeUndefined();
});

it.each([
  "I haven't created anything yet.", "I sent that yesterday.", "Once I've added it, you'll see it here.", "Should I say I have sent it?",
  "> I have sent the report", "```\nSaved.\n```", "You have three updated documents.", "The file was last changed on Monday.",
])("leaves alone a reply that claims nothing new: %s", (reply) => expect(found(reply)).toBeUndefined());

it.each(["I'll check your calendar.", "Sure. Let me look into that…", "Two things matter here.\nI will now search for it."])(
  "flags a reply that ends on a promise: %s", (reply) => expect(found(reply)).toBe("promised"));

it.each([
  "I'll check it every morning at 7.", "If you share the file, I'll read it.", "Let me check.\nIt is on Friday.", "Shall I check it?", "Let me know which one you prefer.",
])("leaves alone a promise that is not about now: %s", (reply) => expect(found(reply)).toBeUndefined());

it.each(["I can't access your Gmail here.", "Gmail isn't accessible in this session.", "I don't have access to your email.", "I can’t read your emails.", "I'm unable to open your Gmail.", "I have no access to your email."])(
  "flags a denial of something a tool covers, until it was tried: %s", (reply) => {
    expect(found(reply)).toBe("denied");
    expect(found(reply, [{ ...read, ok: false }])).toBeUndefined();
    expect(found(reply, [{ tool: "status", ok: true, changes: false }])).toBeUndefined();
    expect(found(reply, [], [])).toBeUndefined();
  });

it("leaves alone a denial no tool covers", () => {
  expect(found("I can't see your screen.")).toBeUndefined();
  expect(found("A service account usually can't access personal Gmail.")).toBeUndefined(); // about something else
  expect(found("OpenDual can't run on a VPS yet.")).toBeUndefined();
});

it("does not tell the model to repeat an action that may have gone through", () => {
  const note = (calls: CallRecord[]) => check({ reply: "I have sent it.", offered: [mail], calls })?.note;
  expect(note([])).toContain("do it now");
  expect(note([{ ...saved, ok: false }])).toContain("may or may not have gone through");
  expect(note([{ ...saved, ok: false }])).not.toContain("do it now");
});

it("stays fast on a very long odd reply", () => {
  const started = performance.now();
  for (const part of ["✅ ", "I have just ", "I can't ", "*", "`"]) found(part.repeat(30_000));
  expect(performance.now() - started).toBeLessThan(2_000);
});
