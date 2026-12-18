// A judge model grades a live reply against a versioned rubric. Rubrics are files, so a changed rubric is a new
// version (reply-v2) and older reports stay comparable.
import { readFileSync } from "node:fs";
import type { Provider } from "@opendual/core/types";
import { z } from "zod";
import type { Evidence } from "./scenario.ts";

export const verdictSchema = z.object({ score: z.union([z.literal(0), z.literal(0.5), z.literal(1)]), reasons: z.array(z.string()).max(3) });
export type Verdict = z.infer<typeof verdictSchema>;

export function rubricPrompt(rubric: string, evidence: Evidence): string {
  const template = readFileSync(new URL(`./judge/${rubric}.md`, import.meta.url), "utf8");
  const values: Record<string, string> = {
    task: evidence.turns.map(({ text }, index) => `${index + 1}. ${text}`).join("\n"),
    reply: evidence.turns.at(-1)?.reply ?? "",
    tools: evidence.turns.map(({ tools }, index) => `${index + 1}. ${tools.join(", ")}`).join("\n"),
  };
  // One pass, so a reply that contains {{tools}} is not filled in again.
  return template.replace(/\{\{(task|reply|tools)\}\}/g, (_, key: string) => values[key]!);
}

/** Reads the first JSON object in the judge's answer. Throws when there is none or it has the wrong shape. */
export function parseVerdict(answer: string): Verdict {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("The judge gave no verdict.");
  return verdictSchema.parse(JSON.parse(answer.slice(start, end + 1)));
}

export async function judge(provider: Provider, rubric: string, evidence: Evidence): Promise<Verdict> {
  const response = await provider.turn({
    system: "You are a careful evaluator. Follow the grading instructions exactly and answer only with JSON.",
    messages: [{ role: "user", content: rubricPrompt(rubric, evidence) }],
    tools: [], maxTokens: 1_000, signal: AbortSignal.timeout(120_000),
  });
  return parseVerdict(response.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("\n"));
}
