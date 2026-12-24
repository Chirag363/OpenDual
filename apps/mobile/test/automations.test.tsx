import { routineOverviewSchema, routineSchema } from "@opendual/protocol";
import { expect, it, vi } from "vitest";
import { computer, mount } from "./screens.tsx";
import { AutomationsScreen } from "../src/AutomationsScreen";
import { solo, type ConversationsData } from "../src/ConversationsScreen";

const data = { people: solo, who: solo.counterparts[0]!.id } as ConversationsData;

it("makes an automation on the phone, pauses, edits and deletes it", async () => {
  const { host, client } = await computer();
  const saved = () => host.request("/v1/routines", routineOverviewSchema);
  const open = vi.fn();
  const screen = await mount(<AutomationsScreen client={client} data={data} onOpen={open} />);
  await screen.sees("No automations yet");
  await screen.press("New automation");
  await screen.type("Name", "Morning briefing");
  await screen.press("Hour later");
  await screen.press("Repeat: Every day");
  await screen.press("Weekdays");
  await screen.press("Save automation");
  await screen.sees(/Morning briefing[\s\S]*Weekdays at 9:00/);
  expect((await saved())[0]).toMatchObject({ routine: { cron: "0 9 * * 1-5", draftOnly: true }, conversation: { title: "Morning briefing" } });

  await screen.toggle("Run Morning briefing", false);
  await screen.sees("Paused");
  expect((await saved())[0]!.routine).toMatchObject({ enabled: false });

  await screen.press(/^Morning briefing\./);
  await screen.press("Edit");
  await screen.type("What should happen?", "List my meetings.");
  await screen.press("Save changes");
  await screen.sees("List my meetings.");

  await screen.press(/^Morning briefing\./);
  await screen.press("Open its chat");
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ conversation: expect.objectContaining({ title: "Morning briefing" }) }));

  await screen.press(/^Morning briefing\./);
  await screen.press("Delete");
  await screen.press("Delete");
  await screen.sees("No automations yet");
  expect(await saved()).toEqual([]);
});

it("keeps saying why a change was refused until the owner asks to read again", async () => {
  const { host, client } = await computer();
  const chat = await client.call({ op: "createConversation", title: "Plans" });
  await client.call({ op: "createAutomation", conversationId: chat.id, name: "Weekly", prompt: "Summarize.", cron: "0 8 * * 1", timeZone: "UTC" });
  const screen = await mount(<AutomationsScreen client={client} data={data} onOpen={vi.fn()} />);
  await screen.sees("Weekly");
  const [item] = await host.request("/v1/routines", routineOverviewSchema);
  await host.request(`/v1/routines/${item!.routine.id}`, routineSchema, undefined, "DELETE");
  await screen.toggle("Run Weekly", false);
  await screen.sees(/Not found[\s\S]*No automations yet/);
  await screen.comeBack();
  await screen.sees("Not found");
  await screen.press("Retry");
  await expect.poll(() => screen.text()).not.toContain("Not found");
});

it("asks before a draft is lost, and saves only what the owner changed", async () => {
  const { host, client } = await computer();
  const chat = await client.call({ op: "createConversation", title: "Plans" });
  await client.call({ op: "createAutomation", conversationId: chat.id, name: "Weekly", prompt: "Summarize.", cron: "0 8 * * 1", timeZone: "UTC" });
  const saved = async () => (await host.request("/v1/routines", routineOverviewSchema))[0]!.routine;
  const writing = vi.fn();
  const screen = await mount(<AutomationsScreen client={client} data={data} onOpen={vi.fn()} onForm={writing} />);
  await screen.press(/^Weekly\./);
  await screen.press("Edit");
  expect(writing).toHaveBeenLastCalledWith(true);
  await screen.type("Name", "Monday summary");
  await screen.back();
  await screen.sees("Leave without saving?");
  await screen.press("Keep writing");
  await host.request(`/v1/routines/${(await saved()).id}`, routineSchema, { prompt: "Summarize in two lines." }, "PUT");
  await screen.press("Save changes");
  await screen.sees(/Monday summary[\s\S]*Summarize in two lines\./);
  expect(await saved()).toMatchObject({ name: "Monday summary", prompt: "Summarize in two lines.", cron: "0 8 * * 1" });
  expect(writing).toHaveBeenLastCalledWith(false);
});

it("opens and closes an untouched automation without asking, and makes one when chats do not load", async () => {
  const { host, client } = await computer();
  const chat = await client.call({ op: "createConversation", title: "Plans" });
  await client.call({ op: "createAutomation", conversationId: chat.id, name: "Weekly", prompt: "Summarize.", cron: "0 08 * * 1", timeZone: "UTC" });
  const flaky = { ...client, call: ((input: Parameters<typeof client.call>[0]) =>
    input.op === "conversations" ? Promise.reject(new Error("The connection dropped.")) : client.call(input)) as typeof client.call };
  const screen = await mount(<AutomationsScreen client={flaky} data={data} onOpen={vi.fn()} />);
  await screen.press(/^Weekly\./);
  await screen.press("Edit");
  await screen.back();
  await screen.press("New automation");
  await screen.sees("The connection dropped.");
  await screen.type("Name", "Daily");
  await screen.press("Save automation");
  await screen.sees(/Daily[\s\S]*Every day at/);
  expect(await host.request("/v1/routines", routineOverviewSchema)).toHaveLength(2);
});
