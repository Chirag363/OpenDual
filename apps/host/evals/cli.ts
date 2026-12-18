// pnpm eval:host --from-host <run-id> <scenario.json> --about "<the behaviour it checks>" [--data <host-data folder>]
//   Turns a real run into a redacted scenario. The host's data is opened read-only.
import { writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import type { MessageParam } from "@opendual/core/types";
import { settingsSchema } from "@opendual/protocol";
import { fixtureFromRun, leaks, redactor } from "./redact.ts";
import { scenarioSchema, score } from "./scenario.ts";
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

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "from-host": { type: "string" }, about: { type: "string" }, data: { type: "string" } },
  });
  const runId = values["from-host"];
  if (!runId || positionals.length !== 1 || !values.about) {
    throw new Error("Usage: pnpm eval:host --from-host <run-id> <scenario.json> --about \"<the behaviour it checks>\" [--data <folder>]");
  }
  await fromHost(runId, positionals[0]!, values.about, values.data ?? desktopData());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Evaluation failed.");
  process.exitCode = 1;
}
