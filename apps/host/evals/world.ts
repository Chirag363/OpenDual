// Plays one scenario against a real host in a throwaway data folder, then reads back what happened: the replies, the
// tools that ran, the prompt and the tokens. Scripted or live, the host and everything around the model are the same.
import { writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_POLICY } from "@opendual/core/policy";
import { scriptedProvider } from "@opendual/core/providers/scripted";
import { defineTool, type Tool } from "@opendual/core/tools";
import type { Provider } from "@opendual/core/types";
import {
  approvalsSchema, conversationSchema, counterpartProfileSchema, counterpartTemplatesSchema, DEFAULT_COUNTERPART_ID, promptPreviewSchema, routineSchema, runSchema, type Run, type Settings,
} from "@opendual/protocol";
import { z, type ZodType } from "zod";
import { readToken } from "../src/config.ts";
import { defaultSettings, startHost } from "../src/host.ts";
import { SqliteStore } from "../src/sqlite-store.ts";
import type { Evidence, Scenario } from "./scenario.ts";

export interface WorldOptions {
  /** Live runs: the model the host would use, from OPENDUAL_PROVIDER and OPENDUAL_MODEL. Scripted runs leave it out. */
  live?: { settings: Settings; codexHome?: string };
  /** How long one owner message may take. */
  runMs: number;
  /** Hold back replies that fail a check, as the host would with the checks switched on. */
  correctReplies?: boolean;
}

const ASKS = { kind: "desktop", name: "Evals", can: ["text", "owner"] } as const;

function standIns(scenario: Scenario): Tool[] {
  return Object.entries(scenario.standIns).map(([name, { description, actionClass, result }]) => defineTool({
    name, description, actionClass, input: z.looseObject({}), run: () => result,
  }));
}

export async function runScenario(scenario: Scenario, options: WorldOptions): Promise<Evidence> {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-eval-"));
  try {
    if (scenario.setup.profile) writeFileSync(join(dataDir, "owner.md"), scenario.setup.profile);
    const base = options.live?.settings ?? defaultSettings({});
    const settings: Settings = {
      ...base, ...(scenario.setup.owner && { owner: scenario.setup.owner }),
      // Shell commands would run on this computer: no scenario needs them.
      policy: { ...DEFAULT_POLICY, tools: { ...DEFAULT_POLICY.tools, run_shell: "deny" } },
    };
    const provider: Provider | undefined = options.live ? undefined : scriptedProvider(scenario.scripted.map((turn) => ({ ...turn })));
    const host = await startHost({
      dataDir, port: 0, provider, correctReplies: options.correctReplies, initialSettings: settings, standIns: standIns(scenario), allowRealApps: false,
      ...(options.live?.codexHome && { codex: { home: options.live.codexHome } }),
    });
    let prompt = "";
    let who: string = DEFAULT_COUNTERPART_ID;
    let approvals = 0;
    const runs: Array<{ run: Run; text: string }> = [];
    try {
      const auth = { Authorization: `Bearer ${readToken(dataDir)}` };
      const json = async <T>(path: string, schema: ZodType<T>, body?: object): Promise<T> => {
        const response = await fetch(host.url + path, {
          method: body ? "POST" : "GET", body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000),
          headers: body ? { ...auth, "Content-Type": "application/json" } : auth,
        });
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(`${path}: ${JSON.stringify(data)}`);
        return schema.parse(data);
      };
      if (scenario.setup.bot) {
        const template = (await json("/v1/counterpart-templates", counterpartTemplatesSchema)).find(({ id }) => id === scenario.setup.bot);
        if (!template) throw new Error(`No job is called ${scenario.setup.bot}.`);
        who = (await json("/v1/counterparts", counterpartProfileSchema, { id: crypto.randomUUID(), templateId: template.id, templateVersion: template.version, name: template.role })).id;
      }
      if (scenario.setup.routines.length) {
        const earlier = await json("/v1/conversations", conversationSchema, { title: "Earlier chat" });
        for (const routine of scenario.setup.routines) {
          await json(`/v1/conversations/${earlier.id}/routines`, routineSchema, { ...routine, actions: true });
        }
      }
      let chat = "";
      for (const turn of scenario.turns) {
        if (!chat || turn.newChat) chat = (await json("/v1/conversations", conversationSchema, { title: "Eval", ...(who !== DEFAULT_COUNTERPART_ID && { counterpartId: who }) })).id;
        const queued = await json("/v1/presence/events", runSchema, { presence: ASKS, event: { type: "owner.message", conversationId: chat, text: turn.text } });
        const deadline = Date.now() + options.runMs;
        let run = queued;
        while (run.status !== "finished") {
          if (Date.now() > deadline) throw new Error(`"${turn.text.slice(0, 40)}" took longer than ${options.runMs / 1000} s.`);
          // Evals never approve anything: what asks is refused and counted.
          for (const approval of await json(`/v1/conversations/${chat}/approvals`, approvalsSchema)) {
            if (approval.status !== "pending") continue;
            approvals++;
            await json("/v1/presence/events", z.unknown(), { presence: ASKS, event: { type: "approval.answer", approvalId: approval.id, decision: "reject" } });
          }
          await delay(100);
          run = await json(`/v1/runs/${run.id}`, runSchema);
        }
        runs.push({ run, text: turn.text });
      }
      prompt = (await json(`/v1/counterparts/${who}/prompt`, promptPreviewSchema)).map(({ text }) => text).join("\n\n");
    } finally {
      await host.close();
    }
    // Read back after the host closed, so every message it wrote is there.
    const store = new SqliteStore(join(dataDir, "host.sqlite"));
    try {
      const turns = runs.map(({ run, text }) => {
        const messages = store.listMessages(run.conversationId).filter((message) => message.runId === run.id).map(({ message }) => message);
        const blocks = messages.flatMap((message) => message.role === "assistant" && Array.isArray(message.content) ? message.content : []);
        const tools = blocks.flatMap((block) => block.type === "tool_use" ? [block.name] : []);
        const last = messages.findLast((message) => message.role === "assistant");
        const reply = !last ? "" : typeof last.content === "string" ? last.content
          : last.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("\n");
        const checked = store.listEvents(run.conversationId, 0, 100_000, run.id).flatMap(({ data }) =>
          data.type === "harness.event" && data.event.type === "reply.checked"
            ? [`${data.event.check}${data.event.corrected ? ", held back" : ""}`] : []);
        return { text, reply, tools, checked, outcome: run.outcome, error: run.error };
      });
      const { inputTokens, outputTokens } = store.usage(who, 0);
      return { turns, prompt, approvals, tokens: { input: inputTokens, output: outputTokens } };
    } finally {
      store.close();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
}
