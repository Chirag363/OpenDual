// `opendual setup` on a server: one question, what OpenDual should think with. Another program can give the answers instead.
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { modelsFor, providerFor } from "@opendual/host";
import { secretRedactor } from "@opendual/host/config";
import { keyOrigin } from "@opendual/host/owner-controls";
import { workerEnvironment } from "@opendual/host/saved-keys";
import { testServerModel } from "@opendual/host/server-config";
import type { HostClient } from "@opendual/host-client";
import { codexSignInSchema, codexStatusSchema, isLocal, modelsSchema, presets, settingsSchema, type Preset } from "@opendual/protocol";
import { controlResponseSchema, startedSchema } from "@opendual/protocol/controls";
import { connect } from "./host-chat.ts";
import { terminalText } from "./terminal.ts";

/** Services a key can be typed for here. A custom address is set in the desktop app. */
const services = presets.filter(({ id }) => id !== "custom");
const keyed = services.filter(({ provider, baseUrl }) => provider !== "codex" && !isLocal(baseUrl));

export const SETUP_USAGE = `Usage: opendual setup [options]

Without options it asks what OpenDual should think with. To answer without questions:

  --service <id>       ${services.map(({ id }) => id).join(", ").replace(/(.{1,52})(?:, |$)/g, (_, line: string) => `${line}\n                       `).trimEnd()}
                       (codex is a ChatGPT plan: it prints a page and a code to enter there)
  --model <id>         The model. With a key, leave it out to see the ones on offer.
                       A ChatGPT plan has a model of its own.
  --name <name>        Your name, with --time-zone. The desktop app asks if you leave them out.
  --time-zone <zone>   Such as Europe/London

The API key is read from standard input, so it is never part of a command:

  opendual setup --service anthropic --model MODEL < key.txt
`;

/** How setup talks to whoever runs it. */
export interface Prompts {
  /** Somebody is there to answer. */
  interactive: boolean;
  say(text: string): void;
  ask(question: string): Promise<string>;
  /** Like `ask`, without showing what is typed. */
  secret(question: string): Promise<string>;
  /** All of standard input. */
  piped(): Promise<string>;
}

function question(prompt: string, output: Writable): Promise<string> {
  const lines = createInterface({ input: stdin, output, terminal: true });
  return new Promise((resolve, reject) => {
    // Ctrl+C and Ctrl+D close it without an answer. Every question comes before the first change.
    lines.once("close", () => reject(new Error("Setup stopped. Nothing was changed.")));
    lines.question(prompt).then((answer) => { resolve(answer.trim()); lines.close(); }, reject);
  });
}

const terminal: Prompts = {
  interactive: Boolean(stdin.isTTY && stdout.isTTY),
  say: (line) => console.log(terminalText(line)),
  ask: (prompt) => question(prompt, stdout),
  async secret(prompt) {
    stdout.write(prompt);
    try {
      return await question("", new Writable({ write: (_chunk, _encoding, done) => done() }));
    } finally {
      stdout.write("\n");
    }
  },
  piped: () => text(stdin),
};

async function choose(prompts: Prompts, title: string, options: string[]): Promise<number> {
  prompts.say(`${title}\n\n${options.map((option, index) => `  ${index + 1}. ${option}`).join("\n")}\n`);
  for (;;) {
    const picked = Number(await prompts.ask(`Choose 1 to ${options.length}: `));
    if (Number.isInteger(picked) && picked >= 1 && picked <= options.length) return picked - 1;
  }
}

