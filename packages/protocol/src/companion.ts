// What a paired phone may ask the companion, and what it gets back. These are the decrypted payloads; on the wire
// every one travels sealed (see @opendual/secure-channel). The request union is the companion's whole allowlist:
// settings, keys and tool configuration have no operation at all.
import { z } from "zod";
import { areaSchema, dualSchema, phoneSetupSchema, professionsSchema } from "./dual.ts";
import { withChatMessage } from "./attachments.ts";
import { activitySchema, counterpartProfileSchema } from "./counterparts.ts";
import {
  approvalDecisionSchema, approvalsSchema, conversationSchema, conversationsSchema, cursorSchema, idSchema,
  messagesSchema, runSchema, runsSchema, approvalSchema, streamEventSchema,
  appRoutineSchema, createRoutineSchema, inboxSchema, routineOverviewSchema, updateRoutineSchema,
} from "./index.ts";

const sealed = {
  t: z.number(),
  id: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
};

export const companionRequestSchema = z.discriminatedUnion("op", [
  z.strictObject({ ...sealed, op: z.literal("pair"), name: z.string().trim().min(1).max(60) }),
  z.strictObject({ ...sealed, op: z.literal("counterparts") }),
  // Without a counterpartId both mean the default Dual, as they did before phones knew about counterparts. A desktop
  // from then refuses the field, so a phone sends it only for a counterpart that `counterparts` named.
  z.strictObject({ ...sealed, op: z.literal("conversations"), counterpartId: idSchema.optional() }),
  z.strictObject({
    ...sealed, op: z.literal("createConversation"), title: z.string().trim().min(1).max(200).optional(), counterpartId: idSchema.optional(),
  }),
  // What a phone can choose from when nobody has set up the Dual, and the one call that saves it. The bots have no
  // field for access: files, apps, keys and the web are only ever turned on at the computer.
  z.strictObject({ ...sealed, op: z.literal("setupChoices") }),
  z.strictObject({ ...sealed, op: z.literal("setUpDual"), ...phoneSetupSchema.shape }),
  z.strictObject({ ...sealed, op: z.literal("conversation"), conversationId: idSchema }),
  withChatMessage({ ...sealed, op: z.literal("send"), conversationId: idSchema }),
  z.strictObject({ ...sealed, op: z.literal("stop"), runId: idSchema }),
  z.strictObject({ ...sealed, op: z.literal("decide"), approvalId: idSchema, decision: approvalDecisionSchema.shape.decision }),
  z.strictObject({ ...sealed, op: z.literal("inbox") }),
  z.strictObject({ ...sealed, op: z.literal("automations") }),
  // One made on a phone only drafts in its chat: letting it use files or act by itself is chosen at the computer.
  z.strictObject({
    ...sealed, op: z.literal("createAutomation"), conversationId: idSchema,
    ...createRoutineSchema.pick({ name: true, prompt: true, cron: true, timeZone: true }).shape,
  }),
  z.strictObject({ ...sealed, op: z.literal("changeAutomation"), automationId: idSchema, ...updateRoutineSchema.shape }),
  z.strictObject({ ...sealed, op: z.literal("runAutomation"), automationId: idSchema }),
  z.strictObject({ ...sealed, op: z.literal("deleteAutomation"), automationId: idSchema }),
  z.strictObject({ ...sealed, op: z.literal("switchAppAutomation"), automationId: idSchema, enabled: z.boolean() }),
]);

export const conversationStateSchema = z.object({ messages: messagesSchema, runs: runsSchema, approvals: approvalsSchema });

/**
 * Who the owner can talk to from a phone, and what each is doing. Only what the phone shows: a counterpart's folder,
 * model and grants stay on the computer. A colour newer than the app reads as none rather than losing the list.
 */
export const companionCounterpartsSchema = z.object({
  counterparts: z.array(z.object({
    id: idSchema, name: z.string(), role: z.string(), templateId: z.string(),
    color: counterpartProfileSchema.shape.color.catch(undefined),
    avatar: counterpartProfileSchema.shape.avatar.catch(undefined),
    areaId: idSchema.nullish(),
    paused: z.boolean().optional(),
  })),
  activity: activitySchema,
  /** The owner's Dual and its areas: null until it is set up, absent on a computer from before there was one. */
  dual: z.object({ title: dualSchema.shape.title, areas: z.array(z.object(areaSchema.shape)) }).nullish(),
  /** Nobody has used this computer yet, so the phone offers setup first. */
  fresh: z.boolean().optional(),
});
export type CompanionCounterparts = z.infer<typeof companionCounterpartsSchema>;
/** What setup offers: lines of work, and what each job does. */
export const setupChoicesSchema = z.object({
  professions: professionsSchema,
  jobs: z.array(z.object({ id: z.string(), role: z.string(), description: z.string(), firstTask: z.string() })),
});
export type SetupChoices = z.infer<typeof setupChoicesSchema>;
export type PhoneCounterpart = CompanionCounterparts["counterparts"][number];

/** Every automation, and the ones an app event starts. The connected account behind one stays on the computer. */
export const phoneAutomationsSchema = z.object({
  items: z.array(routineOverviewSchema.element.omit({ upcoming: true }).extend({
    conversation: conversationSchema.pick({ id: true, title: true, counterpartId: true }),
  })),
  apps: z.array(z.object(appRoutineSchema.omit({ account: true }).shape)),
});
export type PhoneAutomations = z.infer<typeof phoneAutomationsSchema>;

/** What each operation returns on success. */
export const companionResults = {
  pair: z.object({ name: z.string() }),
  counterparts: companionCounterpartsSchema,
  conversations: conversationsSchema,
  createConversation: conversationSchema,
  setupChoices: setupChoicesSchema,
  setUpDual: z.object({}),
  conversation: conversationStateSchema,
  send: runSchema,
  stop: runSchema,
  decide: approvalSchema,
  inbox: inboxSchema,
  automations: phoneAutomationsSchema,
  createAutomation: z.object({}),
  changeAutomation: z.object({}),
  runAutomation: z.object({}),
  deleteAutomation: z.object({}),
  switchAppAutomation: z.object({}),
} as const;

export const companionResponseSchema = z.discriminatedUnion("ok", [
  z.object({ ...sealed, re: sealed.id, ok: z.literal(true), value: z.unknown() }),
  z.object({ ...sealed, re: sealed.id, ok: z.literal(false), status: z.int(), error: z.string() }),
]);

/** The first, and only, message a phone sends on a stream socket. */
export const streamOpenSchema = z.strictObject({ ...sealed, conversationId: idSchema, after: cursorSchema });

/** Every frame names the open request it answers and counts up from 0, so a dropped, reordered or replayed frame shows. */
export const streamFrameSchema = z.object({ ...sealed, re: sealed.id, s: z.int().nonnegative(), event: streamEventSchema });

export type CompanionRequest = z.infer<typeof companionRequestSchema>;
/** What a phone sends: a field the schema defaults, such as `attachments`, may be left out. */
export type CompanionRequestInput = z.input<typeof companionRequestSchema>;
export type CompanionOp = CompanionRequest["op"];
export type CompanionResponse = z.infer<typeof companionResponseSchema>;
export type ConversationState = z.infer<typeof conversationStateSchema>;
export type StreamOpen = z.infer<typeof streamOpenSchema>;
export type StreamFrame = z.infer<typeof streamFrameSchema>;
