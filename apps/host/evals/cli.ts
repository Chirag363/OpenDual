// pnpm eval:host --from-host <run-id> <scenario.json> --about "<the behaviour it checks>" [--data <host-data folder>]
//   Turns a real run into a redacted scenario. The host's data is opened read-only.
// OPENDUAL_EVAL_LIVE=1 pnpm eval:host --live [--only a,b] [--repeat 3] [--compare <older report.json>] [--data <folder>]
//   Plays every scenario against the model OPENDUAL_PROVIDER and OPENDUAL_MODEL name (Codex uses the desktop app's
//   ChatGPT sign-in). OPENDUAL_JUDGE_PROVIDER, OPENDUAL_JUDGE_MODEL and OPENDUAL_JUDGE_BASE_URL pick the judge, best
//   another vendor than the model under test; without them only the checks run. Costs tokens: never in CI.
import { readFile, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { codexModels } from "@opendual/core/providers/codex";
import type { MessageParam, Provider } from "@opendual/core/types";
import { settingsSchema, type Settings } from "@opendual/protocol";
import { z } from "zod";
import { codexEngine, findCodex } from "../src/codex.ts";
import { defaultSettings, providerFor } from "../src/host.ts";
import { judge, type Verdict } from "./judge.ts";
import { fixtureFromRun, leaks, redactor } from "./redact.ts";
import { loadScenarios, scenarioSchema, score } from "./scenario.ts";
import { runScenario } from "./world.ts";

/** Where the desktop app keeps the host's data. */
function desktopData(): string {
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "OpenDual", "host-data");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "OpenDual", "host-data");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "OpenDual", "host-data");
}

