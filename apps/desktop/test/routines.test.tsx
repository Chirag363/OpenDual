import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { RoutineOverview } from "@opendual/protocol";
import { quietNow } from "../src/renderer/quiet.ts";
import { RoutineRow, scheduleFor, suggestion, weekOf } from "../src/renderer/routines.tsx";

const today = new Date(2026, 10, 1, 8);
const entry: RoutineOverview[number] = {
  routine: { kind: "cron", id: "daily", conversationId: "chat", draftOnly: true, dueAt: today.getTime(),
    prompt: "Brief me", cron: "0 8 * * *", timeZone: "UTC", skipReason: "previous-active" },
  conversation: { id: "chat", title: "Priorities", createdAt: 0 },
  last: "done", upcoming: [today.getTime(), new Date(2026, 10, 2).getTime(), new Date(2026, 10, 8).getTime()],
};

it("mutes overnight until the end time in local time", () => {
  const hours = { enabled: true, start: "22:00", end: "07:00" };
  expect([21, 22, 0, 6, 7].map((hour) => quietNow(hours, new Date(2026, 1, 1, hour)))).toEqual([false, true, true, true, false]);
});

it("schedules editable daily and weekly suggestions at the selected local minute", () => {
  expect(scheduleFor("08:05", suggestion("personal").repeat)).toBe("5 8 * * *");
  expect(scheduleFor("17:00", suggestion("senior-developer").repeat)).toBe("0 17 * * 5");
  expect(scheduleFor("00:00", "1-5")).toBe("0 0 * * 1-5");
});

it("groups the next seven local dates and excludes midnight on the eighth day", () => {
  expect(weekOf([entry], today).map((day) => day.events.length)).toEqual([1, 1, 0, 0, 0, 0, 0]);
});

it("shows the destination, last result, skip reason and paused state", () => {
  const html = renderToStaticMarkup(<RoutineRow item={{ ...entry, routine: { ...entry.routine, enabled: false } }}
    name="Sam" archived={false} busy={false} toggle={() => {}} open={() => {}} />);
  for (const text of ["Sam", "Priorities", "Paused", "done", "Drafts only", "previous request", 'role="switch"']) expect(html).toContain(text);
  expect(html).not.toContain("checked");
});