/** Some services offer hundreds of models, so typing part of a name narrows the list. */
async function pickModel(prompts: Prompts, models: string[]): Promise<string> {
  let shown = models;
  for (;;) {
    const short = shown.length <= 30;
    prompts.say(short ? `\n${shown.map((id, index) => `  ${index + 1}. ${id}`).join("\n")}\n` : `\n${shown.length} models. Type part of a name to see fewer.\n`);
    const answer = await prompts.ask(short ? "Choose a model, by number or name: " : "Model: ");
    const picked = models.find((id) => id === answer) ?? (short && /^\d+$/.test(answer) ? shown[Number(answer) - 1] : undefined);
    if (picked) return picked;
    const found = models.filter((id) => id.toLowerCase().includes(answer.toLowerCase()));
    if (!found.length) prompts.say("No model has that in its name.");
    shown = found.length ? found : models;
  }
}

/** Longer than the host waits for Codex. */
const CODEX_MS = 30_000;

async function connectChatGpt(client: HostClient, { say }: Prompts): Promise<void> {
  const status = () => client.request("/v1/engines/codex", codexStatusSchema, undefined, "GET", CODEX_MS);
  let now = await status();
  if (!now.found) throw new Error("A ChatGPT plan needs Codex, which is missing on this server.");
  if (!now.signedIn) {
    const { url } = await client.request("/v1/engines/codex/sign-in", codexSignInSchema, {}, "POST", CODEX_MS);
    now = await status();
    say(`\nOpen this page on any device and sign in to ChatGPT:\n\n  ${url}\n${now.code ? `\nEnter this code there:\n\n  ${now.code}\n` : ""}\nWaiting for you to finish there. This takes up to 10 minutes.`);
    while (now.signingIn) {
      await delay(1_000);
      now = await status();
    }
    if (!now.signedIn) throw new Error(now.problem ?? "ChatGPT was not connected. Run setup again.");
  }
  say("ChatGPT is connected.");
}

/** Waits until the host that answers is no longer the one that was asked to restart. */
async function restarted(client: HostClient, before: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const now = await client.request("/v1/restart", startedSchema).catch(() => undefined);
    if (now && now.started !== before) return;
    if (Date.now() > deadline) throw new Error("The key is saved, but OpenDual did not start again. Look at its log, then run setup again.");
    await delay(250);
  }
}

function options(args: string[]) {
  try {
    return parseArgs({ args, options: {
      service: { type: "string" }, model: { type: "string" }, name: { type: "string" }, "time-zone": { type: "string" }, help: { type: "boolean" },
    } }).values;
  } catch {
    // Node's own message repeats what was typed, which may be a key given in the wrong place.
    throw new Error(`Check the options.\n\n${SETUP_USAGE}`);
  }
}

