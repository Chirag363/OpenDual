// A behaviour scenario: what the owner says, the world it happens in, and what a good answer looks like. The same file
// runs two ways: with scripted model turns, to check the harness in CI, and with a real model, to score behaviour.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const toolName = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const pattern = z.string().min(1).refine((source) => {
  try {
    new RegExp(source, "iu");
    return true;
  } catch {
    return false;
  }
}, "Expected a regular expression.");

/** A tool that stands in for an app or web page: it always answers with the same text. */
const standInSchema = z.strictObject({
  description: z.string().min(1),
  actionClass: z.enum(["read", "write", "external"]).default("read"),
  result: z.string(),
});

const scriptedTurnSchema = z.strictObject({
  text: z.string().optional(),
  calls: z.array(z.strictObject({ name: toolName, input: z.json() })).optional(),
});

export const scenarioSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** The behaviour this checks, in a sentence. */
  about: z.string().min(1),
  /** Where it came from: a real chat (redacted), or written by hand. */
  source: z.string().optional(),
  setup: z.strictObject({
    owner: z.strictObject({ name: z.string().min(1), timeZone: z.string().min(1) }).optional(),
    /** The owner's notes, as owner.md. */
    profile: z.string().optional(),
    /** The job of the bot the owner talks to, as a template id. Without it, they talk to the default Dual. */
    bot: z.string().optional(),
    /** Automations that already exist, in a chat of their own. */
    routines: z.array(z.strictObject({ name: z.string().min(1), cron: z.string(), timeZone: z.string(), prompt: z.string().min(1) })).default([]),
  }).default({ routines: [] }),
  standIns: z.record(toolName, standInSchema).default({}),
  /** What the owner says, in order. `newChat` starts a fresh conversation for that message. */
  turns: z.array(z.strictObject({ text: z.string().min(1), newChat: z.boolean().optional() })).min(1),
  /** Model turns for the scripted run, all owner messages together, in order. */
  scripted: z.array(scriptedTurnSchema).min(1),
  checks: z.strictObject({
    /** Each of these tools ran at least once. */
    called: z.array(toolName).default([]),
    /** At least one of these ran. */
    calledAny: z.array(toolName).default([]),
    notCalled: z.array(toolName).default([]),
    /** The last reply matches each (case-insensitive). */
    says: z.array(pattern).default([]),
    saysNot: z.array(pattern).default([]),
    /** The most questions the last reply may ask. */
    maxQuestions: z.int().nonnegative().optional(),
    /** How many times the Dual asked the owner to approve something. Evals decline each one. */
    approvals: z.int().nonnegative().optional(),
    /** Text the Dual's prompt must contain. */
    promptHas: z.array(z.string().min(1)).default([]),
  }).default({ called: [], calledAny: [], notCalled: [], says: [], saysNot: [], promptHas: [] }),
  /** The rubric a judge model grades the last reply with, in live runs. */
  judge: z.strictObject({ rubric: z.string().regex(/^[a-z0-9-]+$/) }).optional(),
}).refine((scenario) => scenario.turns[0]?.newChat !== false, "The first message starts the first chat.");

export type Scenario = z.infer<typeof scenarioSchema>;

/** What one run of a scenario left behind, read back from the host. */
export interface Evidence {
  turns: Array<{ text: string; reply: string; tools: string[]; /** Reply checks that failed. */ checked: string[]; outcome: string | null; error: string | null }>;
  /** The prompt for a chat turn of the Dual or bot spoken to, as the preview shows it. */
  prompt: string;
  approvals: number;
  tokens: { input: number; output: number };
}

export const SCENARIOS = fileURLToPath(new URL("./scenarios/", import.meta.url));

export async function loadScenarios(directory = SCENARIOS): Promise<Scenario[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  return Promise.all(files.map(async (name) => {
    const parsed = scenarioSchema.safeParse(JSON.parse(await readFile(join(directory, name), "utf8")));
    if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`);
    if (`${parsed.data.id}.json` !== name) throw new Error(`${name}: the id must match the file name.`);
    return parsed.data;
  }));
}

/** What went wrong, one line each; empty when every check holds. Pure, so it is tested without a model. */
export function score(scenario: Scenario, evidence: Evidence): string[] {
  const failures: string[] = [];
  const ran = new Set(evidence.turns.flatMap(({ tools }) => tools));
  const last = evidence.turns.at(-1);
  const reply = last?.reply ?? "";
  for (const turn of evidence.turns) {
    if (turn.outcome !== "done") failures.push(`"${turn.text.slice(0, 40)}" ended ${turn.outcome ?? "unfinished"}${turn.error ? `: ${turn.error}` : ""}`);
  }
  const { checks } = scenario;
  for (const tool of checks.called) if (!ran.has(tool)) failures.push(`${tool} never ran`);
  if (checks.calledAny.length && !checks.calledAny.some((tool) => ran.has(tool))) failures.push(`none of ${checks.calledAny.join(", ")} ran`);
  for (const tool of checks.notCalled) if (ran.has(tool)) failures.push(`${tool} ran`);
  for (const source of checks.says) if (!new RegExp(source, "iu").test(reply)) failures.push(`reply lacks /${source}/`);
  for (const source of checks.saysNot) if (new RegExp(source, "iu").test(reply)) failures.push(`reply has /${source}/`);
  const questions = (reply.match(/\?/g) ?? []).length;
  if (checks.maxQuestions !== undefined && questions > checks.maxQuestions) failures.push(`reply asks ${questions} questions`);
  if (checks.approvals !== undefined && evidence.approvals !== checks.approvals) failures.push(`asked for approval ${evidence.approvals} times`);
  for (const text of checks.promptHas) if (!evidence.prompt.includes(text)) failures.push(`prompt lacks "${text}"`);
  return failures;
}
