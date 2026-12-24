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
 * What a chat's usage button opens: what is left of each limit, or the credits and what was spent. `cost` is today's
 * estimate, where there is one; without it the tokens say how much was used.
 */
export function usageRows({ limits, amounts, tokens }: ServiceUsage, now: number, cost?: string): Array<{ label: string; value: string; note?: string }> {
  if (limits.length) return limits.map(({ minutes, usedPercent, resetsAt }) => ({ label: limitName(minutes), value: `${100 - Math.round(usedPercent)}% left`, note: resetText(resetsAt, now) }));
  return amounts.some(({ label }) => label.startsWith("Spent")) ? amounts : [...amounts, { label: "Used today", value: cost ?? `${compact.format(tokens.today)} tokens` }];
}
/** What to show after another read: one that could not reach the plan has no limits, and does not replace those known until one starts over. */
export const keepLimits = (last: ServiceUsage | undefined, next: ServiceUsage, now: number): ServiceUsage =>
  last?.id === next.id && last.limits.length && !next.limits.length && last.limits.every(({ resetsAt }) => resetsAt === null || resetsAt > now) ? last : next;
/** Little is left of a limit, so it is worth a second look. */
export const usageLow = ({ limits }: ServiceUsage): boolean => limits.some(({ usedPercent }) => usedPercent >= 80);
