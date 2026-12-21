// Terminal companion, next to `pnpm host`. Commands are typed here, so there is no admin endpoint on the network.
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { localConfig, readToken } from "@opendual/host/config";
import { hostClient } from "@opendual/host-client";
import { startCompanion } from "./companion.ts";
import { adminCommand } from "@opendual/host/admin-socket";
import { command, listenAdmin } from "./admin.ts";
import { DEFAULT_COMPANION_PORT } from "./network.ts";

const host = localConfig();
const socketPath = process.env.OPENDUAL_COMPANION_SOCKET;
const bind = process.env.OPENDUAL_COMPANION_BIND;
const [verb, id] = process.argv.slice(2);
const port = Number(process.env.OPENDUAL_COMPANION_PORT ?? DEFAULT_COMPANION_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("OPENDUAL_COMPANION_PORT must be a TCP port.");

if (verb) {
  if (!socketPath || process.argv.length > 4) throw new Error("Use the local companion service for administrative commands.");
  stdout.write(await adminCommand(socketPath, verb, id));
} else {
  await run();
}

async function run(): Promise<void> {
  const companion = await startCompanion({
    ...(bind && { bind, urls: (port: number) => [`http://${bind}:${port}`] }),
    dataDir: resolve(process.env.OPENDUAL_COMPANION_DIR ?? ".opendual-companion"),
    port,
    host: async () => hostClient(host.port, readToken(host.dataDir), "Could not reach the local host. Start it with pnpm host."),
  });
  console.log(`OpenDual companion is listening on port ${companion.port}.`);
  console.log(companion.urls.length ? `Phones can reach it at ${companion.urls.join(", ")}` : "No local network or tailnet address found.");
  if (socketPath) {
    try {
      const closeAdmin = await listenAdmin(socketPath, companion);
      const shutdown = () => { void closeAdmin().finally(() => companion.close()).catch(() => { process.exitCode = 1; }); };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    } catch (error) {
      await companion.close();
      throw error;
    }
    return;
  }

  console.log("Commands: pair, devices, revoke <id>, quit\n");
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    for await (const line of rl) {
      const [verb, id] = line.trim().split(/\s+/);
      if (verb === "quit") break;
      if (!verb) continue;
      try { stdout.write(command(companion, verb, id)); }
      catch (error) { console.error(error instanceof Error ? error.message : "Command failed."); }
    }
  } finally {
    rl.close();
    await companion.close();
  }
}
