import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Spending } from "@opendual/protocol";
import { costText, DailyChart } from "../src/renderer/spending.tsx";
import { byModel, costOf, roundUp, spendingCsv, totalOf } from "../src/shared/spending.ts";

const id = "11111111-1111-4111-8111-111111111111";
const row = { day: "2026-12-15", counterpartId: id, provider: "anthropic", model: "claude-opus-5-5", inputTokens: 1_000_000, outputTokens: 100_000 };
const other = { ...row, day: "2026-12-16", provider: "codex", model: "gpt", inputTokens: 10, outputTokens: 5 };

it("estimates cost only for models it has a price for", () => {
  expect(costOf(row)).toBeCloseTo(6);
  expect(costOf({ ...row, model: "claude-opus-5-6" })).toBeCloseTo(6);
  expect(costOf({ ...row, model: "claude-sonnet-5-6" })).toBeCloseTo(3);
  expect(costOf({ ...row, model: "claude-haiku-4-5-20251001" })).toBeCloseTo(1.5);
  expect(costOf({ ...row, provider: "openai-compatible" })).toBeUndefined();
  expect(costOf({ ...row, model: "constructor" })).toBeUndefined();
  expect(costText(totalOf([row]))).toBe("About $6.00");
  expect(costText(totalOf([row, other]))).toBe("About $6.00 + unpriced");
  expect(costText(totalOf([other]))).toBe("No price");
  expect(costText(totalOf([{ ...row, inputTokens: 1, outputTokens: 0 }]))).toBe("Under $0.01");
  expect(byModel([other, row, row]).map(({ model, tokens }) => [model, tokens])).toEqual([["claude-opus-5-5", 2_200_000], ["gpt", 15]]);
  expect([0, 1, 1_100_000, 4_999, 9_999].map(roundUp)).toEqual([1, 1, 2_000_000, 5_000, 10_000]);
});

it("exports a file a spreadsheet opens without running anything in it", () => {
  const lines = spendingCsv([row, other], () => '=HYPERLINK("x")').split("\r\n");
  expect(lines[1]).toBe('"2026-12-15","\'=HYPERLINK(""x"")","anthropic","claude-opus-5-5",1000000,100000,"6.000000"');
  expect(lines[2]).toMatch(/,10,5,""$/);
});

it("draws one bar a day, scaled to the busiest", () => {
  const spending: Spending = { days: ["2026-12-14", "2026-12-15", "2026-12-16"], rows: [row, other] };
  const html = renderToStaticMarkup(<DailyChart spending={spending} />);
  expect(html.match(/class="spend-day"/g)).toHaveLength(3);
  expect(html).toMatch(/height:55(\.0+\d)?%/);
  expect(html).toContain("busiest day");
});
