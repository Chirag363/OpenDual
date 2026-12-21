import { localConfig, secretRedactor } from "./config.ts";
import { startHost, type OpenDualHost } from "./host.ts";
import { KeyFile } from "./key-file.ts";
import { prepareDataDirectory } from "./private-data.ts";
import { workerEnvironment } from "./saved-keys.ts";
import { keyEnvironment, readServerConfig } from "./server-config.ts";
import { headerSecrets } from "./tools-config.ts";

/** Where `opendual setup` keeps project folders: besides its own data, the only place the service may write (deploy/vps). */
const SERVER_PROJECTS = "/srv/opendual";

/** What the process was started with, before any saved key. */
const environment = { ...process.env };
let host: OpenDualHost | undefined;
let stopping = false;
let restarting = Promise.resolve();

async function start(): Promise<OpenDualHost> {
  const config = localConfig();
  const vps = environment.OPENDUAL_VPS === "1";
  prepareDataDirectory(config.dataDir);
  const keys = new KeyFile(config.dataDir);
  const setup = vps ? readServerConfig(environment.CREDENTIALS_DIRECTORY ?? "/etc/opendual") : undefined;
  // A key saved in the desktop app stands before the one from setup.
  const next = workerEnvironment({ ...environment, ...(setup && keyEnvironment(setup.settings, setup.key)) }, keys.saved());
  for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
  Object.assign(process.env, next);
  const started = await startHost({
    ...config,
    redactProviderError: secretRedactor(process.env, await headerSecrets(config.dataDir)),
    ...(setup && { serverWorkspace: setup.workspace, initialSettings: setup.settings }),
    manage: { vault: keys, ...(vps && { serverRoot: SERVER_PROJECTS }), restart },
  });
  console.log(`OpenDual host is listening at ${started.url}`);
  return started;
}

/** Starts again in this process, so systemd sees no crash. */
function restart(): void {
  if (stopping) return;
  // After any restart already under way, which may have read the files before this change.
  restarting = restarting.then(async () => {
    if (stopping) return;
    await host?.close();
    if (!stopping) host = await start();
  }).catch(fail);
}

function fail(error: unknown): void {
  console.error(error instanceof Error ? error.message : "Could not start the OpenDual host.");
  process.exit(1);
}

function shutdown(): void {
  stopping = true;
  void (async () => {
    await restarting;
    await host?.close();
  })().catch(() => { process.exitCode = 1; });
}

try {
  host = await start();
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (error) {
  fail(error);
}