export async function setup(args: string[], prompts: Prompts = terminal): Promise<void> {
  const values = options(args);
  if (values.help) return prompts.say(SETUP_USAGE);
  if (process.env.OPENDUAL_VPS !== "1") throw new Error("This sets up a server. On your own computer, the desktop app does it.");
  if ((values.name === undefined) !== (values["time-zone"] === undefined)) throw new Error("Give --name and --time-zone together.");
  const named = settingsSchema.shape.owner.safeParse(values.name === undefined ? undefined : { name: values.name, timeZone: values["time-zone"] });
  if (!named.success) throw new Error("Check --name and --time-zone. A time zone looks like Europe/London.");
  if (values.service === undefined && !prompts.interactive) throw new Error(`Nobody is here to answer, so give --service.\n\n${SETUP_USAGE}`);

  const client = connect();
  let service: Preset | undefined;
  if (values.service === undefined) {
    const kind = await choose(prompts, "What should OpenDual think with?", [
      "Your ChatGPT plan. No key needed.", "An API key, from Anthropic, OpenAI, OpenCode Go and others.", "Decide later, in the desktop app.",
    ]);
    if (kind === 2) return prompts.say("\nNothing was changed. In the desktop app, open Settings, then Server, and connect. It asks there.");
    service = kind === 0 ? services.find(({ id }) => id === "codex") : keyed[await choose(prompts, "\nWhose key is it?", keyed.map(({ name }) => name))];
  } else {
    service = services.find(({ id }) => id === values.service);
  }
  if (!service) throw new Error(`There is no service called ${values.service}. Use one of: ${services.map(({ id }) => id).join(", ")}.`);

  const { provider, baseUrl } = service;
  let model = values.model;
  if (provider === "codex") {
    await connectChatGpt(client, prompts);
    if (model !== undefined) {
      const { models } = await client.request("/v1/models", modelsSchema, { provider }, "POST", CODEX_MS);
      if (!models.some(({ id }) => id === model)) throw new Error(`Your ChatGPT plan does not offer ${model}. It offers: ${models.map(({ id }) => id).join(", ")}.`);
    }
    model ??= "default";
  } else {
    let key = "";
    if (!isLocal(baseUrl)) {
      if (prompts.interactive && service.keys) prompts.say(`\nCreate a key at ${service.keys}`);
      key = (prompts.interactive ? await prompts.secret(`${service.name} API key (it stays hidden): `) : await prompts.piped()).trim();
      if (!/^\S{1,4096}$/.test(key)) throw new Error(key ? "An API key has no spaces. Nothing was changed." : "No API key was given. Nothing was changed.");
    }
    const current = await client.request("/v1/settings", settingsSchema);
    // Only this process has the key until it has worked, in the environment the host will have with it.
    const environment = workerEnvironment(process.env, !key ? {} : provider === "anthropic" ? { anthropic: key } : { [provider]: { [keyOrigin(baseUrl)]: key } });
    for (const name of Object.keys(process.env)) if (!(name in environment)) delete process.env[name];
    Object.assign(process.env, environment);
    const safe = secretRedactor(process.env);
    let models: string[] = [];
    try {
      models = (await modelsFor(provider, baseUrl)).map(({ id }) => id);
    } catch (error) {
      // A service may not list its models. Then the call below decides.
      if (model === undefined) throw new Error(`Could not get the models from ${service.name}. Check the key. Nothing was changed.\n${safe(error instanceof Error ? error.message : "").slice(0, 300)}`);
    }
    if (model === undefined && !prompts.interactive) throw new Error(`Add --model with one of these. Nothing was changed.\n${models.join("\n")}`);
    if (model === undefined && !models.length) throw new Error(`${service.name} lists no models for this key. Nothing was changed.`);
    model ??= await pickModel(prompts, models);
    if (!settingsSchema.shape.model.safeParse(model).success) throw new Error("That model name cannot be used. Nothing was changed.");
    prompts.say(`Checking ${model}...`);
    try {
      await testServerModel(providerFor({ ...current, provider, baseUrl, model }));
    } catch {
      throw new Error(models.length && !models.includes(model)
        ? `${service.name} does not offer ${model}. Nothing was changed. It offers:\n${models.join("\n")}`
        : `${model} from ${service.name} did not answer. Check the key, and that it may use this model. Nothing was changed.`);
    }
    if (key) {
      const saved = await client.request("/v1/control", controlResponseSchema, { method: "saveKey", args: [provider, key, baseUrl] }, "POST", 60_000);
      if (saved.restarting) await restarted(client, saved.started);
    }
  }

  try {
    const settings = await client.request("/v1/settings", settingsSchema);
    const owner = named.data ?? settings.owner;
    // The fast model belongs to its service. Without a name, setup is not over: the desktop app asks for it, with this model already chosen.
    const fastModel = settings.provider === provider && settings.baseUrl === baseUrl ? settings.fastModel : undefined;
    await client.request("/v1/settings", settingsSchema, { ...settings, provider, baseUrl, model, fastModel, owner, setupDone: Boolean(owner) }, "PUT");
  } catch (cause) {
    throw new Error("The model was not changed, but a new key or ChatGPT sign-in was kept. Run setup again.", { cause });
  }
  prompts.say(`\nDone. OpenDual now thinks with ${model === "default" ? "your ChatGPT plan" : `${model}, from ${service.name}`}.

Next, choose your bots: in the desktop app, open Settings, then Server, and connect.
Or chat here: sudo docker compose exec host opendual`);
}
