// pnpm eval:host --from-host <run-id> <scenario.json> --about "<the behaviour it checks>" [--data <host-data folder>]
//   Turns a real run into a redacted scenario. The host's data is opened read-only.
// OPENDUAL_EVAL_LIVE=1 pnpm eval:host --live [--only a,b] [--repeat 3] [--label <name>] [--correct] [--data <folder>]
//   Plays every scenario against the model OPENDUAL_PROVIDER and OPENDUAL_MODEL name (Codex uses the desktop app's
//   ChatGPT sign-in). OPENDUAL_JUDGE_PROVIDER, OPENDUAL_JUDGE_MODEL and OPENDUAL_JUDGE_BASE_URL pick the judge, best
//   another vendor than the model under test; without them only the checks run. Every attempt is kept in the data
//   folder's evals.sqlite, shown in Settings → Evals. --correct lets a failed reply check hold the reply back for one more try. Costs tokens: never in CI.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { codexModels } from "@opendual/core/providers/codex";
import type { MessageParam, Provider } from "@opendual/core/types";
import { settingsSchema, type Settings } from "@opendual/protocol";
import { codexEngine, findCodex } from "../src/codex.ts";
import { evalRecorder } from "../src/eval-results.ts";
import { defaultSettings, providerFor } from "../src/host.ts";
import { judge, type Verdict } from "./judge.ts";
import { fixtureFromRun, leaks, redactor, stringsIn } from "./redact.ts";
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
  const found = leaks(stringsIn(scenario), known.map(({ value }) => value));
  if (found.length) throw new Error(`Not written: the scenario still holds ${found.join(", ")}.`);
  const failures = score(scenario, await runScenario(scenario, { runMs: 30_000 }));
  if (failures.length) throw new Error(`Not written: the run does not replay (${failures.join("; ")}).`);
  await writeFile(destination, json, { flag: "wx" });
  console.log(`Wrote ${destination}. Read it before committing: names of other people are not found automatically. Then add checks for what a good answer does.`);
}

const RUBRIC = "reply-v1";

/** A model to talk to directly, for the judge. Codex runs from the given folder's sign-in. */
function directProvider(settings: Settings, codexHome: string): { provider: Provider; close(): void } {
  if (settings.provider !== "codex") return { provider: providerFor(settings), close: () => {} };
  const engine = codexEngine(() => findCodex(), { ...process.env, CODEX_HOME: codexHome });
  const models = codexModels(engine);
  return { provider: models.provider({ model: settings.model, effort: "medium" }), close: () => (models.close(), engine.close()) };
}

/** One run passes when every check holds and the judge, if any, finds at most one lapse. */
const passes = (failures: string[], verdict?: Verdict) => failures.length === 0 && (verdict?.score ?? 1) >= 0.5;

async function live(options: { only?: string[]; repeat: number; label?: string; correct?: boolean; dataDir: string }): Promise<void> {
  if (process.env.OPENDUAL_EVAL_LIVE !== "1" || process.env.CI) throw new Error("Live evals call a real model and cost tokens: set OPENDUAL_EVAL_LIVE=1, outside CI.");
  const settings = defaultSettings();
  const codexHome = join(options.dataDir, "codex");
  const judgeSettings = process.env.OPENDUAL_JUDGE_PROVIDER || process.env.OPENDUAL_JUDGE_MODEL ? defaultSettings({
    OPENDUAL_PROVIDER: process.env.OPENDUAL_JUDGE_PROVIDER, OPENDUAL_MODEL: process.env.OPENDUAL_JUDGE_MODEL, OPENDUAL_BASE_URL: process.env.OPENDUAL_JUDGE_BASE_URL,
  }) : undefined;
  const scenarios = (await loadScenarios()).filter(({ id }) => !options.only || options.only.includes(id));
  if (!scenarios.length) throw new Error("No scenario matches --only.");
  const judging = judgeSettings && directProvider(judgeSettings, codexHome);
  const recorder = evalRecorder(join(options.dataDir, "evals.sqlite"), {
    id: randomUUID(), at: Date.now(), model: `${settings.provider}:${settings.model}`,
    judge: judgeSettings ? `${judgeSettings.provider}:${judgeSettings.model}` : null, rubric: RUBRIC, label: options.label ?? null,
  });
  let passed = 0;
  try {
    for (const scenario of scenarios) {
      for (let attempt = 1; attempt <= options.repeat; attempt++) {
        process.stdout.write(`${scenario.id} ${attempt}/${options.repeat} `);
        let result;
        try {
          const evidence = await runScenario(scenario, { live: { settings, codexHome }, runMs: 180_000, correctReplies: options.correct });
          const failures = score(scenario, evidence);
          if (evidence.approvals) failures.push(`asked for ${evidence.approvals} approvals`);
          let verdict: Verdict | undefined;
          try {
            if (judging && scenario.judge) verdict = await judge(judging.provider, scenario.judge.rubric, evidence);
          } catch (error) {
            // Not the Dual's failure, but an ungraded run must not count as a pass. Its reply is kept.
            failures.push(`not judged: ${error instanceof Error ? error.message : String(error)}`);
          }
          result = {
            passed: passes(failures, verdict), score: verdict?.score ?? null, tokens: evidence.tokens.input + evidence.tokens.output,
            failures, reasons: [...verdict?.reasons ?? [], ...evidence.turns.flatMap(({ checked }) => checked.map((check) => `Reply check: ${check}`))], reply: evidence.turns.at(-1)?.reply ?? "",
          };
        } catch (error) {
          result = { passed: false, score: null, tokens: 0, failures: [error instanceof Error ? error.message : String(error)], reasons: [], reply: "" };
        }
        recorder.record({ scenario: scenario.id, attempt, ...result });
        if (result.passed) passed++;
        console.log(result.passed ? "pass" : "fail");
      }
    }
  } finally {
    recorder.close();
    judging?.close();
  }
  console.log(`${passed} of ${scenarios.length * options.repeat} runs passed. See Settings → Evals in OpenDual.`);
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "from-host": { type: "string" }, about: { type: "string" }, data: { type: "string" },
      live: { type: "boolean" }, only: { type: "string" }, repeat: { type: "string" }, label: { type: "string" }, correct: { type: "boolean" },
    },
  });
  if (values.live) {
    const repeat = Number(values.repeat ?? 3);
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error("--repeat takes 1 to 10.");
    await live({ only: values.only?.split(","), repeat, label: values.label, correct: values.correct, dataDir: values.data ?? desktopData() });
    process.exit();
  }
  const runId = values["from-host"];
  if (!runId || positionals.length !== 1 || !values.about) {
    throw new Error([
      "Usage: pnpm eval:host --from-host <run-id> <scenario.json> --about \"<the behaviour it checks>\" [--data <folder>]",
      "       OPENDUAL_EVAL_LIVE=1 pnpm eval:host --live [--only <id>,<id>] [--repeat 3] [--label <name>] [--correct] [--data <folder>]",
    ].join("\n"));
  }
  await fromHost(runId, positionals[0]!, values.about, values.data ?? desktopData());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Evaluation failed.");
  process.exitCode = 1;
}
