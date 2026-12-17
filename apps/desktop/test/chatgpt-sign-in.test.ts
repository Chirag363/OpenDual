import { expect, it, vi } from "vitest";
import { hostService } from "../src/main/service.ts";

function setup(url: string) {
  const calls: string[] = [];
  const client = { request: async (path: string, _schema: unknown, _body?: object, method = "GET") => {
    calls.push(`${method} ${path}`);
    return method === "POST" ? { url } : { found: true, signedIn: null, signingIn: method === "GET", problem: null };
  } };
  const open = vi.fn(async () => {});
  const supervisor = { client: async () => client } as unknown as Parameters<typeof hostService>[0];
  return { calls, open, service: hostService(supervisor, {} as Parameters<typeof hostService>[1], open) };
}

it("opens OpenAI's sign-in page in the browser, and waits for it", async () => {
  const url = "https://auth.openai.com/oauth/authorize?x=1";
  const { open, service } = setup(url);
  expect(await service.connectChatGpt()).toMatchObject({ signingIn: true });
  expect(open).toHaveBeenCalledWith(url);
});

it("opens no other page, and ends the sign-in when the page cannot be opened", async () => {
  const other = setup("https://openai.com.evil.example/");
  await expect(other.service.connectChatGpt()).rejects.toThrow("unexpected sign-in address");
  expect(other.open).not.toHaveBeenCalled();
  expect(other.calls.at(-1)).toBe("DELETE /v1/engines/codex/sign-in");

  const broken = setup("https://auth.openai.com/");
  broken.open.mockRejectedValue(new Error("no browser"));
  await expect(broken.service.connectChatGpt()).rejects.toThrow("no browser");
  expect(broken.calls.at(-1)).toBe("DELETE /v1/engines/codex/sign-in");
});
