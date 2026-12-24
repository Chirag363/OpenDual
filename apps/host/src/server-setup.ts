import { renameSync, writeFileSync, realpathSync, statSync } from "node:fs";
import { text } from "node:stream/consumers";
import { providerFor } from "./host.ts";
import { keyEnvironment, serverSettings, testServerModel } from "./server-config.ts";

class SetupError extends Error {}

try {
  const [name, timeZone, provider, model, folder, key] = (await text(process.stdin)).split("\n").map((line) => line.trim());
  const empty = Object.entries({ "owner name": name, "time zone": timeZone, provider, "model ID": model, "project folder": folder, "API key": key })
    .filter(([label, value]) => !value && !(provider === "codex" && label === "API key")).map(([label]) => label); // Codex signs in with ChatGPT, not a key
  if (empty.length || !name || !timeZone || !provider || !model || !folder || (!key && provider !== "codex")) throw new SetupError(`Missing: ${empty.join(", ")}.`);
  const workspace = realpathSync(folder);
  if (!statSync(workspace).isDirectory()) throw new SetupError("The project folder is not a directory.");
  let settings;
  try {
    settings = serverSettings(name, timeZone, provider, model);
  } catch {
    throw new SetupError(`Unknown provider or time zone. Provider must be anthropic, openai, opencode, opencode-go or codex; the time zone looks like Europe/London.`);
  }
  const environment = keyEnvironment(settings, key ?? "");
  Object.assign(process.env, environment);
  // Codex was checked already, as the opendual user who will run it (server-codex.ts).
  if (provider !== "codex") {
    try {
      await testServerModel(providerFor(settings, environment));
    } catch {
      throw new SetupError("The model did not answer. Check that the model ID exists for this provider and the key is valid.");
    }
  }
  const staged = "/etc/opendual/server.json.new";
  writeFileSync(staged, JSON.stringify({ name, timeZone, provider, model, workspace, key }), { mode: 0o600, flag: "wx" });
  renameSync(staged, "/etc/opendual/server.json");
  console.log("Model connection verified. Setup saved.");
} catch (error) {
  // Only messages written here or in testServerModel and serverSettings are shown: none can hold the key.
  console.error(`Setup was not saved. ${error instanceof SetupError ? error.message : "Check the owner name, time zone, project folder, provider, model and key."}`);
  process.exitCode = 1;
}
