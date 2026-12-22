// The owner's Dual: who it is at work, and the areas its bots are grouped in. Bots do jobs; they have no character of
// their own.
import { z } from "zod";
import { counterpartProfileSchema, createCounterpartSchema, traitsSchema } from "./counterparts.ts";

const label = counterpartProfileSchema.shape.name;
const slug = z.string().max(64).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
const unique = <T>(key: (item: T) => string) => (items: T[]) => new Set(items.map(key)).size === items.length;

export const MAX_AREAS = 12;
export const areaSchema = z.strictObject({ id: z.uuid(), name: label });
export type Area = z.infer<typeof areaSchema>;

export const dualSchema = z.strictObject({
  revision: z.int().nonnegative(),
  /** The profession it started from. `title` is what the owner calls it. */
  profession: slug,
  title: label,
  /** What good work means here, in the owner's words. */
  standards: z.string().trim().max(2_000),
  /** What no bot may ever do. */
  never: z.string().trim().max(1_000),
  voice: traitsSchema,
  areas: z.array(areaSchema).min(1).max(MAX_AREAS)
    .refine(unique<Area>(({ id }) => id), "Use each area once.")
    .refine(unique<Area>(({ name }) => name.toLowerCase()), "Give each area its own name."),
});
export type Dual = z.infer<typeof dualSchema>;

/** A starting point for one line of work: suggestions only. `jobs` are template ids. */
export const professionSchema = z.object({
  id: slug, title: label, description: z.string(), standards: z.string(),
  areas: z.array(z.object({ name: label, jobs: z.array(slug) })),
});
export type Profession = z.infer<typeof professionSchema>;
export const professionsSchema = z.array(professionSchema);

/** `fresh`: nobody has set up a Dual or chatted on this host yet, so a device that connects should offer setup. */
export const dualStateSchema = z.object({ dual: dualSchema.nullable(), fresh: z.boolean() });
export type DualState = z.infer<typeof dualStateSchema>;

const bot = z.strictObject({ id: z.uuid(), templateId: slug, areaId: z.uuid() });
const setup = { dual: dualSchema.omit({ revision: true }) };
const bots = <T extends z.ZodType<{ id: string }>>(item: T) => z.array(item).max(25).refine((items) => new Set(items.map(({ id }) => id)).size === items.length, "Use each bot once.");
/** Everything setup creates, saved together or not at all. The same request again finds what the first one made. */
export const setupDualSchema = z.strictObject({
  ...setup,
  bots: bots(bot.extend({ workspace: createCounterpartSchema.shape.workspace, web: createCounterpartSchema.shape.web })),
});
export type SetupDual = z.infer<typeof setupDualSchema>;
/** Setup from a phone, which can never give a bot access to anything. */
export const phoneSetupSchema = z.strictObject({ ...setup, bots: bots(bot) });
export type PhoneSetup = z.infer<typeof phoneSetupSchema>;

/** Bots under each area, in the owner's order. Those in no known area come last, under `null`. */
export function byArea<T extends { areaId?: string | null }>(items: readonly T[], dual: Pick<Dual, "areas"> | null | undefined): { area: Area | null; items: T[] }[] {
  const areas = dual?.areas ?? [];
  const known = new Set(areas.map(({ id }) => id));
  const rest = items.filter(({ areaId }) => !areaId || !known.has(areaId));
  return [
    ...areas.map((area) => ({ area, items: items.filter(({ areaId }) => areaId === area.id) })),
    ...(rest.length ? [{ area: null, items: rest }] : []),
  ];
}
