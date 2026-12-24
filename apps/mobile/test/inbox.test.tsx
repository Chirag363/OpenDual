import { conversationsSchema } from "@opendual/protocol";
import { say } from "@opendual/core/providers/scripted";
import { expect, it, vi } from "vitest";
import { computer, mount } from "./screens.tsx";
import { useConversationsData, type OpenChat } from "../src/ConversationsScreen";
import { InboxScreen } from "../src/InboxScreen";

it("lists finished work and opens its chat", async () => {
  const { host, client } = await computer([say("Here is the plan.")]);
  const [chat] = await host.request("/v1/conversations", conversationsSchema);
  const conversation = chat ?? await client.call({ op: "createConversation", title: "Launch" });
  const open = vi.fn<(chat: OpenChat) => void>();
  const Screen = () => <InboxScreen client={client} data={useConversationsData(client)} onOpen={open} onUnpair={async () => undefined} />;
  await (await mount(<Screen />)).sees(/Nothing waiting[\s\S]*Nothing finished yet/);
  const run = await client.call({ op: "send", conversationId: conversation.id, text: "Plan the launch" });
  await expect.poll(async () => (await client.call({ op: "inbox" })).recent.map(({ runId }) => runId), { timeout: 10_000 }).toEqual([run.id]);

  const screen = await mount(<Screen />);
  await screen.press(/Done/);
  expect(open.mock.calls[0]![0].conversation.id).toBe(conversation.id);
});
