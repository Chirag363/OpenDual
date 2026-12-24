import { conversationsSchema, counterpartProfilesSchema, dualStateSchema } from "@opendual/protocol";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { computer, mount } from "./screens.tsx";
import { AddBotScreen } from "../src/AddBotScreen";
import { BotScreen } from "../src/BotScreen";
import { ConversationsScreen, useConversationsData } from "../src/ConversationsScreen";

it("adds a bot, opens its page from Chats, edits, pauses, archives and restores it", async () => {
  const { host, client } = await computer();
  const area = { id: crypto.randomUUID(), name: "Research" };
  await host.request("/v1/dual/setup", dualStateSchema, {
    dual: { profession: "custom", title: "Consultant", areas: [area], voice: { tone: 50, detail: 50, initiative: 50 }, standards: "", never: "" }, bots: [],
  });
  const created = vi.fn();
  function Phone() {
    const data = useConversationsData(client);
    const [page, setPage] = useState<string>();
    if (page === "new") return <AddBotScreen client={client} data={data} onBack={() => setPage(undefined)} onDone={(done) => { created(done); void data.load(); data.setWho(done.bot!); setPage(undefined); }} />;
    if (page) return <BotScreen client={client} data={data} id={page} onOpen={vi.fn()} onBack={() => setPage(undefined)} />;
    return <ConversationsScreen client={client} data={data} computer="My computer" onOpen={vi.fn()} onBot={setPage} onAddBot={() => setPage("new")}
      onSwitch={vi.fn()} onSetup={vi.fn()} onUnpair={async () => undefined} />;
  }
  const bots = async () => (await host.request("/v1/counterparts", counterpartProfilesSchema)).slice(1);
  const phone = await mount(<Phone />);
  await phone.press("Add a bot");
  await phone.press("Something else. Describe the job yourself.");
  await phone.type("Name", "Receipts");
  await phone.press("Area: None");
  await phone.press("Research");
  await phone.type("What it handles, one per line", "Sort receipts\n\nFlag odd ones");
  await phone.press("Create and open chat");
  await expect.poll(() => created.mock.calls, { timeout: 5000 }).toHaveLength(1);
  const [bot] = await bots();
  expect(bot).toMatchObject({ id: created.mock.calls[0]![0].bot, name: "Receipts", areaId: area.id, responsibilities: ["Sort receipts", "Flag odd ones"] });
  expect(bot!.workspace ?? null).toBeNull();
  expect(await host.request(`/v1/conversations?counterpartId=${bot!.id}`, conversationsSchema)).toMatchObject([{ title: "Receipts" }]);

  await phone.press(/^About Receipts/);
  await phone.sees(/Flag odd ones[\s\S]*Nothing yet beyond its chats and memory/);
  await phone.press("Edit Receipts");
  await phone.type("Name", "Expenses");
  await phone.press("Lime");
  await phone.press("Save changes");
  await phone.toggle("Pause Expenses", true);
  await phone.sees("Paused. Nothing new starts.");
  expect((await bots())[0]).toMatchObject({ name: "Expenses", color: "lime", paused: true, areaId: area.id });

  await phone.press("Archive Expenses");
  await phone.press("Archive");
  await phone.press("Add a bot");
  expect((await bots())[0]).toMatchObject({ status: "archived" });
  await phone.press(/^Restore Expenses/);
  await phone.press(/^About Expenses/);
  expect((await bots())[0]).toMatchObject({ status: "active" });
  await phone.back();
  await phone.press("Add a bot");
});
