import { renameSync, writeFileSync, realpathSync, statSync } from "node:fs";
import { text } from "node:stream/consumers";
import { providerFor } from "./host.ts";
import { serverSettings, testServerModel } from "./server-config.ts";

try {
  const [name, timeZone, provider, model, folder, key] = (await text(process.stdin)).split("\n").map((line) => line.trim());
  if (!name || !timeZone || !provider || !model || !folder || !key) throw new Error();
  const workspace = realpathSync(folder);
  if (!statSync(workspace).isDirectory()) throw new Error();
  const settings = serverSettings(name, timeZone, provider, model);
  if (provider === "anthropic") process.env.ANTHROPIC_API_KEY = key;
  await testServerModel(providerFor(settings, { OPENAI_API_KEY: key }));
  const staged = "/etc/opendual/server.json.new";
  writeFileSync(staged, JSON.stringify({ name, timeZone, provider, model, workspace, key }), { mode: 0o600, flag: "wx" });
  renameSync(staged, "/etc/opendual/server.json");
  console.log("Model connection verified. Setup saved.");
} catch {
  console.error("Setup was not saved. Check the owner name, time zone, project folder, provider, model and key.");
  process.exitCode = 1;
}
