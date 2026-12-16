// The default Dual's instructions, and the small tools every install has: the time and the owner's notes.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineTool } from "@opendual/core/tools";
import { z } from "zod";

export const REPLY_STYLE = "Reply directly in the first person. Skip the self-introduction unless asked.";
export const ASSISTANT_SYSTEM = `You are the owner's personal assistant. ${REPLY_STYLE} Be brief. Use tools when they help. `
  + "When asked what you can do, go by the tools you have now, in plain words.";

const NOTES_CHARS = 40_000;

export const timeTool = defineTool({
  name: "current_time",
  description: "The current date and time, with the owner's time zone.",
  actionClass: "read",
  input: z.object({}),
  run: () => `${new Date().toString()} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
});

export function assistantTools(dataDir: string) {
  const file = join(dataDir, "notes.md");
  return [
    timeTool,
    defineTool({
      name: "write_note",
      description: "Append a note to the owner's notes.",
      actionClass: "write",
      input: z.object({ text: z.string().min(1).describe("The note to save") }),
      run: ({ text }, { signal }) => {
        signal.throwIfAborted();
        appendFileSync(file, `- ${new Date().toISOString()} ${text}\n`, { mode: 0o600 });
        return "Saved.";
      },
    }),
    defineTool({
      name: "read_notes",
      description: "Read the notes saved for the owner, oldest first, each with the time it was saved.",
      actionClass: "read",
      input: z.object({}),
      run: () => {
        let notes: string;
        try {
          notes = readFileSync(file, "utf8");
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ENOENT") return "No notes saved yet.";
          throw new Error("The notes could not be read."); // Node's own message names the data folder
        }
        // ponytail: the newest notes only; add a search when someone outgrows it.
        return notes.length > NOTES_CHARS ? `[older notes not shown]\n${notes.slice(-NOTES_CHARS)}` : notes;
      },
    }),
  ];
}
