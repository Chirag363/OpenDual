import { call, say } from "@opendual/core/providers/scripted";
import { expect, it, vi } from "vitest";
import { computer, mount } from "./screens.tsx";
import { ChatScreen } from "../src/ChatScreen";
import { NotesScreen } from "../src/NotesScreen";

it("sends a message, then shows the answer and its steps in plain words", async () => {
  const { client } = await computer([call({ name: "remember", input: { fact: "Prefers trains" } }), say("I will remember that.")]);
  const id = crypto.randomUUID();
  await client.call({ op: "createBot", counterpartId: id, templateId: "custom", name: "Trips", responsibilities: ["Plan trips"] });
  const conversation = await client.call({ op: "createConversation", title: "Travel", counterpartId: id });
  const counterpart = (await client.counterparts())!.counterparts.find((item) => item.id === id)!;
  const phone = await mount(<ChatScreen client={client} conversation={conversation} counterpart={counterpart} onBack={vi.fn()} onUnpaired={async () => undefined} />);
  await phone.sees("Live");
  await phone.type("Message Trips", "I prefer trains");
  await phone.press("Send message");
  await phone.sees(/I prefer trains[\s\S]*I will remember that\./);
  await phone.press("Activity");
  await phone.sees(/Latest request · Done[\s\S]*Saved a fact to memory/);
});

it("saves notes for every bot, and asks before leaving unsaved ones", async () => {
  const { client } = await computer();
  const back = vi.fn();
  const phone = await mount(<NotesScreen client={client} computer="My computer" onBack={back} />);
  await phone.type("Your notes", "Short updates.");
  await phone.back();
  await phone.sees("Leave without saving?");
  expect(back).not.toHaveBeenCalled();
  await phone.press("Keep writing");
  await phone.press("Save notes");
  await expect.poll(() => back.mock.calls.length).toBe(1);
  expect(await client.call({ op: "ownerNotes" })).toEqual({ text: "Short updates.", shared: true });
});