async function fromHost(runId: string, destination: string, about: string, dataDir: string): Promise<void> {
  const db = new DatabaseSync(join(dataDir, "host.sqlite"), { readOnly: true });
  let messages: MessageParam[];
  let settings;
  try {
    messages = db.prepare("SELECT body FROM messages WHERE run_id = ? ORDER BY id").all(runId).map((row) => JSON.parse(String(row.body)) as MessageParam);
    const saved = db.prepare("SELECT body FROM settings WHERE id = 1").get();
    settings = saved ? settingsSchema.partial().parse(JSON.parse(String(saved.body))) : undefined;
  } finally {
    db.close();
  }
  if (!messages.length) throw new Error("No run with that id.");
  const name = settings?.owner?.name ?? "";
  const known = [
    ...[name, ...name.split(/\s+/)].map((value) => ({ value, as: "Sam" })),
    ...[dataDir, homedir(), userInfo().username].map((value) => ({ value, as: "[private]" })),
    ...["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "COMPOSIO_API_KEY"].flatMap((key) => process.env[key] ? [{ value: process.env[key], as: "[key]" }] : []),
  ];
  const id = basename(destination, ".json");
  const scenario = scenarioSchema.parse(fixtureFromRun(messages, { id, about, timeZone: settings?.owner?.timeZone ?? "UTC", redact: redactor(known) }));
  const json = `${JSON.stringify(scenario, null, 2)}\n`;
  const found = leaks(json, known.map(({ value }) => value));
  if (found.length) throw new Error(`Not written: the scenario still holds ${found.join(", ")}.`);
  const failures = score(scenario, await runScenario(scenario, { runMs: 30_000 }));
  if (failures.length) throw new Error(`Not written: the run does not replay (${failures.join("; ")}).`);
  await writeFile(destination, json, { flag: "wx" });
  console.log(`Wrote ${destination}. Read it before committing: names of other people are not found automatically. Then add checks for what a good answer does.`);
}

const RUBRIC = "reply-v1";
const reportSchema = z.object({
  model: z.string(), judge: z.string().nullable(), rubric: z.string(), at: z.string(),
  cases: z.record(z.string(), z.object({
    runs: z.int(), passed: z.int(), meanScore: z.number().nullable(), tokens: z.number(), failures: z.array(z.string()), reasons: z.array(z.string()),
    /** The last reply of each run that failed, to see why. */
    replies: z.array(z.string()).default([]),
  })),
});
type Report = z.infer<typeof reportSchema>;

/** A model to talk to directly, for the judge. Codex runs from the given folder's sign-in. */
function directProvider(settings: Settings, codexHome: string): { provider: Provider; close(): void } {
  if (settings.provider !== "codex") return { provider: providerFor(settings), close: () => {} };
  const engine = codexEngine(() => findCodex(), { ...process.env, CODEX_HOME: codexHome });
  const models = codexModels(engine);
  return { provider: models.provider({ model: settings.model, effort: "medium" }), close: () => (models.close(), engine.close()) };
}

/** One run passes when every check holds and the judge, if any, finds at most one lapse. */
const passes = (failures: string[], verdict?: Verdict) => failures.length === 0 && (verdict?.score ?? 1) >= 0.5;

async function live(options: { only?: string[]; repeat: number; compare?: string; dataDir: string }): Promise<void> {
  if (process.env.OPENDUAL_EVAL_LIVE !== "1" || process.env.CI) throw new Error("Live evals call a real model and cost tokens: set OPENDUAL_EVAL_LIVE=1, outside CI.");
  const settings = defaultSettings();
  const codexHome = join(options.dataDir, "codex");
  const judgeSettings = process.env.OPENDUAL_JUDGE_PROVIDER || process.env.OPENDUAL_JUDGE_MODEL ? defaultSettings({
    OPENDUAL_PROVIDER: process.env.OPENDUAL_JUDGE_PROVIDER, OPENDUAL_MODEL: process.env.OPENDUAL_JUDGE_MODEL, OPENDUAL_BASE_URL: process.env.OPENDUAL_JUDGE_BASE_URL,
  }) : undefined;
  const judging = judgeSettings && directProvider(judgeSettings, codexHome);
  const scenarios = (await loadScenarios()).filter(({ id }) => !options.only || options.only.includes(id));
  if (!scenarios.length) throw new Error("No scenario matches --only.");
  const report: Report = {
    model: `${settings.provider}:${settings.model}`, judge: judgeSettings ? `${judgeSettings.provider}:${judgeSettings.model}` : null,
    rubric: RUBRIC, at: new Date().toISOString(), cases: {},
  };
  try {
    for (const scenario of scenarios) {
      const failures = new Set<string>();
      const reasons = new Set<string>();
      const scores: number[] = [];
      const replies: string[] = [];
      let passed = 0;
      let tokens = 0;
      for (let attempt = 1; attempt <= options.repeat; attempt++) {
        process.stdout.write(`${scenario.id} ${attempt}/${options.repeat} `);
        try {
          const evidence = await runScenario(scenario, { live: { settings, codexHome }, runMs: 180_000 });
          tokens += evidence.tokens.input + evidence.tokens.output;
          const found = score(scenario, evidence);
          if (evidence.approvals) found.push(`asked for ${evidence.approvals} approvals`);
          const verdict = judging && scenario.judge ? await judge(judging.provider, scenario.judge.rubric, evidence) : undefined;
          if (verdict) scores.push(verdict.score);
          for (const reason of verdict?.reasons ?? []) reasons.add(reason);
          for (const failure of found) failures.add(failure);
          if (passes(found, verdict)) passed++;
          else replies.push(evidence.turns.at(-1)?.reply ?? "");
          console.log(passes(found, verdict) ? "pass" : "fail");
        } catch (error) {
          failures.add(error instanceof Error ? error.message : String(error));
          console.log("error");
        }
      }
      report.cases[scenario.id] = {
        runs: options.repeat, passed, meanScore: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
        tokens: Math.round(tokens / options.repeat), failures: [...failures], reasons: [...reasons], replies,
      };
    }
  } finally {
    judging?.close();
  }
  const older = options.compare ? reportSchema.parse(JSON.parse(await readFile(options.compare, "utf8"))) : undefined;
  await writeFile("eval-host-report.json", `${JSON.stringify(report, null, 2)}\n`);
  await writeFile("eval-host-report.md", markdown(report, older));
  const total = Object.values(report.cases);
  console.log(`${total.reduce((sum, item) => sum + item.passed, 0)} of ${total.reduce((sum, item) => sum + item.runs, 0)} runs passed. Report: eval-host-report.md`);
}

function markdown(report: Report, older?: Report): string {
  const rate = (item: Report["cases"][string]) => item.passed / item.runs;
  const delta = (now: number, before?: number) => before === undefined ? "" : ` (${now >= before ? "+" : ""}${Math.round((now - before) * 100)})`;
  const rows = Object.entries(report.cases).map(([id, item]) => {
    const before = older?.cases[id];
    const score = item.meanScore === null ? "–" : `${item.meanScore.toFixed(2)}${delta(item.meanScore, before?.meanScore ?? undefined)}`;
    const notes = [...item.failures, ...item.reasons].map((note) => note.replace(/[|\r\n]/g, " ")).join("; ");
    return `| ${id} | ${item.passed}/${item.runs}${delta(rate(item), before && rate(before))} | ${score} | ${item.tokens} | ${notes} |`;
  });
  return [
    "# OpenDual behaviour evals", "",
    `Model ${report.model}, judge ${report.judge ?? "none"} with ${report.rubric}, ${report.at}.${older ? ` Compared with ${older.model} on ${older.at}; changes in points.` : ""}`, "",
    "| Case | Passed | Judge | Tokens per run | Notes |", "| --- | --- | --- | --- | --- |", ...rows, "",
    ...Object.entries(report.cases).flatMap(([id, item]) => item.replies.map((reply) => `## ${id}, a failed reply\n\n${reply.replace(/^/gm, "> ")}\n`)),
  ].join("\n");
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "from-host": { type: "string" }, about: { type: "string" }, data: { type: "string" },
      live: { type: "boolean" }, only: { type: "string" }, repeat: { type: "string" }, compare: { type: "string" },
    },
  });
  if (values.live) {
    const repeat = Number(values.repeat ?? 3);
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error("--repeat takes 1 to 10.");
    await live({ only: values.only?.split(","), repeat, compare: values.compare, dataDir: values.data ?? desktopData() });
    process.exit();
  }
  const runId = values["from-host"];
  if (!runId || positionals.length !== 1 || !values.about) {
    throw new Error([
      "Usage: pnpm eval:host --from-host <run-id> <scenario.json> --about \"<the behaviour it checks>\" [--data <folder>]",
      "       OPENDUAL_EVAL_LIVE=1 pnpm eval:host --live [--only <id>,<id>] [--repeat 3] [--compare <report.json>] [--data <folder>]",
    ].join("\n"));
  }
  await fromHost(runId, positionals[0]!, values.about, values.data ?? desktopData());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Evaluation failed.");
  process.exitCode = 1;
}
