// What a bot did, in words: its steps in a chat and its action history, the same on the desktop and the phone.
import type { AuditEntry } from "@opendual/protocol";
import { connectChoices } from "@opendual/protocol/connect";
import { appAction, approvalTitle, siteOf } from "./counterpart.ts";
import { words } from "./text.ts";

function pathOf(input: unknown): string | undefined {
  const path = (input as { path?: unknown } | null)?.path;
  return typeof path === "string" && path ? path : undefined;
}

const verbs: Record<string, (path: string | undefined, input: unknown) => string> = {
  list_files: (path) => path ? `Listed ${path}` : "Listed project files",
  git_changes: () => "Read the code changes",
  read_file: (path, input) => (input as { search?: unknown } | null)?.search ? `Searched ${!path || path === "." ? "project files" : path}` : `Read ${path ?? "a file"}`,
  write_file: (path, input) => `${(input as { edits?: unknown } | null)?.edits ? "Edited" : "Wrote"} ${path ?? "a file"}`,
  remember: () => "Saved a fact to memory",
  forget: () => "Forgot a fact",
  recall: () => "Searched its memory",
  current_time: () => "Checked the time",
  web_search: () => "Searched the web",
  research_many: (_path, input) => { const { things } = (input ?? {}) as { things?: unknown }; return `Researched ${Array.isArray(things) ? `${things.length} things` : "several things"} side by side`; },
  web_fetch: (_path, input) => `Opened a page on ${siteOf(input)}`,
  browser_open: (_path, input) => `Opened ${siteOf(input)} in its browser`,
  browser_look: () => "Read a page in its browser",
  browser_click: () => "Clicked on a page",
  browser_type: () => "Typed on a page",
  browser_select: () => "Chose from a list on a page",
  browser_move: () => "Moved around a page",
  browser_file: (_path, input) => `Read ${words(String((input as { name?: unknown } | null)?.name ?? "a file"))} from its downloads`,
  browser_confirm: (_path, input) => `Pressed “${words(String((input as { button?: unknown } | null)?.button ?? "a button"))}”`,
  browser_sign_in: () => "Asked you to use its browser",
  find_app_actions: () => "Looked up what it can do in an app",
  read_from_app: (_path, input) => `Used an app: ${appAction(input)}`,
  act_in_app: (_path, input) => `Used an app: ${appAction(input)}`,
  write_note: () => "Saved a note",
  read_notes: () => "Read your notes",
  watch_page: (_path, input) => `Started watching ${siteOf(input)}`,
  schedule_routine: () => "Scheduled a routine",
  remind_me: () => "Set a reminder",
  prepare_meeting: () => "Scheduled meeting prep",
  record_commitment: () => "Recorded a promise",
  run_shell: () => "Ran a command",
  connect_app: (_path, input) => { const { found } = connectChoices(input); return found.length ? `Offered to connect ${found.map((item) => item.kind === "app" ? item.app.name : item.server.title).join(", ")}` : "Looked for an app to connect"; },
  opendual_status: () => "Checked OpenDual",
  opendual_help: () => "Read OpenDual's guide",
};

/** One tool call in plain words: "Wrote reports/week.md". */
export const stepLabel = (tool: string, input: unknown): string =>
  (Object.hasOwn(verbs, tool) ? verbs[tool] : undefined)?.(pathOf(input), input) ?? words(tool);

const ran = ({ result }: AuditEntry) => result === "allowed" || result === "approved";

/** "Wrote reports/week.md" for something it did, "Not done: Dev wants to write reports/week.md" for something it did not get to do. */
export function auditTitle(entry: AuditEntry, name: string): string {
  if (ran(entry)) return stepLabel(entry.tool, entry.input);
  return `Not done: ${approvalTitle({ tool: entry.tool, input: entry.input } as Parameters<typeof approvalTitle>[0], name)}`;
}

/** Who or what decided, and how it ended. */
export function auditNote(entry: AuditEntry): { text: string; warn: boolean } {
  const decided: Record<string, string> = {
    allowed: entry.grant ? `Always allowed in ${entry.grant}` : "Allowed by your approval rules", approved: "You approved it",
    rejected: "You declined it", expired: "You did not answer in time", denied: "Your approval rules do not allow it", stopped: "Stopped before you answered",
  };
  const text = decided[entry.result] ?? entry.result;
  if (!ran(entry)) return { text, warn: true };
  if (entry.outcome === "done") return { text, warn: false };
  return { text: `${text} · ${entry.outcome === "failed" ? "It failed" : "It may not have finished"}`, warn: true };
}
const started: Record<string, string> = { schedule: "Automation", connector: "App event", hand_off: "Live conversation" };
/** What started it, when that was not the owner. */
export const auditOrigin = ({ origin }: AuditEntry): string | undefined => started[origin];
