// Every run's system prompt, as named sections in one fixed order: what changes least comes first, so provider prompt
// caching keeps working, and the owner can see exactly what the model was told (the prompt preview).
import type { Settings } from "@opendual/protocol";

export type SectionId = "identity" | "about" | "owner" | "profile" | "run";

export interface PromptSection {
  id: SectionId;
  label: string;
  text: string;
}

/** The most one section may hold. A longer one is cut with a marker, never silently. */
export const SECTION_CHARS = 40_000;

const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

/**
 * What the Dual knows about OpenDual itself, so a question about where or how its work runs gets OpenDual's answer.
 * The live facts come last: they change most.
 */
export function aboutOpenDual(platform: NodeJS.Platform = process.platform, facts: readonly string[] = []): string {
  const now = facts.length ? `\n\nYour setup now:\n${facts.map((fact) => `- ${fact}`).join("\n")}` : "";
  return `# About OpenDual
You run inside OpenDual, an open-source personal agent the owner runs on their own computer (${SYSTEMS[platform] ?? platform}). Facts about it:
- Automations, reminders and meeting prep run only while OpenDual is open on this computer; missed times run together when it returns. Use list_routines to see what is scheduled before you say anything about it.
- Gmail, Google Docs, Google Calendar and other apps connect in Settings → Apps, and you use them through your app tools. Files in the project folder are documents, not the live setup.
- OpenDual has no supported way to run on a server or VPS yet. If asked, say so and offer what works now, such as keeping this computer on.
- Before suggesting outside scripts, servers, cron jobs or API credentials, check whether your own tools or automations already do the job, and prefer them.
- For how to do something in OpenDual, read opendual_help before answering, when you have it. To check whether something is connected or working, use opendual_status, when you have it. Never guess which model you run on: it is below.${now}`;
}

function capped(text: string): string {
  return text.length > SECTION_CHARS ? `${text.slice(0, SECTION_CHARS)}\n[${text.length - SECTION_CHARS} more characters cut]` : text;
}

export interface PromptInput {
  /** Who the Dual is: the default instructions, or a counterpart's role. */
  identity: string;
  owner?: Settings["owner"];
  /** The owner's profile (owner.md), when this Dual may read it. */
  profile?: string;
  /** What kind of run this is, when it is not an ordinary chat turn. */
  run?: string;
  platform?: NodeJS.Platform;
  /** Live facts about this Dual's setup, a line each. */
  facts?: readonly string[];
}

/** The sections of one run's prompt, empty ones left out. */
export function promptSections({ identity, owner, profile, run, platform, facts }: PromptInput): PromptSection[] {
  const sections: PromptSection[] = [
    { id: "identity", label: "Who it is", text: identity },
    { id: "about", label: "About OpenDual", text: aboutOpenDual(platform, facts) },
    { id: "owner", label: "The owner", text: owner ? `The owner is ${owner.name}. Their time zone is ${owner.timeZone}.` : "" },
    { id: "profile", label: "Owner profile", text: profile ? `# Owner profile\n${profile}` : "" },
    { id: "run", label: "This run", text: run ?? "" },
  ];
  return sections.filter(({ text }) => text.trim()).map((section) => ({ ...section, text: capped(section.text) }));
}

/** The exact text the model receives. The preview is built from the same sections, so the two cannot differ. */
export function promptText(sections: readonly PromptSection[]): string {
  return sections.map(({ text }) => text).join("\n\n");
}

/** Adds the note for a kind of run, replacing any earlier one. */
export function withRun(sections: readonly PromptSection[], text: string): PromptSection[] {
  return [...sections.filter(({ id }) => id !== "run"), { id: "run", label: "This run", text }];
}
