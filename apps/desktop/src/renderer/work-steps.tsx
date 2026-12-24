import { useEffect, useState } from "react";
import { ChevronDown, CircleAlert, CircleCheck, Images, LoaderCircle, ShieldQuestion } from "lucide-react";
import type { StreamEvent } from "@opendual/protocol";
import { appAction, siteOf, words } from "@opendual/conversation";
import { connectChoices } from "@opendual/protocol/connect";

export interface Step {
  id: string;
  label: string;
  detail?: string;
  state: "running" | "done" | "failed" | "asking" | "declined";
}

export interface GroupedStep {
  id: string;
  label: string;
  rawLabel: string;
  count: number;
  detail?: string;
  state: Step["state"];
}

/** Hide internal connector account aliases (such as `gmail_name-name`) in the compact step list. */
export function compactStepLabel(label: string): string {
  return label
    .replace(/\s+\[[a-z0-9]+_[a-z0-9-]+\]/gi, "")
    .replace(/\s+in\s+[a-z0-9]+_[a-z0-9-]+/gi, "")
    .replace(/\s+\([a-z0-9]+_[a-z0-9-]+\)/gi, "")
    .trim();
}

/** Extract an internal account alias (`gmail_name-name`) when details are opened. */
function stepAlias(label: string): string | undefined {
  return label.match(/(?:\[|\(|\bin\s+)([a-z0-9]+_[a-z0-9-]+)(?:\]|\)|\b)/i)?.[1];
}

/** Group identical repeated steps: "Searched Gmail, 3 times". */
export function groupSteps(steps: readonly Step[]): GroupedStep[] {
  const groups: GroupedStep[] = [];
  for (const step of steps) {
    const label = compactStepLabel(step.label);
    const existing = groups.find((g) => g.label === label && g.state === step.state && g.detail === step.detail);
    if (existing) {
      existing.count += 1;
    } else {
      groups.push({ id: step.id, label, rawLabel: step.label, count: 1, detail: step.detail, state: step.state });
    }
  }
  return groups;
}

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

/** Whether it did something in its browser, which has pictures. */
export const hasReplay = (events: readonly StreamEvent[], runId: string): boolean => events.some(({ runId: owner, data }) =>
  owner === runId && data.type === "harness.event" && data.event.type === "tool.call" && /^browser_(?:open|click|type|select|move|confirm)$/.test(data.event.tool));

const icons = { running: LoaderCircle, done: CircleCheck, failed: CircleAlert, asking: ShieldQuestion, declined: CircleAlert };

export function WorkSteps({ events, runId, live, waiting, replay }: { events: readonly StreamEvent[]; runId: string; live: boolean; waiting: boolean; replay?: () => void }) {
  const steps = workSteps(events, runId, waiting);
  const grouped = groupSteps(steps);
  const [open, setOpen] = useState(live);
  useEffect(() => {
    if (!live) setOpen(false);
  }, [live]);
  if (!steps.length) return null;
  return (
    <section className="work-steps" aria-label="Work steps">
      <button type="button" className="work-summary" data-live={live ? "true" : undefined} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {live ? <LoaderCircle className="spin" aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
        <span>{live ? "Working" : "Worked through"} {summary(steps)}</span>
        <ChevronDown className={open ? "flip" : undefined} aria-hidden="true" />
      </button>
      {replay && !live && hasReplay(events, runId) && <button type="button" className="work-summary" onClick={replay}><Images aria-hidden="true" /><span>Replay</span></button>}
      {open && <ol>
        {grouped.map((step) => {
          const Icon = icons[step.state];
          const text = step.count > 1 ? `${step.label}, ${step.count} times` : step.label;
          const alias = stepAlias(step.rawLabel);
          return <li key={step.id} data-state={step.state}>
            <Icon className={step.state === "running" ? "spin" : undefined} aria-hidden="true" />
            <span>{text}{alias && <small className="step-alias"> · {alias}</small>}</span>
            {step.detail && <em>{step.detail}</em>}
          </li>;
        })}
      </ol>}
    </section>
  );
}
