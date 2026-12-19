// Checks on a reply the model wants to end its turn with, against what the run really did. The prompt asks for honest
// replies; these look. They are plain text rules over English replies, so they will miss some and misread others: the
// note a failed check sends says what to do when the reply was right after all.
// ponytail: English only; add word lists per language, or a small model, if replies in other languages need it.
import type { Tool } from "./tools.ts";

export type ReplyCheck = "claimed" | "promised" | "denied";

/** One tool call of the run, as far as the checks care. */
export interface CallRecord {
  tool: string;
  /** It ran without an error. */
  ok: boolean;
  /** It is the kind of call that changes something. */
  changes: boolean;
}

export interface ReplyEvidence {
  reply: string;
  offered: readonly Tool[];
  calls: readonly CallRecord[];
}

export interface ReplyProblem {
  check: ReplyCheck;
  /** What the model is told, as a host note. */
  note: string;
}

export type ReplyChecker = (evidence: ReplyEvidence) => ReplyProblem | undefined;

/** Something the Dual may wrongly say it has no access to, and how to tell that it has. */
export interface Ability {
  /** The owner's words for it, as a reply would say them. */
  words: RegExp;
  /** Whether a tool gives access to it. */
  covers(tool: Tool): boolean;
  /** Other tools that count as having looked, such as a connection check. */
  looked?: readonly string[];
}

const HOST_NOTE = "[Note from the OpenDual host, not typed by the owner] ";
const AGAIN = " The owner has not kept your last reply and cannot see this note, so write the whole reply again and do not mention either.";

const DONE = "created|saved|scheduled|sent|added|updated|deleted|removed|set up|booked|moved|renamed|cancelled|canceled|posted|replied|fixed|turned (?:on|off)";
const CLAIM = new RegExp(`\\b(?:I(?:['’]ve| have)?(?: just| now| also| successfully)*|(?:has|have) been(?: successfully)?) (?:${DONE})\\b|^\\W{0,10}(?:✅|☑|✔)\\W{0,10}(?:${DONE})\\b|^\\W{0,10}(?:successfully )?(?:${DONE})(?:[.!:]|$)`, "iu");
/** Words that put the action somewhere else: an earlier time, a condition, or a question. */
const NOT_NOW = /\b(?:if|once|after|when|until|unless|earlier|already|yesterday|ago|previously|last (?:week|month|time|night)|before)\b|\?/iu;

const PROMISE = /\b(?:I['’]ll|I will|let me|I['’]m going to|I am going to)(?: just| now| first| quickly| also)* (?:check|look|search|find|fetch|read|review|pull|get|open|verify|see|go through|dig|start|do (?:that|this|it))\b/iu;
/** A promise about another time, or one that waits for the owner, is fine to end on. */
const LATER = /\b(?:if|once|when|whenever|after|every|each|daily|weekly|tomorrow|tonight|later|next|from now on|at \d)\b|\?/iu;

const DENIAL = /\bI(?:['’]m| am)?(?: currently| still)? (?:can(?:no|['’])?t|can not|don['’]?t have|do not have|unable to|not able to)\b[^.!?\n]{0,40}\b(?:access|see|read|check|open|view|search|browse|look)\b|\b(?:no|lack|without) (?:direct )?access\b|\b(?:isn['’]t|aren['’]t|is not|are not|not)(?: currently)? (?:accessible|connected|available)\b/iu;

/** Sentences and list lines. Quoted lines and code are someone else's words. */
const sentences = (reply: string): string[] => reply.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n").filter((line) => !/^\s*>/.test(line))
  .flatMap((line) => line.split(/(?<=[.!?…])\s+/)).map((sentence) => sentence.trim()).filter(Boolean);

/** The reply checks for a host that knows what its tools give access to. */
export function replyChecker(abilities: readonly Ability[]): ReplyChecker {
  return ({ reply, offered, calls }) => {
    const said = sentences(reply);
    for (const sentence of said) {
      if (!DENIAL.test(sentence)) continue;
      const missed = abilities.find(({ words, covers, looked = [] }) => {
        if (!words.test(sentence)) return false;
        const tools = offered.filter(covers);
        return tools.length > 0 && !calls.some(({ tool }) => looked.includes(tool) || tools.some(({ name }) => name === tool));
      });
      if (missed) {
        const names = offered.filter((tool) => missed.covers(tool)).map(({ name }) => name).slice(0, 5).join(", ");
        return { check: "denied", note: `${HOST_NOTE}You said you cannot get at something, but you have not tried, and you have tools for it: ${names}. `
          + `Try them before answering. If they fail, say what did not work and the simplest way to fix it.${AGAIN}` };
      }
    }
    if (!calls.some(({ ok, changes }) => ok && changes) && said.some((sentence) => CLAIM.test(sentence) && !NOT_NOW.test(sentence))) {
      // One that timed out may still have gone through, so it must not simply be done again.
      if (calls.some(({ changes }) => changes)) {
        return { check: "claimed", note: `${HOST_NOTE}Your reply says something was done, but the action did not report success. It may or may not have gone through. `
          + `Look before you try it again, and if you cannot tell, say so plainly.${AGAIN}` };
      }
      return { check: "claimed", note: `${HOST_NOTE}Your reply says something was done, but nothing in this run changed anything. `
        + "If the owner asked for it, do it now with your tools, or say plainly that it is not done. "
        + `If it was done earlier, or you only meant the text of your reply, say that clearly and do not do it again.${AGAIN}` };
    }
    const last = said.at(-1);
    if (last && PROMISE.test(last) && !LATER.test(last)) {
      return { check: "promised", note: `${HOST_NOTE}Your reply ends by saying you will do something, but your turn ends with it and nothing more will happen. `
        + `Do it now with your tools, then answer. If you cannot, say so plainly.${AGAIN}` };
    }
    return undefined;
  };
}
