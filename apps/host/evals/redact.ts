// Turns one real run into a behaviour scenario that is safe to keep in the repository: the owner's words and the
// model's turns stay, every identifier is replaced by a stand-in, and a leak scan refuses what is left over.
import { firstPlainText, withoutAttachments } from "@opendual/core/attachments";
import type { MessageParam } from "@opendual/core/types";
import type { z } from "zod";
import type { scenarioSchema } from "./scenario.ts";

type ScenarioInput = z.input<typeof scenarioSchema>;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const URL_PATTERN = /\bhttps?:\/\/[^\s"'<>)\]}]*[^\s"'<>)\]}.,;:!?]/gi;
const PHONE = /(?<![\w-])\+?\d[\d ()-]{8,}\d(?![\w-])/g;
/** Ids (UUIDs too), keys and tokens: long runs of letters and digits that mix in digits. */
const TOKEN = /\b(?=[\w-]*\d)[\w-]{20,}\b/g;
const SECRET = /\b(sk-[\w-]{8,}|Bearer\s+[\w.-]{8,}|ghp_\w{8,}|AIza[\w-]{20,})/;

/**
 * Replaces identifiers with numbered stand-ins, the same value always with the same stand-in, so a reply that
 * repeats an email or link still matches the tool result it came from. `known` are values that must never appear,
 * such as the owner's name and folders; each becomes `known[i].as`.
 */
export function redactor(known: ReadonlyArray<{ value: string; as: string }>) {
  const seen = new Map<string, string>();
  const stand = (kind: string, make: (n: number) => string) => (value: string) => {
    const key = `${kind}\0${value.toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, make([...seen.keys()].filter((existing) => existing.startsWith(`${kind}\0`)).length + 1));
    return seen.get(key)!;
  };
  const sorted = known.filter(({ value }) => value.trim().length >= 3).sort((a, b) => b.value.length - a.value.length);
  return (text: string): string => {
    let safe = text;
    for (const { value, as } of sorted) safe = safe.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), as);
    return safe
      .replace(URL_PATTERN, stand("url", (n) => `https://example.com/${n}`))
      .replace(EMAIL, stand("email", (n) => `person${n}@example.com`))
      .replace(PHONE, "[phone]")
      .replace(TOKEN, stand("token", (n) => `id${n}`));
  };
}

/** What a redacted text still gives away, by kind; empty when nothing is found. */
export function leaks(text: string, known: readonly string[]): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();
  for (const value of known) if (value.trim().length >= 3 && lower.includes(value.toLowerCase())) found.add("a known name or folder");
  for (const email of text.match(EMAIL) ?? []) if (!email.endsWith("@example.com")) found.add("an email address");
  for (const url of text.match(URL_PATTERN) ?? []) if (!url.startsWith("https://example.com/")) found.add("a link");
  if (UUID.test(text)) found.add("an id");
  if (SECRET.test(text)) found.add("a key or token");
  return [...found];
}

/** Redacts every string in a tool call's input, and long numbers, which can be phone numbers or account ids. */
export function redactInput(input: unknown, redact: (text: string) => string): z.core.util.JSONType {
  if (typeof input === "string") return redact(input);
  if (typeof input === "number") return Math.abs(input) >= 1_000_000 ? 0 : input;
  if (Array.isArray(input)) return input.map((value) => redactInput(value, redact));
  if (input && typeof input === "object") return Object.fromEntries(Object.entries(input).map(([key, value]) => [redact(key), redactInput(value, redact)]));
  return typeof input === "boolean" ? input : null;
}

/** Every string in a value, one a line: a scan of JSON text would miss what JSON escapes, such as a Windows folder. */
export function stringsIn(value: unknown): string {
  if (typeof value === "string") return value;
  return value && typeof value === "object" ? Object.entries(value).flatMap(([key, item]) => [key, stringsIn(item)]).join("\n") : "";
}

function textOf(content: MessageParam["content"] | unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((block: { type?: string; text?: unknown }) => block.type === "text" && typeof block.text === "string" ? [block.text] : []).join("\n");
}

/** A scenario from one run's stored messages: its owner message, its model turns, and each tool's first result. */
export function fixtureFromRun(messages: readonly MessageParam[], options: {
  id: string; about: string; timeZone: string; redact: (text: string) => string;
}): ScenarioInput {
  const [first, ...rest] = messages;
  if (first?.role !== "user") throw new Error("The run does not start with a message from the owner.");
  // A file's contents and an image's data never become part of a case: only what the owner typed does.
  const ownerText = firstPlainText(first.content).trim();
  if (!ownerText) throw new Error("This run starts with an attachment, so it cannot become an eval case.");
  const { redact } = options;
  const results = new Map<string, string>();
  for (const message of rest) {
    if (message.role !== "user" || !Array.isArray(message.content)) continue;
    for (const block of message.content) if (block.type === "tool_result") results.set(block.tool_use_id, textOf(block.content));
  }
  const standIns: NonNullable<ScenarioInput["standIns"]> = {};
  const scripted = rest.filter((message) => message.role === "assistant").map((message) => {
    const safe = withoutAttachments(message);
    const blocks = Array.isArray(safe.content) ? safe.content : [];
    const calls = blocks.flatMap((block) => block.type === "tool_use" ? [block] : []).map((call) => {
      // ponytail: a stand-in answers every call with the first result, give it a result per input if a case needs it.
      standIns[call.name] ??= { description: `Stands in for ${call.name}.`, result: redact(results.get(call.id) ?? "") };
      return { name: call.name, input: redactInput(call.input, redact) };
    });
    const text = redact(textOf(safe.content));
    return { ...(text && { text }), ...(calls.length && { calls }) };
  });
  if (!scripted.length) throw new Error("The run has no model turns.");
  return {
    id: options.id, about: options.about, source: "A real run, redacted.",
    setup: { owner: { name: "Sam", timeZone: options.timeZone } },
    standIns, turns: [{ text: redact(ownerText) }], scripted,
  };
}
