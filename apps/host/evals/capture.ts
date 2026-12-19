// Saves a real run as a redacted scenario, on this computer only. The same path serves the CLI and the desktop's
// "Report a bad answer" action. A case is written only after its scripted turns replay through a throwaway host.
import { mkdir, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { dirname } from "node:path";
import type { MessageParam } from "@opendual/core/types";
import { readToken, savedOpenAIKeys } from "../src/config.ts";
import { fixtureFromRun, leaks, redactor, stringsIn } from "./redact.ts";
import { scenarioSchema, score, type Scenario } from "./scenario.ts";
import { runScenario } from "./world.ts";

/** Names, folders and keys this machine knows about, replaced before the scenario is scanned or written. */
function knownPrivateValues(dataDir: string, ownerName: string): Array<{ value: string; as: string }> {
  const paths = [dataDir, homedir()].flatMap((value) => {
    const slash = value.replaceAll("\\", "/");
    return slash === value ? [value] : [value, slash];
  });
  let hostToken = "";
  try { hostToken = readToken(dataDir); } catch { /* CLI or throwaway folder without a token file. */ }
  return [
    ...[ownerName, ...ownerName.split(/\s+/)].map((value) => ({ value, as: "Sam" })),
    ...[...paths, userInfo().username].map((value) => ({ value, as: "[private]" })),
    ...(hostToken ? [{ value: hostToken, as: "[key]" }] : []),
    ...["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "COMPOSIO_API_KEY"].flatMap((key) =>
      process.env[key] ? [{ value: process.env[key], as: "[key]" }] : []),
    ...Object.values(savedOpenAIKeys(process.env)).map((value) => ({ value, as: "[key]" })),
  ];
}

export async function captureScenario(messages: readonly MessageParam[], options: {
  id: string;
  about: string;
  timeZone: string;
  ownerName?: string;
  dataDir: string;
  destination: string;
}): Promise<Scenario> {
  const known = knownPrivateValues(options.dataDir, options.ownerName ?? "");
  const scenario = scenarioSchema.parse(fixtureFromRun(messages, {
    id: options.id, about: options.about, timeZone: options.timeZone, redact: redactor(known),
  }));
  const found = leaks(stringsIn(scenario), known.map(({ value }) => value));
  if (found.length) throw new Error(`Not written: the scenario still holds ${found.join(", ")}.`);
  const failures = score(scenario, await runScenario(scenario, { runMs: 30_000 }));
  if (failures.length) throw new Error(`Not written: the run does not replay (${failures.join("; ")}).`);
  await mkdir(dirname(options.destination), { recursive: true, mode: 0o700 });
  await writeFile(options.destination, `${JSON.stringify(scenario, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return scenario;
}
