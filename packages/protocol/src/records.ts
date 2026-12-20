// What counterparts did and what it took, read back from the run log.
import { z } from "zod";

/** One action beyond reading. What it acted on is named; what was written or sent stays in its chat. */
export const auditEntrySchema = z.object({
  seq: z.int(), at: z.int(), conversationId: z.uuid(), title: z.string(), tool: z.string(),
  input: z.object({ path: z.string(), account: z.string(), action: z.string() }).partial(),
  /** What started the request: the owner, a routine, an app event or a hand-off. */
  origin: z.string(),
  /** How it was decided: a standing permission, the owner's rules, or the owner's answer. */
  result: z.string(),
  /** The folder of the standing permission that allowed it. */
  grant: z.string().optional(),
  /** Missing when it was not run, or OpenDual stopped before it reported back. */
  outcome: z.enum(["done", "failed"]).optional(),
});
export const auditSchema = z.array(auditEntrySchema);
export type AuditEntry = z.infer<typeof auditEntrySchema>;

/** A Dual's system prompt for an ordinary chat turn, section by section, as the model receives it. */
export const promptPreviewSchema = z.array(z.object({ id: z.string(), label: z.string(), text: z.string(), chars: z.int() }));
export type PromptPreview = z.infer<typeof promptPreviewSchema>;

/** Tokens by day (this computer's time zone), counterpart and model. Cached input counts as input. */
export const spendingSchema = z.object({
  days: z.array(z.string()),
  rows: z.array(z.object({
    day: z.string(), counterpartId: z.uuid(), provider: z.string(), model: z.string(), inputTokens: z.int(), outputTokens: z.int(),
  })),
});
export type Spending = z.infer<typeof spendingSchema>;

/** Live behaviour eval runs, newest first: each case's attempts with what the checks and the judge found. */
export const evalRunsSchema = z.array(z.object({
  id: z.string(), at: z.int(), model: z.string(), judge: z.string().nullable(), rubric: z.string(), label: z.string().nullable(),
  results: z.array(z.object({
    scenario: z.string(), attempt: z.int(), passed: z.boolean(), score: z.number().nullable(), tokens: z.int(),
    failures: z.array(z.string()), reasons: z.array(z.string()), reply: z.string(),
  })),
}));
export type EvalRuns = z.infer<typeof evalRunsSchema>;

/** A reported answer, saved as a redacted scenario in the owner's local eval folder. */
export const evalCaseSchema = z.strictObject({ id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/) });
export type EvalCase = z.infer<typeof evalCaseSchema>;
