import { z } from "zod";

export const DEFAULT_COUNTERPART_ID = "c2486a01-9465-4430-a372-265a564698de";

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
    z.strictObject({ kind: z.literal("configured"), modelId: z.string().trim().min(1).max(200) }),
  ]),
  mode: z.enum(["copilot", "supervised", "autonomous"]),
  status: z.enum(["active", "archived"]),
});
export type CounterpartProfile = z.infer<typeof counterpartProfileSchema>;
