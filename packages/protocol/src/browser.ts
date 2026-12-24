// A bot's private browser, as the owner sees it and drives it from the Computer tab.
import { z } from "zod";

/** The page's size in a bot's browser. Pointer positions are in these pixels. */
export const BROWSER_WIDTH = 1280;
export const BROWSER_HEIGHT = 800;

const x = z.number().min(0).max(BROWSER_WIDTH);
const y = z.number().min(0).max(BROWSER_HEIGHT);

/** What the owner does with the mouse and keyboard while they have control. */
export const browserInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), x, y }),
  /** `clicks` is 2 for the second press of a double click. */
  z.strictObject({ kind: z.enum(["down", "up"]), x, y, clicks: z.int().min(1).max(3).optional() }),
  z.strictObject({ kind: z.literal("wheel"), x, y, dx: z.number().min(-5_000).max(5_000), dy: z.number().min(-5_000).max(5_000) }),
  z.strictObject({ kind: z.literal("text"), text: z.string().min(1).max(10_000) }),
  z.strictObject({ kind: z.literal("key"), key: z.string().regex(/^(?:(?:Control|Shift|Alt|Meta)\+){0,3}(?:[A-Za-z][A-Za-z0-9]{0,19}|[\x21-\x7e])$/) }),
]);
export type BrowserInput = z.infer<typeof browserInputSchema>;

const site = z.string().regex(/^[a-z0-9.-]{1,253}$/);
export const browserActionSchema = z.discriminatedUnion("type", [
  /** Opens the browser if it is closed, and holds the bot back until `release`. */
  z.strictObject({ type: z.literal("take") }),
  z.strictObject({ type: z.literal("release") }),
  /** Takes control and writes down what the owner does, until `release`. The steps stay until `forget`. */
  z.strictObject({ type: z.enum(["teach", "forget"]) }),
  z.strictObject({ type: z.literal("go"), address: z.string().trim().min(1).max(4_000) }),
  z.strictObject({ type: z.enum(["back", "forward", "reload", "newTab"]) }),
  z.strictObject({ type: z.enum(["selectTab", "closeTab"]), tab: z.int().min(0).max(100) }),
  z.strictObject({ type: z.literal("input"), events: z.array(browserInputSchema).min(1).max(200) }),
  z.strictObject({ type: z.literal("signOut"), site }),
  /** Answers the question a page is asking. */
  z.strictObject({ type: z.literal("answer"), accept: z.boolean(), text: z.string().max(4_000).optional() }),
  /** Closes the browser and deletes its sign-ins, cookies and history. Downloads stay. */
  z.strictObject({ type: z.literal("clear") }),
]);
export type BrowserAction = z.infer<typeof browserActionSchema>;

export const browserStateSchema = z.object({
  /** False when this computer has no browser OpenDual can use. */
  available: z.boolean(),
  open: z.boolean(),
  /** Who is using it: the bot waits while the owner has control. */
  control: z.enum(["bot", "owner"]),
  address: z.string(),
  tabs: z.array(z.object({ title: z.string(), active: z.boolean() })),
  /** A question from the page, which waits for the owner while they have control. */
  question: z.object({ site: z.string(), kind: z.enum(["alert", "confirm", "prompt"]), message: z.string(), value: z.string() }).optional(),
  /** The steps the owner showed the bot, while they are shown and until they are saved or thrown away. */
  lesson: z.object({ recording: z.boolean(), steps: z.array(z.string()) }).optional(),
  /** Sites the owner used while they had control that still hold a sign-in or other cookies. */
  sites: z.array(z.string()),
  files: z.array(z.object({ name: z.string(), bytes: z.number() })),
});
export type BrowserState = z.infer<typeof browserStateSchema>;

/** What a bot did in its browser during one task, in order. `picture` names the page's picture right after, when there is one. */
export const replaySchema = z.array(z.object({
  at: z.number(),
  did: z.string(),
  site: z.string(),
  /** Why there is no picture: the page held a password or card number, or did not answer. */
  missing: z.enum(["private", "failed"]).optional(),
  picture: z.string().regex(/^\d{1,3}\.jpg$/).optional(),
}));
export type Replay = z.infer<typeof replaySchema>;
export const replayPictureSchema = z.object({ jpeg: z.string().nullable() });

/** The state, with a new picture of the page when it changed since `after`. */
export const browserViewSchema = browserStateSchema.extend({
  frame: z.object({ seq: z.int(), jpeg: z.string() }).optional(),
});
export type BrowserView = z.infer<typeof browserViewSchema>;
