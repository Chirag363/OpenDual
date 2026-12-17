// Meeting prep: gathers memory for a meeting and delivers it without a model, under any provider.
import type { Memory, Runner } from "../orchestrator.ts";
import type { RunEvent } from "../types.ts";

export function scheduledRunner(options: { memory: Pick<Memory, "prepareMeeting">; now: () => number }): Runner {
  return async ({ run, signal, onEvent, onText, onMessage }) => {
    const at = options.now();
    const event = (body: object) => onEvent({ runId: run.id, at, ...body } as RunEvent);
    event({ type: "run.started", provider: "opendual:scheduled" });
    const text = run.origin.type === "schedule" && run.origin.meeting
      ? await options.memory.prepareMeeting(run.conversationId, run.origin.meeting, signal) : "This meeting has no details to prepare from.";
    onText(text);
    onMessage({ role: "assistant", content: [{ type: "text", text, citations: null }] });
    event({ type: "run.finished", outcome: "done", steps: 0, outputTokens: 0 });
    return { outcome: "done", added: [], text, steps: 0, outputTokens: 0 };
  };
}
