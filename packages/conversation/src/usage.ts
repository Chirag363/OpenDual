// How a plan's limits read in words, the same on the desktop and the phone.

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
