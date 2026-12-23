// What a Dual knows about its own setup: live facts for its prompt, and the status and help tools. Everything here may
// reach the model, so it holds names and states only: never a key, a token, a server address or a full path.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { decide } from "@opendual/core/policy";
import { defineTool, type Tool } from "@opendual/core/tools";
import { computerOf, DEFAULT_COUNTERPART_ID, presetOf, type CounterpartProfile, type Settings } from "@opendual/protocol";
import { accountNames, type AppConnection } from "@opendual/tools/apps";
import { z } from "zod";
import { nativeSettings, type Grantable } from "./counterpart-run.ts";
import { guide, topicIds } from "./guide.ts";
import type { SqliteStore } from "./sqlite-store.ts";

/** Phone access, as the process that runs it reports it. */
export interface PhoneFacts { enabled: boolean; running: boolean; paired: number }

/** What was last learned from outside the host. Missing means not known yet. */
interface Outside { connections?: readonly AppConnection[]; phone?: PhoneFacts }

export interface SelfOptions {
  store: SqliteStore;
  settings: () => Settings;
  grantable?: Grantable;
  /** OpenDual's own folder, used until the owner chooses one. */
  ownFolder: string;
  version?: string;
  phone?: () => Promise<PhoneFacts>;
  now: () => number;
  redact: (message: string) => string;
}

/** How long a preview waits for outside facts before showing what is known. */
const PREVIEW_MS = 3_000;

/** One line of a name that came from outside, so it cannot add lines of its own to the prompt. */
const plain = (text: string) => text.replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, 80);
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function modelLine(settings: Settings): string {
  const { id, name } = presetOf(settings);
  const through = id === "codex" ? "the owner's ChatGPT subscription" : id === "custom" ? "a custom server" : name;
  const model = id === "codex" && settings.model === "default" ? "the model ChatGPT picks automatically" : plain(settings.model);
  const fast = settings.fastModel && settings.fastModel !== settings.model ? ` Quick live replies use ${plain(settings.fastModel)}.` : "";
  return `Model: ${model}, through ${through}.${fast}`;
}

/** An account without a name shows its id when the app has another one, so the Dual can still say which it means. */
const accountName = ({ id, app, alias }: AppConnection, all: readonly AppConnection[]) =>
  alias ? `${app} (${plain(alias)})` : all.some((other) => other.id !== id && other.app === app) ? `${app} [${id}]` : app;

