// How a plan's limits read in words, the same on the desktop and the phone.
import type { ServiceUsage } from "@opendual/protocol";

/** "5-hour limit" or "Weekly limit" for a window of so many minutes. */
export function limitName(minutes: number | null): string {
  if (!minutes) return "Limit";
  if (minutes === 10_080) return "Weekly limit";
  const [size, unit] = minutes % 1_440 === 0 ? [minutes / 1_440, "day"] : minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return size === 1 ? { day: "Daily limit", hour: "Hourly limit", minute: "Limit a minute" }[unit]! : `${size}-${unit} limit`;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export function resetText(resetsAt: number | null, now: number): string {
  if (resetsAt === null) return "";
  if (resetsAt <= now) return "Resets now";
  return new Date(resetsAt).toDateString() === new Date(now).toDateString() ? `Resets at ${clock.format(resetsAt)}` : `Resets ${day.format(resetsAt)}`;
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const tokensText = ({ today, month }: { today: number; month: number }) =>
  month ? `${compact.format(today)} tokens today · ${compact.format(month)} in 30 days` : "No tokens recorded in the last 30 days";

/**
 * The few words beside a message box: what is left of each limit, or the credits and what was spent today. `cost` is
 * today's estimate, where there is one; without it the tokens say how much was used.
 */
export function usageNow({ limits, amounts, tokens }: ServiceUsage, cost?: string): string {
  if (limits.length) return limits.map(({ minutes, usedPercent }) => `${limitName(minutes).replace(/ limit$/, "")} ${100 - Math.round(usedPercent)}% left`).join(" · ");
  const told = amounts.slice(0, 2).map(({ label, value }) => `${label} ${value}`);
  if (!amounts.some(({ label }) => label.startsWith("Spent"))) told.push(`${cost ?? `${compact.format(tokens.today)} tokens`} today`);
  return told.join(" · ");
}
/** The same, with when each limit starts over. */
export const usageDetail = (usage: ServiceUsage, now: number, cost?: string): string => usage.limits.length
  ? usage.limits.map((limit) => `${usageNow({ ...usage, limits: [limit] })}. ${resetText(limit.resetsAt, now)}`.trim()).join("\n") : usageNow(usage, cost);
/** What to show after another read: one that could not reach the plan has no limits, and does not replace those known. */
export const keepLimits = (last: ServiceUsage | undefined, next: ServiceUsage): ServiceUsage =>
  last?.id === next.id && last.limits.length && !next.limits.length ? last : next;
/** Little is left of a limit, so it is worth a second look. */
export const usageLow = ({ limits }: ServiceUsage): boolean => limits.some(({ usedPercent }) => usedPercent >= 80);
