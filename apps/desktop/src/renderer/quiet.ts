export interface QuietHours { enabled: boolean; start: string; end: string }

export function readQuietHours(): QuietHours {
  try {
    const hours = JSON.parse(localStorage.getItem("opendual.quiet") ?? "null");
    const valid = (value: unknown) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (typeof hours?.enabled === "boolean" && valid(hours.start) && valid(hours.end)) return hours;
  } catch { /* This computer may not allow local preferences. */ }
  return { enabled: false, start: "22:00", end: "07:00" };
}

export function quietNow({ enabled, start, end }: QuietHours, now: Date) {
  const clock = now.toTimeString().slice(0, 5);
  return enabled && (start < end ? clock >= start && clock < end : start !== end && (clock >= start || clock < end));
}
