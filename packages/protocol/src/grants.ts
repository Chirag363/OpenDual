// Standing permissions: what the owner lets a counterpart do without asking each time.
import { z } from "zod";

/**
 * A name that always asks: hidden ones can configure or run programs, and a Windows short name (GIT~1 for .git) or an
 * invisible character can stand for a hidden one.
 */
export const guardedName = (name: string): boolean => /^\.|~\d|\p{Cf}/u.test(name);

/**
 * A folder inside the project folder, as plain names joined by "/". Never the project folder itself or anything hidden
 * (such as .git, whose files can run code), so one permission stays narrow.
 */
export const grantFolderSchema = z.string().max(512).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}:]+$/u).regex(/^[^\\/]/, "Use a folder inside the project.")
  .transform((path) => path.split(/[\\/]+/).map((part) => part.trim()).filter((part) => part && part !== ".").join("/"))
  .refine((path) => path !== "" && path.split("/").every((part) => !guardedName(part) && !part.endsWith(".")), "Choose a named folder inside the project.");

export const createGrantSchema = z.strictObject({
  folder: grantFolderSchema,
  /** How long it lasts, or null until the owner removes it. */
  days: z.int().min(1).max(365).nullable().default(30),
  perDay: z.int().min(1).max(100).default(10),
});
export type CreateGrant = z.input<typeof createGrantSchema>;

/** Saving files in one folder of the project. ponytail: the only standing action; add an `action` value when another is narrow enough. */
export const standingGrantSchema = z.object({
  id: z.uuid(), counterpartId: z.uuid(), action: z.literal("write_file"),
  folder: z.string(), perDay: z.int(), createdAt: z.int(), expiresAt: z.int().nullable(),
  /** Saves it allowed in the last 24 hours. */
  usedToday: z.int(),
});
export const revokeGrantSchema = z.strictObject({ revoked: z.literal(true) });
export const standingGrantsSchema = z.array(standingGrantSchema);
export type StandingGrant = z.infer<typeof standingGrantSchema>;
