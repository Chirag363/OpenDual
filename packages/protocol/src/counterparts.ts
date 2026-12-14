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
});
export type CounterpartProfile = z.infer<typeof counterpartProfileSchema>;

export const counterpartTemplatesSchema = z.array(counterpartTemplateSchema);
export const counterpartProfilesSchema = z.array(counterpartProfileSchema);

const editable = counterpartProfileSchema.pick({
  name: true, role: true, style: true, responsibilities: true, model: true,
}).partial();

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
