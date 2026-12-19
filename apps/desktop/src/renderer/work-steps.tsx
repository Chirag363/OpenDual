import { useState } from "react";
import { ChevronDown, CircleAlert, CircleCheck, LoaderCircle, ShieldQuestion } from "lucide-react";
import type { StreamEvent } from "@opendual/protocol";
import { appAction, siteOf, words } from "@opendual/conversation";

export interface Step {
  id: string;
  label: string;
  detail?: string;
  state: "running" | "done" | "failed" | "asking" | "declined";
}

function pathOf(input: unknown): string | undefined {
  const path = (input as { path?: unknown } | null)?.path;
  return typeof path === "string" && path ? path : undefined;
}

const verbs: Record<string, (path: string | undefined, input: unknown) => string> = {
  list_files: (path) => path ? `Listed ${path}` : "Listed project files",
  git_changes: () => "Read the code changes",
  read_file: (path) => `Read ${path ?? "a file"}`,
  write_file: (path) => `Wrote ${path ?? "a file"}`,
  remember: () => "Saved a fact to memory",
  forget: () => "Forgot a fact",
  recall: () => "Searched its memory",
  current_time: () => "Checked the time",
  web_fetch: (_path, input) => `Opened a page on ${siteOf(input)}`,
  find_app_actions: () => "Looked up what it can do in an app",
  read_from_app: (_path, input) => `Used an app: ${appAction(input)}`,
  act_in_app: (_path, input) => `Used an app: ${appAction(input)}`,
  write_note: () => "Saved a note",
  read_notes: () => "Read your notes",
  schedule_routine: () => "Scheduled a routine",
  remind_me: () => "Set a reminder",
  prepare_meeting: () => "Scheduled meeting prep",
  record_commitment: () => "Recorded a promise",
  run_shell: () => "Ran a command",
  opendual_status: () => "Checked OpenDual",
  opendual_help: () => "Read OpenDual's guide",
};

/** One tool call in plain words: "Wrote reports/week.md". */
export const stepLabel = (tool: string, input: unknown): string =>
  (Object.hasOwn(verbs, tool) ? verbs[tool] : undefined)?.(pathOf(input), input) ?? words(tool);

/** What the counterpart did in one run, in order: each tool call, with its outcome. */
export function workSteps(events: readonly StreamEvent[], runId: string, waiting = false): Step[] {
  const steps = new Map<string, Step>();
  for (const { runId: owner, data } of events) {
    if (owner !== runId || data.type !== "harness.event") continue;
    const item = data.event;
    if (item.type === "tool.call") {
      steps.set(item.callId, { id: item.callId, label: stepLabel(item.tool, item.input), state: "running" });
    } else if (item.type === "policy.decision") {
      const step = steps.get(item.callId);
      if (!step) continue;
      if (item.result !== "approved" && item.result !== "allowed") { step.state = "declined"; step.detail = words(item.result); }
    } else if (item.type === "tool.result") {
      const step = steps.get(item.callId);
      if (step && step.state !== "declined") step.state = item.isError ? "failed" : "done";
    }
  }
  const list = [...steps.values()];
  // The policy event comes only after the owner answers, so a pending approval marks the call still running.
  const last = list.findLast(({ state }) => state === "running");
  if (waiting && last) last.state = "asking";
  return list;
}

function summary(steps: Step[]): string {
  const reads = steps.filter(({ label }) => label.startsWith("Read ")).length;
  const parts = [`${steps.length} ${steps.length === 1 ? "step" : "steps"}`];
  if (reads) parts.push(`read ${reads} ${reads === 1 ? "file" : "files"}`);
  if (steps.some(({ state }) => state === "asking")) parts.push("waiting for you");
  return parts.join(" · ");
}

const icons = { running: LoaderCircle, done: CircleCheck, failed: CircleAlert, asking: ShieldQuestion, declined: CircleAlert };

export function WorkSteps({ events, runId, live, waiting }: { events: readonly StreamEvent[]; runId: string; live: boolean; waiting: boolean }) {
  const steps = workSteps(events, runId, waiting);
  const [open, setOpen] = useState(live);
  if (!steps.length) return null;
  return (
    <section className="work-steps" aria-label="Work steps">
      <button type="button" className="work-summary" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {live ? <LoaderCircle className="spin" aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
        <span>{live ? "Working" : "Worked through"} {summary(steps)}</span>
        <ChevronDown className={open ? "flip" : undefined} aria-hidden="true" />
      </button>
      {open && <ol>
        {steps.map((step) => {
          const Icon = icons[step.state];
          return <li key={step.id} data-state={step.state}>
            <Icon className={step.state === "running" ? "spin" : undefined} aria-hidden="true" />
            <span>{step.label}</span>{step.detail && <em>{step.detail}</em>}
          </li>;
        })}
      </ol>}
    </section>
  );
}
