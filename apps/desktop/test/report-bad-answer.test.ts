import { expect, it } from "vitest";
import { hostService } from "../src/main/service.ts";

it("sends a bad-answer report for its run to the local host", async () => {
  const calls: Array<{ path: string; body?: object; method: string }> = [];
  const client = {
    request: async (path: string, _schema: unknown, body?: object, method = "GET") => {
      calls.push({ path, body, method });
      return { id: "reported-abc123" };
    },
  };
  const supervisor = { client: async () => client } as unknown as Parameters<typeof hostService>[0];
  const service = hostService(supervisor, {} as Parameters<typeof hostService>[1], async () => {});
  const runId = "123e4567-e89b-42d3-a456-426614174000";
  expect(await service.reportBadAnswer(runId)).toEqual({ id: "reported-abc123" });
  expect(calls).toEqual([{ path: `/v1/runs/${runId}/eval-case`, body: {}, method: "POST" }]);
  await expect(service.reportBadAnswer("not-a-run")).rejects.toThrow();
  expect(calls).toHaveLength(1);
});
