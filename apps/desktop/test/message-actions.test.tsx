import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { MessageActions } from "../src/renderer/message-actions.tsx";

const message = { id: 1, conversationId: "chat", runId: "run", role: "assistant" as const, text: "A response", createdAt: 1 };
const api = {} as DesktopApi;

it("offers accessible copy, retry, and reaction controls for a retryable message", () => {
  const html = renderToStaticMarkup(<MessageActions api={api} message={message} retry={() => {}} />);
  expect(html).toContain('aria-label="Copy message"');
  expect(html).toContain('aria-label="Retry response"');
  expect(html).toContain('aria-label="Good response"');
  expect(html).toContain('aria-label="Report a bad answer"');
  expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
});

it("omits retry where the original request cannot be retried", () => {
  const html = renderToStaticMarkup(<MessageActions api={api} message={message} />);
  expect(html).not.toContain('aria-label="Retry response"');
  expect(html).toContain('aria-label="Copy message"');
});
