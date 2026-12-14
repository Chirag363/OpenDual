import { z } from "zod";

export const DEFAULT_COUNTERPART_ID = "c2486a01-9465-4430-a372-265a564698de";

const factId = z.string().regex(/^[0-9a-f]{32}$/);
export const memoryChangeSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("forget"), factId }),
  z.strictObject({ action: z.enum(["share", "revoke"]), factId, recipient: z.uuid() }),
]);
export type MemoryChange = z.infer<typeof memoryChangeSchema>;
export const savedFactsSchema = z.array(z.object({
  id: factId, owner: z.uuid(), text: z.string(), recipients: z.array(z.uuid()),
}));
export type SavedFact = z.infer<typeof savedFactsSchema>[number];

const label = z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u);
const description = z.string().trim().min(1).max(500);
const identity = {
  role: label,
  style: description,
  responsibilities: z.array(description).max(30),
};
const templateId = z.string().max(64).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
const version = z.int().positive();

// Recommendations are display data. Creating a profile never authorizes a tool.
export const counterpartTemplateSchema = z.strictObject({
  id: templateId,
  version,
  ...identity,
  description,
  suggestedTools: z.array(label).max(30),
  suggestedApps: z.array(label).max(30),
  suggestedRoutines: z.array(description).max(10),
  firstTask: description,
});
export type CounterpartTemplate = z.infer<typeof counterpartTemplateSchema>;

export const counterpartColors = ["sky", "coral", "lilac", "lime", "amber"] as const;
const level = z.int().min(0).max(100);
// Personality as three dials: gentle (0) to direct (100), brief to thorough, asks first to proposes and acts.
export const traitsSchema = z.strictObject({ tone: level, detail: level, initiative: level });
export type Traits = z.infer<typeof traitsSchema>;

export const counterpartProfileSchema = z.strictObject({
  id: z.uuid(),
  templateId,
  templateVersion: version,
  revision: version,
  name: label,
  ...identity,
  model: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("inherit") }),
    z.strictObject({
      kind: z.literal("configured"), modelId: z.string().trim().min(1).max(200),
      provider: z.enum(["anthropic", "openai-compatible"]).optional(),
    }),
  ]),
  workspace: z.strictObject({
    root: z.string().min(1).max(4096),
    access: z.enum(["read", "write"]),
  }).nullable().optional(),
  mode: z.enum(["copilot", "supervised", "autonomous"]),
  status: z.enum(["active", "archived"]),
  color: z.enum(counterpartColors).optional(),
  traits: traitsSchema.optional(),
});
export type CounterpartProfile = z.infer<typeof counterpartProfileSchema>;

export const counterpartTemplatesSchema = z.array(counterpartTemplateSchema);
export const counterpartProfilesSchema = z.array(counterpartProfileSchema);

const editable = counterpartProfileSchema.pick({
  name: true, role: true, style: true, responsibilities: true, model: true, color: true, traits: true,
}).partial();

/** What each counterpart is doing now, for the sidebar and the Needs you list. */
export const activitySchema = z.array(z.object({
  counterpartId: z.uuid(), conversationId: z.uuid(), title: z.string(), state: z.enum(["waiting", "working"]),
}));
export type Activity = z.infer<typeof activitySchema>[number];

/** Instructions that carry the owner's chosen personality into the system prompt. */
export function traitLines(traits: Traits | undefined): string[] {
  if (!traits) return [];
  const pick = (value: number, low: string, mid: string, high: string) => value < 35 ? low : value > 65 ? high : mid;
  return [
    pick(traits.tone, "Be gentle and encouraging.", "Be friendly and plain.", "Be direct. Lead with the problem."),
    pick(traits.detail, "Keep answers short.", "Give enough detail to act on.", "Be thorough and explain your reasoning."),
    pick(traits.initiative, "Ask before doing anything beyond what was asked.", "Suggest next steps and wait for a yes.",
      "Propose the next action yourself and prepare it, then ask for approval."),
  ];
}

// Reuse the same client-generated id when retrying a create after a lost response.
export const createCounterpartSchema = editable.extend({
  id: z.uuid(), templateId, templateVersion: version, name: label,
  workspace: counterpartProfileSchema.shape.workspace,
});
export type CreateCounterpart = z.input<typeof createCounterpartSchema>;
export const updateCounterpartSchema = editable.extend({
  workspace: counterpartProfileSchema.shape.workspace,
  revision: version,
  status: counterpartProfileSchema.shape.status.optional(),
}).refine((input) => Object.keys(input).some((key) => key !== "revision"));
export type UpdateCounterpart = z.input<typeof updateCounterpartSchema>;
