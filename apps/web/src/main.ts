// OpenDual in a browser, next to `pnpm host`. Codes are made here or over a private socket, never over the network.
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { adminCommand, listenAdmin } from "@opendual/host/admin-socket";
import { localConfig, readToken } from "@opendual/host/config";
import { hostClient } from "@opendual/host-client";
import { command } from "./command.ts";
import { DEFAULT_WEB_PORT, startWeb } from "./server.ts";

const socket = process.env.OPENDUAL_WEB_SOCKET;
const [verb, id] = process.argv.slice(2);

if (verb) {
  if (!socket || process.argv.length > 4) throw new Error("Type commands where pnpm web is running.");
  stdout.write(await adminCommand(socket, verb, id));
} else {
  await run();
}

async function run(): Promise<void> {
  const port = Number(process.env.OPENDUAL_WEB_PORT ?? DEFAULT_WEB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("OPENDUAL_WEB_PORT must be a TCP port.");
  const host = localConfig();
  const web = await startWeb({
    dataDir: resolve(process.env.OPENDUAL_WEB_DIR ?? ".opendual-web"),
    pageDir: fileURLToPath(new URL("../../desktop/dist/web", import.meta.url)),
    port,
    ...(process.env.OPENDUAL_WEB_URL && { url: process.env.OPENDUAL_WEB_URL }),
    log: console.log,
    host: async () => {
      let token: string;
      try {
        token = readToken(host.dataDir);
      } catch (cause) {
        throw new Error("OpenDual has not been started on this server yet.", { cause });
      }
      return hostClient(host.port, token, "OpenDual is not running on this server. Start it there, then try again.");
    },
  });
  console.log(`OpenDual for browsers is listening on this computer only, at http://opendual.localhost:${web.port}.`);
  const stop = [() => web.close()];
  const shutdown = () => { void Promise.all(stop.map((step) => step())).catch(() => { process.exitCode = 1; }); };
  if (socket) {
    stop.push(await listenAdmin(socket, (verb, id) => command(web, verb, id)));
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return;
  }
  stdout.write(`\n${command(web, "link")}\nCommands: link, browsers, sign-out <id or all>, quit\n\n`);
  const lines = createInterface({ input: stdin, output: stdout });
  try {
    for await (const line of lines) {
      const [verb, id] = line.trim().split(/\s+/);
      if (verb === "quit") break;
      if (!verb) continue;
      try { stdout.write(command(web, verb, id)); }
      catch (error) { console.error(error instanceof Error ? error.message : "Command failed."); }
    }
  } finally {
    lines.close();
    await web.close();
  }
}
