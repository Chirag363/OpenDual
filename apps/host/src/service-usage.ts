// What each AI service says is left: a ChatGPT plan's limits, or the credits behind an API key, where the service tells.
import type { ModelService, ServiceUsage, Spending } from "@opendual/protocol";
import { isLocal } from "@opendual/protocol";
import { z } from "zod";
import type { chatGptLimits } from "./codex.ts";

type Told = Pick<ServiceUsage, "limits" | "amounts">;
export interface UsageSources {
  /** The key for a service's own address, and never another's. */
  keyFor: (baseUrl: string | undefined) => string | undefined;
  /** What the signed-in ChatGPT plan has used. */
  chatGpt: () => ReturnType<typeof chatGptLimits>;
}

/** Less than the desktop and the phone wait, so one slow service costs its own numbers and not the whole page. */
const WAIT_MS = 6_000;
function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([work, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Too slow.")), WAIT_MS); })]).finally(() => clearTimeout(timer));
}

const money = (amount: number, currency = "USD") => new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);

/** A page of the service's own API, read with the key saved for it. The key follows no redirect. */
async function ask(baseUrl: string, path: string, apiKey: string): Promise<unknown> {
  const response = await fetch(new URL(path, baseUrl), { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(WAIT_MS) });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return response.json();
}

const deepSeekSchema = z.object({ balance_infos: z.array(z.object({ currency: z.enum(["USD", "CNY"]), total_balance: z.coerce.number() })) });
const openRouterSchema = z.object({ data: z.object({ limit_remaining: z.number().nullish(), usage_daily: z.number(), usage_monthly: z.number() }) });
const goLimitSchema = z.object({ percent: z.number(), resetsAt: z.string().nullish() }).nullish();
const openCodeGoSchema = z.object({ usage: z.object({ rolling: goLimitSchema, weekly: goLimitSchema, monthly: goLimitSchema }) });

/** The services that tell an ordinary API key about its credits, or about the plan behind it. */
// ponytail: three services; add one here when it documents a balance its ordinary key can read.
const balances: Record<string, (baseUrl: string, apiKey: string) => Promise<Partial<Told>>> = {
  deepseek: async (baseUrl, apiKey) => ({ amounts: deepSeekSchema.parse(await ask(baseUrl, "/user/balance", apiKey)).balance_infos
    .map(({ currency, total_balance }) => ({ label: "Credits left", value: money(total_balance, currency) })) }),
  openrouter: async (baseUrl, apiKey) => {
    const { data } = openRouterSchema.parse(await ask(baseUrl, "/api/v1/key", apiKey));
    return { amounts: [
      ...(typeof data.limit_remaining === "number" ? [{ label: "Left on this key", value: money(data.limit_remaining) }] : []),
      { label: "Spent today", value: money(data.usage_daily) }, { label: "Spent this month", value: money(data.usage_monthly) },
    ] };
  },
  "opencode-go": async (baseUrl, apiKey) => {
    const { rolling, weekly, monthly } = openCodeGoSchema.parse(await ask(baseUrl, "/inference/go/v1/usage", apiKey)).usage;
    return { limits: ([[rolling, 300], [weekly, 10_080], [monthly, 43_200]] as const).flatMap(([limit, minutes]) => limit
      ? [{ minutes, usedPercent: Math.min(100, Math.max(0, limit.percent)), resetsAt: Date.parse(limit.resetsAt ?? "") || null }] : []) };
  },
};

/** What the service told, or undefined when it has no way to. */
async function told({ id, provider, baseUrl }: ModelService, { keyFor, chatGpt }: UsageSources): Promise<Told | undefined> {
  if (provider === "codex") return chatGpt();
  const apiKey = baseUrl && keyFor(baseUrl);
  return apiKey && Object.hasOwn(balances, id) ? { limits: [], amounts: [], ...await balances[id]!(baseUrl, apiKey) } : undefined;
}

/** Every service with what is left of it, and the tokens OpenDual used there today and over the days of `spending`. */
export function serviceUsage(services: readonly ModelService[], { days, rows }: Spending, sources: UsageSources): Promise<ServiceUsage[]> {
  // Older versions did not record which of these services a chat used.
  const unnamed = rows.some((row) => !row.service && row.provider === "openai-compatible");
  return Promise.all(services.map(async (service) => {
    const mine = rows.filter((row) => (row.service ?? row.provider) === service.id);
    const tokens = (list: typeof rows) => list.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
    const { id, name } = service;
    let note: string | null = null;
    // The service's own words stay out: they can carry its address or a piece of the key.
    const answer = await inTime(told(service, sources)).catch((error: { status?: number }) => {
      // OpenCode Go and OpenCode Console share a key, so an owner with only one of them is told that and not to check the key.
      note = id === "opencode-go" && error.status === 403 ? `This key has no active ${name} plan.` : `Could not ask ${name}. Check the connection and the sign-in or API key, then try again.`;
      return undefined;
    });
    note ??= answer ? null : isLocal(service.baseUrl) ? "Runs on the same computer as OpenDual, so there is no limit to watch."
      : `OpenDual cannot read your credits from ${id === "custom" ? "this server" : `${name}. Its website shows them`}. These are the tokens OpenDual used.`;
    if (unnamed && service.provider === "openai-compatible") note = [note, "Tokens used before you updated OpenDual are not counted here."].filter(Boolean).join(" ");
    return { id, name, limits: answer?.limits ?? [], amounts: answer?.amounts ?? [], tokens: { today: tokens(mine.filter(({ day }) => day === days.at(-1))), month: tokens(mine) }, note };
  }));
}
