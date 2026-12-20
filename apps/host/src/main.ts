import { localConfig } from "./config.ts";
import { readServerConfig } from "./server-config.ts";
import { startHost } from "./host.ts";

try {
  const directory = process.env.CREDENTIALS_DIRECTORY;
  const server = process.env.OPENDUAL_VPS === "1" ? readServerConfig(directory ?? "/etc/opendual") : undefined;
  if (server) {
    if (server.settings.provider === "anthropic") process.env.ANTHROPIC_API_KEY = server.key;
    else process.env.OPENAI_API_KEY = server.key;
  }
  const host = await startHost({
    ...localConfig(), ...(server && { initialSettings: server.settings, serverWorkspace: server.workspace }),
  });
  console.log(`OpenDual host is listening at ${host.url}`);
  const shutdown = () => { void host.close().catch(() => { process.exitCode = 1; }); };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not start the OpenDual host.");
  process.exitCode = 1;
}
