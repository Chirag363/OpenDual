import type { Spending } from "@opendual/protocol";

type Row = Spending["rows"][number];

// Anthropic's list prices in US dollars per million tokens read and written, as of 22 December 2026.
// ponytail: a fixed table that ages with each release; read prices from a service if owners rely on the estimate.
const PRICES: Record<string, [number, number]> = {
  "claude-fable-5-2": [8, 40], "claude-fable-5-1": [10, 50], "claude-fable-5": [10, 50],
  "claude-opus-5-6": [4, 20], "claude-opus-5-5": [4, 20], "claude-opus-5": [5, 25], "claude-opus-4-8": [5, 25], "claude-opus-4-7": [5, 25], "claude-opus-4-6": [5, 25],
  "claude-sonnet-5-6": [2, 10], "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-sonnet-4-6": [3, 15],
  "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1, 5],
};

/** An estimate in dollars, or undefined for a model whose price OpenDual does not know. */
export function costOf({ provider, model, inputTokens, outputTokens }: Pick<Row, "provider" | "model" | "inputTokens" | "outputTokens">): number | undefined {
  const name = model.replace(/-\d{8}$/, "");
  const price = provider === "anthropic" && Object.hasOwn(PRICES, name) ? PRICES[name] : undefined;
  return price && (inputTokens * price[0] + outputTokens * price[1]) / 1_000_000;
}

export interface Total { tokens: number; inputTokens: number; outputTokens: number; cost: number; unpriced: boolean }

export function totalOf(rows: readonly Row[]): Total {
  const total = { tokens: 0, inputTokens: 0, outputTokens: 0, cost: 0, unpriced: false };
  for (const row of rows) {
    const cost = costOf(row);
    total.inputTokens += row.inputTokens;
    total.outputTokens += row.outputTokens;
    total.tokens += row.inputTokens + row.outputTokens;
    total.cost += cost ?? 0;
    total.unpriced ||= cost === undefined;
  }
  return total;
}

/** One row for each counterpart and model over the whole period, the most used first. */
export function byModel(rows: readonly Row[]): Array<Pick<Row, "counterpartId" | "provider" | "service" | "model"> & Total> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.counterpartId, row.service ?? row.provider, row.model]);
    groups.set(key, [...groups.get(key) ?? [], row]);
  }
  return [...groups.values()].map((group) => ({
    counterpartId: group[0]!.counterpartId, provider: group[0]!.provider, service: group[0]!.service, model: group[0]!.model, ...totalOf(group),
  })).sort((left, right) => right.tokens - left.tokens);
}

/** The next round number (1, 2 or 5 and zeros) at or above the tallest day, for the top of the chart. */
export function roundUp(value: number): number {
  if (value <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * unit).find((top) => top >= value)!;
}

/** Quoted, and a name that starts like a formula gets an apostrophe so a spreadsheet shows it instead of running it. */
const cell = (value: string | number) => typeof value === "number" ? String(value)
  : `"${(/^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export function spendingCsv(rows: readonly Row[], nameOf: (id: string) => string): string {
  return [
    ["Day", "Counterpart", "Provider", "Model", "Tokens read", "Tokens written", "Estimated cost (USD)"],
    ...rows.map((row) => [row.day, nameOf(row.counterpartId), row.service ?? row.provider, row.model, row.inputTokens, row.outputTokens, costOf(row)?.toFixed(6) ?? ""]),
  ].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}
