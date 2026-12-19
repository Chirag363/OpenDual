// What a Dual knows about its own setup: live facts for its prompt. Everything here may
// reach the model, so it holds names and states only: never a key, a token, a server address or a full path.
import { basename } from "node:path";
import { decide } from "@opendual/core/policy";
import { DEFAULT_COUNTERPART_ID, presetOf, type CounterpartProfile, type Settings } from "@opendual/protocol";
import type { AppConnection } from "@opendual/tools/apps";
import type { Grantable } from "./counterpart-run.ts";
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

const accountName = ({ app, alias }: Pick<AppConnection, "app" | "alias">) => alias ? `${app} (${plain(alias)})` : app;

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
    const broken = "needs reconnecting in Settings → Apps";
    if (profile.id !== DEFAULT_COUNTERPART_ID) {
      const granted = (profile.apps ?? []).map(({ app, account, label, access }) => {
        const live = connections?.find((item) => item.id === account && item.app === app)?.status === "ACTIVE";
        return `${accountName({ app, alias: label ?? null })}, ${access === "write" ? "read and act" : "read only"}${connections && !live ? `, ${broken}` : ""}`;
      });
      return granted.length ? `Apps you may use: ${granted.join("; ")}.` : "Apps: you were not given any. The owner can allow one in your Abilities tab.";
    }
    if (!connections) return "Apps: set up, not checked yet.";
    if (!connections.length) return "Apps: none connected. The owner connects them in Settings → Apps.";
    return `Connected apps: ${connections.map((item) => `${accountName(item)}${item.status === "ACTIVE" ? "" : `, ${broken}`}`).join("; ")}.`;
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
      versionLine, modelLine(settings), appsLine(profile, outside.connections), folderLine(profile, settings),
      automationsLine(profile, settings), main ? phoneLine(outside.phone) : undefined,
    ].filter((line) => line !== undefined);
  }

  return {
    facts, refresh,
    /** Refreshes the facts for a preview, without holding it up for a slow service. */
    settle: () => Promise.race([refresh(), new Promise<void>((resolve) => { setTimeout(resolve, PREVIEW_MS).unref(); })]),
  };
}
