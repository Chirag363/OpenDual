// What the Dual's tools give access to, in the owner's words, for the check on "I can't access that" replies.
import { replyChecker, type Ability, type ReplyChecker } from "@opendual/core/reply-checks";
import { toolSpec, type Tool } from "@opendual/core/tools";

/** The app tools name the connected accounts in their description or schema; an app's own tools carry its name. */
const app = (slug: RegExp) => (tool: Tool): boolean =>
  slug.test(tool.name) || (["find_app_actions", "read_from_app"].includes(tool.name) && slug.test(JSON.stringify(toolSpec(tool))));
const named = (...names: string[]) => (tool: Tool): boolean => names.includes(tool.name);
const looked = ["opendual_status"];
/** Offering to connect an app is a reason to say it can't be used yet. */
const offered = [...looked, "connect_app"];

const abilities: readonly Ability[] = [
  { words: /\b(?:e-?mails?|mails?|inbox|gmail|outlook)\b/iu, covers: app(/gmail|outlook/i), looked: offered },
  { words: /\b(?:calendars?|meetings|events)\b/iu, covers: app(/calendar|outlook/i), looked: offered },
  { words: /\b(?:google docs?|google drive|drive)\b/iu, covers: app(/googledocs|googledrive|google_docs|google_drive/i), looked: offered },
  { words: /\b(?:files?|folders?)\b/iu, covers: named("read_file", "list_files"), looked },
  { words: /\b(?:web|internet|online|news|websites?)\b/iu, covers: named("web_fetch", "web_search", "research_many", "browser_open") },
  { words: /\b(?:automations?|routines?|cron(?: job)?s?|schedules?)\b/iu, covers: named("list_routines"), looked },
];

const check = replyChecker(abilities);
const WEB = new Set(["web_fetch", "web_search", "research_many", "browser_open", "browser_look", "browser_move"]);

/** Opening a web page or searching is classed as external because it leaves this computer, but it changes nothing. */
export const checkReply: ReplyChecker = (evidence) => check({
  ...evidence, calls: evidence.calls.map((call) => WEB.has(call.tool) ? { ...call, changes: false } : call),
});
