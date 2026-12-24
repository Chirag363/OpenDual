// How automations read in words, the same on the desktop and the phone.
import type { OwnerRoutine } from "@opendual/protocol";
import { endingText } from "./index.ts";

export type CronRoutine = Extract<OwnerRoutine, { kind: "cron" }>;
export type OneOff = Exclude<OwnerRoutine, CronRoutine>;
export const weekDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const date = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function scheduleFor(clock: string, repeat: string) {
  const [hour, minute] = clock.split(":").map(Number);
  return `${minute} ${hour} * * ${repeat}`;
}

export function suggestion(template?: string) {
  if (template === "senior-developer") return { repeat: "5", prompt: "Draft a weekly project summary from our chat. Include progress, blockers and next steps." };
  if (template === "researcher") return { repeat: "1", prompt: "Summarize this week's research from our chat and list open questions." };
  return { repeat: "*", prompt: "Prepare my daily briefing from our chat. Highlight priorities and anything waiting for me." };
}

/** A short human reading of a cron schedule, falling back to the expression when the picker cannot phrase it. */
export function describeCron(cron: string) {
  const [minute = "", hour = "", dayOfMonth = "", month = "", dayOfWeek = ""] = cron.split(/\s+/);
  if (dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    const minutes = /^(?:\*|\d+-59)\/(\d+)$/.exec(minute)?.[1];
    const hours = /^\*\/(\d+)$/.exec(hour)?.[1];
    if (minutes && hour === "*") return `Every ${minutes} minutes`;
    if (/^\d+$/.test(minute) && (hour === "*" || hours)) return hours ? `Every ${hours} hours` : "Every hour";
  }
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour)) return cron;
  const clock = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
  if (dayOfMonth !== "*" || month !== "*") return `Custom · ${cron}`;
  const repeat = dayOfWeek === "*" ? "Every day" : dayOfWeek === "1-5" ? "Weekdays"
    : /^[0-6]$/.test(dayOfWeek) ? `Every ${weekDays[Number(dayOfWeek)]}` : cron;
  return `${repeat} · ${clock}`;
}

/** The picker state for an existing cron schedule, or undefined when only a raw expression can show it. */
export function cronForPicker(cron: string): { clock: string; repeat: string } | undefined {
  const [minute = "", hour = "", dayOfMonth = "", month = "", dayOfWeek = ""] = cron.split(/\s+/);
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour) || dayOfMonth !== "*" || month !== "*") return;
  if (dayOfWeek !== "*" && dayOfWeek !== "1-5" && !/^[0-6]$/.test(dayOfWeek)) return;
  return { clock: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`, repeat: dayOfWeek };
}

/** Fallback title from the start of the prompt so unnamed automations never duplicate the counterpart name. */
export function promptTitle(prompt: string): string {
  const clean = prompt.trim().replace(/\s+/g, " ");
  if (clean.length <= 56) return clean || "Automation";
  const cut = clean.slice(0, 56).replace(/\s+\S*$/, "");
  return `${cut || clean.slice(0, 56)}…`;
}

/** Plain-language schedule: "Every day at 7:00 AM". One it has no words for is only called custom. */
export function plainSchedule(cron: string): string {
  const inWords = () => { const text = describeCron(cron); return text.includes(cron) ? "Custom schedule" : text; };
  const [minute = "", hour = "", dayOfMonth = "", month = "", dayOfWeek = ""] = cron.split(/\s+/);
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour) || dayOfMonth !== "*" || month !== "*") return inWords();
  const sample = new Date(2026, 0, 1, Number(hour), Number(minute));
  const clock = time.format(sample);
  const repeat = dayOfWeek === "*" ? "Every day" : dayOfWeek === "1-5" ? "Weekdays"
    : /^[0-6]$/.test(dayOfWeek) ? `Every ${weekDays[Number(dayOfWeek)]}` : undefined;
  return repeat ? `${repeat} at ${clock}` : inWords();
}

/** Relative day label for the next run: "today", "tomorrow", or a short date. */
export function nextDayLabel(dueAt: number, now = Date.now()): string {
  const startOfDay = (ms: number) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diffDays = Math.round((startOfDay(dueAt) - startOfDay(now)) / 86_400_000);
  if (diffDays === 0) return "today";
  if (diffDays === 1) return "tomorrow";
  return date.format(dueAt);
}

/** How an automation's last run went, and what it may do by itself. `own`: it runs in a chat with the default Dual. */
export function routineFacts(routine: CronRoutine, last: string | null, own: boolean): { result: string; access: string } {
  const { watch } = routine;
  return {
    result: watch ? `Checked ${watch.checkedAt ? `${nextDayLabel(watch.checkedAt)} at ${time.format(watch.checkedAt)}` : "not yet"}`
      : last ? `Last: ${endingText(last)}` : "No runs yet",
    access: watch ? `Watches ${URL.canParse(watch.url) ? new URL(watch.url).hostname : "a page"}` : routine.saves ? "Can save project files"
      : !routine.actions && (routine.draftOnly || !own) ? "Drafts only" : "Tools allowed",
  };
}

/** The owner-facing line for one-off scheduled work, unwrapping the instructions the scheduler stores. */
export function oneOffText(routine: OneOff): { label: string; text: string } {
  if (routine.kind === "meeting") return { label: "Meeting prep", text: routine.meeting.title };
  let text = routine.prompt;
  try {
    const tail = JSON.parse(routine.prompt.slice(routine.prompt.lastIndexOf("\n") + 1)) as unknown;
    if (typeof tail === "string") text = tail;
    else if (tail && typeof tail === "object" && "what" in tail && typeof tail.what === "string") text = tail.what;
  } catch {
    // The stored prompt is not the wrapped form; show it as it is.
  }
  return { label: routine.kind === "reminder" ? "Reminder" : "Follow-up", text };
}

export const skipped = {
  unavailable: "Could not read this account. Check the connection in Settings.",
  access: "Check account access and read permissions.",
  model: "Choose an API model for this chat.",
  archived: "Skipped while archived",
  paused: "Skipped while its bot was paused",
  "daily-limit": "Skipped because its bot used up its daily tokens",
  "previous-active": "Skipped because the previous request was still in progress",
  "counterpart-limit": "This bot reached its daily limit",
  "host-limit": "This computer reached its daily limit",
};
