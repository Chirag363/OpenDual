import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { startHost } from "@opendual/host";
import { scriptedProvider, say } from "@opendual/core/providers/scripted";
import { assistantTools } from "@opendual/host/assistant";
import { memoryTools } from "../../host/src/memory.ts";
import { chatSearchTools } from "../../host/src/chat-search.ts";
import { browserTools } from "../../host/src/browser-tools.ts";
import { schedulingTools } from "../../host/src/scheduling.ts";
import { loadTools } from "@opendual/tools";
import { hostClient } from "@opendual/host-client";
import { readToken } from "@opendual/host/config";
import { conversationSchema } from "@opendual/protocol";
import { builtInTools } from "../src/shared/tool-list.ts";
import { desktopPresence } from "../src/main/service.ts";

it("describes exactly the tools a fresh install gives the model", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-tools-"));
  // A model that can search, so the list has every tool.
  const provider = Object.assign(scriptedProvider([say("Hi.")]), { search: async () => ({ text: "", sources: [], inputTokens: 0, outputTokens: 0 }) });
  const host = await startHost({ dataDir, port: 0, provider, browser: { path: "never started" } });
  try {
    const client = hostClient(Number(new URL(host.url).port), readToken(dataDir));
    const chat = await client.request("/v1/conversations", conversationSchema, { title: "Tools" });
    await client.send(desktopPresence, { type: "owner.message", conversationId: chat.id, text: "Hi" });
    await expect.poll(() => provider.requests.length).toBe(1);
    expect(provider.requests[0]!.tools.map(({ name }) => name).sort()).toEqual(Object.keys(builtInTools).sort());
    const { tools } = await loadTools(dataDir);
    const { counterpartTools } = await import("../../host/src/new-counterpart.ts");
    const all = [...browserTools({} as never, () => ""), ...counterpartTools({} as never), ...assistantTools(dataDir), ...memoryTools({} as never), ...chatSearchTools({} as never, ""), ...schedulingTools({} as never, {} as never), ...tools];
    // A commitment always asks, whatever the tool says: the host adds that.
    expect(all.filter((tool) => tool.alwaysAsk || tool.actionClass === "commitment").map(({ name }) => name).sort())
      .toEqual(Object.keys(builtInTools).filter((name) => builtInTools[name]!.alwaysAsks).sort());
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
});