export function selfKnowledge(options: SelfOptions) {
  const { store, grantable } = options;
  const outside: Outside = {};

  /** Asks again, keeping the last answer when one cannot be had. The catalog trusts its own answer for a minute. */
  async function refresh(): Promise<void> {
    await Promise.all([
      grantable?.apps?.connections().then((connections) => { outside.connections = connections; }, () => {}),
      options.phone?.().then((phone) => { outside.phone = phone; }, () => {}),
    ]);
  }

  function appsLine(profile: CounterpartProfile, connections: readonly AppConnection[] | undefined): string {
    if (!grantable?.apps) return "Apps: none connected. The owner connects them in Settings → Apps.";
    const broken = "needs reconnecting in Settings → Status";
    if (profile.id !== DEFAULT_COUNTERPART_ID) {
      const granted = [...accountNames(profile.apps ?? [])].map(([name, { app, account, access }]) => { // named as in its tools
        const live = connections?.find((item) => item.id === account && item.app === app)?.status === "ACTIVE";
        return `${plain(name)}, ${access === "write" ? "read and act" : "read only"}${connections && !live ? `, ${broken}` : ""}`;
      });
      return granted.length ? `Apps you may use: ${granted.join("; ")}.` : "Apps: you were not given any. The owner can allow one in your Abilities tab.";
    }
    if (!connections) return "Apps: set up, not checked yet. Use opendual_status to see them.";
    if (!connections.length) return "Apps: none connected. The owner connects them in Settings → Apps.";
    return `Connected apps: ${connections.map((item) => `${accountName(item, connections)}${item.status === "ACTIVE" ? "" : `, ${broken}`}`).join("; ")}.`;
  }

  function folderLine(profile: CounterpartProfile, settings: Settings): string {
    const root = grantable?.workspace?.root;
    if (!root) return "Project folder: not available.";
    const main = profile.id === DEFAULT_COUNTERPART_ID;
    if (!main && profile.workspace?.root !== root) return "Project folder: you have no file access. The owner can allow it in your Abilities tab.";
    const writes = (main || profile.workspace?.access === "write") && decide(settings.policy, "write_file", "write") !== "deny";
    const name = root === options.ownFolder ? "none chosen, so files go in OpenDual's own folder" : `"${plain(basename(root) || "a whole drive")}"`;
    const lost = grantable.unavailable ? " The folder the owner chose cannot be opened right now." : "";
    return `Project folder: ${name}, ${writes ? "read and write" : "read only"}.${lost}`;
  }

  function browserLine(profile: CounterpartProfile): string {
    if (!grantable?.browser) return "Browser: this computer has none you can use. The owner can install Brave, Google Chrome or Microsoft Edge.";
    const mode = computerOf(profile);
    if (mode === "off") return "Browser: off. The owner can turn it on in your Computer tab.";
    return `Browser: you have a private one, which the owner can watch and take over in your Computer tab. ${mode === "browser"
      ? "The owner wants you to use it for any website, even when a connected app could do the job."
      : "Use a connected app, web search or web_fetch when one of them can do the job, and the browser for sites that need clicking, forms or a sign-in."}`;
  }

  function automationsLine(profile: CounterpartProfile, settings: Settings): string {
    const mine = (conversation: { counterpartId?: string } | undefined) => (conversation?.counterpartId ?? DEFAULT_COUNTERPART_ID) === profile.id;
    const routines = store.schedule.overview(options.now()).filter(({ conversation }) => mine(conversation)).map(({ routine }) => routine);
    const automations = routines.filter(({ kind }) => kind === "cron");
    const on = automations.filter((routine) => routine.kind !== "cron" || routine.enabled !== false);
    const reminders = routines.filter(({ kind }) => kind === "reminder").length;
    const events = store.watches.drafts.list().filter(({ enabled, conversationId }) => enabled && mine(store.getConversation(conversationId))).length;
    const parts = [
      automations.length ? `${plural(automations.length, "automation")}${on.length < automations.length ? ` (${automations.length - on.length} paused)` : ""}` : "no automations",
      ...(events ? [`${events} started by new mail or meetings`] : []),
      ...(reminders ? [plural(reminders, "reminder")] : []),
    ];
    let next = "";
    if (on.length) {
      const timeZone = settings.owner?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      const at = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone }).format(Math.min(...on.map(({ dueAt }) => dueAt)));
      next = ` The next automation runs ${at} (${timeZone}).`;
    }
    return `Scheduled with you: ${parts.join(", ")}.${next}`;
  }

  function phoneLine(phone: PhoneFacts | undefined): string | undefined {
    if (!phone) return undefined;
    if (!phone.enabled) return "Phone: access is off. The owner turns it on in Settings → Phone.";
    return `Phone: access is on${phone.running ? "" : " but not running"}, ${phone.paired ? `${plural(phone.paired, "phone")} paired` : "no phone paired"}.`;
  }

  const versionLine = `OpenDual version: ${options.version ?? "unknown, running from source"}.`;

  /** One line per fact, for the prompt: what this Dual itself may use, from what the host already knows. */
  function facts(profile: CounterpartProfile, settings: Settings): string[] {
    // For the next prompt; this one cannot wait on the network.
    void refresh();
    const main = profile.id === DEFAULT_COUNTERPART_ID;
    return [
      versionLine, modelLine(settings), appsLine(profile, outside.connections), folderLine(profile, settings), browserLine(profile),
      automationsLine(profile, settings), main ? phoneLine(outside.phone) : undefined,
    ].filter((line) => line !== undefined);
  }

  /** The Dual a tool call belongs to, and the settings its model runs with. */
  function caller(runId: string | undefined) {
    const run = runId && store.getRun(runId);
    const chat = run && store.getConversation(run.conversationId);
    const profile = chat && store.getCounterpart(chat.counterpartId ?? DEFAULT_COUNTERPART_ID);
    if (!profile) throw new Error("Only a host conversation can check OpenDual.");
    const settings = options.settings();
    return { profile, settings: profile.id === DEFAULT_COUNTERPART_ID && !chat.model ? settings : nativeSettings(profile, settings, chat) };
  }

  async function status(runId: string | undefined): Promise<string> {
    const { profile, settings } = caller(runId);
    const main = profile.id === DEFAULT_COUNTERPART_ID;
    const lines = [versionLine, "Host: running.", `${modelLine(settings)} It is working: it is answering now.`];

    // A counterpart with no apps learns nothing about the owner's accounts, not even that a check failed.
    if (grantable?.apps && (main || profile.apps?.length)) {
      try {
        outside.connections = await grantable.apps.connections(true);
        lines.push(`${appsLine(profile, outside.connections)} Checked just now. To test one further, read something small from it with your app tools.`);
      } catch (error) {
        lines.push(`Apps: could not be checked: ${plain(options.redact(error instanceof Error ? error.message : String(error)))}`);
      }
    } else {
      lines.push(appsLine(profile, undefined));
    }

    const root = grantable?.workspace?.root;
    const folder = folderLine(profile, settings);
    const opens = !root || (!main && profile.workspace?.root !== root) || existsSync(root);
    lines.push(opens ? folder : `${folder} It cannot be opened now: it may have been moved or deleted.`);

    const given = ({ name, id }: { name: string; id: string }) => main || profile.servers?.some((grant) => grant.name === name && grant.id === id);
    for (const { name, tools } of (grantable?.servers ?? []).filter(given)) lines.push(`MCP server ${name}: loaded, ${plural(tools.length, "tool")}.`);
    for (const { name, id } of (grantable?.missing ?? []).filter(given)) {
      // The one without an id is OpenDual's own way to the default Dual's apps.
      lines.push(`${id ? `MCP server ${name}` : "App tools"}: did not load when OpenDual started. A server at a web address is tried again every half minute; for anything else, restart the host in Settings → Status.`);
    }
    lines.push(browserLine(profile), automationsLine(profile, settings));

    if (main && options.phone) {
      try {
        outside.phone = await options.phone();
        lines.push(phoneLine(outside.phone)!);
      } catch {
        lines.push("Phone: could not be checked. See Settings → Phone.");
      }
    }
    return lines.join("\n");
  }

  const tools: Tool[] = [
    defineTool({
      name: "opendual_status", actionClass: "read",
      description: "Check OpenDual itself right now: version, model, whether each connected app account you may use is still connected, the project folder, "
        + "tool servers, schedules and phone access. Use it when the owner asks whether something is connected or working. It only looks; it changes nothing.",
      input: z.strictObject({}),
      run: (_input, { signal, runId }) => {
        signal.throwIfAborted();
        return status(runId);
      },
    }),
    defineTool({
      name: "opendual_help", actionClass: "read",
      description: "OpenDual's own guide: how to use a feature and where it is in the app. Read it before answering how to do something in OpenDual. "
        + `Topics: ${guide.map(({ id, title }) => `${id} (${title})`).join(", ")}.`,
      input: z.strictObject({ topic: z.enum(topicIds).describe("The topic closest to the question") }),
      run: ({ topic }) => {
        const { title, text } = guide.find(({ id }) => id === topic)!;
        return `# ${title}\n${text}`;
      },
    }),
  ];

  return {
    facts, tools, refresh,
    /** Refreshes the facts for a preview, without holding it up for a slow service. */
    settle: () => Promise.race([refresh(), new Promise<void>((resolve) => { setTimeout(resolve, PREVIEW_MS).unref(); })]),
  };
}

/** The tools every Dual has in a chat, whatever else it was given. */
export const SELF_TOOLS: readonly string[] = ["opendual_status", "opendual_help"];
