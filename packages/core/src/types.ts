// Core types of the OpenDual harness. The package is portable across runtimes.
import type Anthropic from "@anthropic-ai/sdk";
import type { RunEvent } from "@opendual/protocol";
export type { ActionClass, Decision, Outcome, RunEvent } from "@opendual/protocol";

// The model message shape is the Anthropic beta Messages shape. Other providers translate to and from it.
export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type Message = Anthropic.Beta.Messages.BetaMessage;
export type CompactionBlock = Anthropic.Beta.Messages.BetaCompactionBlockParam;
export type ToolSpec = Anthropic.Beta.Messages.BetaTool;
export type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
export type ToolResultBlock = Anthropic.Beta.Messages.BetaToolResultBlockParam;

export interface TurnRequest {
  system: string;
  messages: readonly MessageParam[];
  tools: readonly ToolSpec[];
  maxTokens: number;
  signal: AbortSignal;
  /** The same for every turn of one conversation, for a service that asks which requests belong together. */
  session?: string;
  /** Text as it streams, for live display. Optional: a provider may only deliver the final message. */
  onText?: (delta: string) => void;
}

/**
 * A provider failure that says whether retrying later can help. Throw it with `transient: false` for errors the
 * request itself causes (a 400, a refused key): the breaker does not count those, since they say nothing about
 * the provider being down. Any other thrown error counts as transient.
 */
export class ProviderError extends Error {
  readonly transient: boolean;
  /** The HTTP status the server answered with, when it answered. */
  readonly status: number | undefined;
  constructor(message: string, transient: boolean, status?: number) {
    super(message);
    this.name = "ProviderError";
    this.transient = transient;
    this.status = status;
  }
}

/** One model call. Throws on failure; the provider breaker counts the transient failures. */
export interface Provider {
  readonly id: string;
  turn(request: TurnRequest): Promise<Message>;
  /** Summarizes completed turns using the provider's native format, when available. */
  compact?(request: Omit<TurnRequest, "maxTokens" | "onText">): Promise<{ block: CompactionBlock; outputTokens: number } | undefined>;
  /**
   * Answers a question with the provider's own web search, in a call of its own. Missing when the provider has none.
   * Throws when nothing was searched, so an answer from the model's memory never passes for a search.
   */
  search?(request: SearchRequest): Promise<SearchResult>;
}

export interface SearchRequest { system: string; query: string; signal: AbortSignal }
export interface SearchResult {
  text: string;
  /** The pages the answer cites, when the provider names them apart from the text. */
  sources: { url: string; title?: string }[];
  inputTokens: number;
  outputTokens: number;
}

/** A search that gave no result, with the tokens it used all the same. */
export class SearchFailed extends Error {
  readonly inputTokens: number;
  readonly outputTokens: number;
  constructor(message: string, used: { inputTokens: number; outputTokens: number }) {
    super(message);
    this.inputTokens = used.inputTokens;
    this.outputTokens = used.outputTokens;
  }
}

export const NOT_SEARCHED = "The model did not search the web, so there is no result.";

export interface Limits {
  /** Model turns. Unlimited unless a run sets it, as live turns do. */
  maxSteps: number;
  /** What the model may read and write in one task before it checks in with the owner. */
  maxInputTokens: number;
  maxOutputTokens: number;
  /** Time for the whole run. Unlimited unless a run sets it. */
  deadlineMs: number;
  /** Time for one model call, so a dead connection cannot hold a run forever. */
  turnTimeoutMs: number;
  /** How often the same call may repeat without progress, and how many such calls are refused before the run ends. */
  maxRepeatCalls: number;
  maxToolErrorStreak: number;
  toolTimeoutMs: number;
  maxToolResultChars: number;
  maxTokensPerTurn: number;
  /** A conversation this long is prepared again before the next model call, so its older steps can be summarized. */
  maxHistoryChars: number;
}

export { DAILY_LIMIT } from "@opendual/protocol";

/** Why a long task stopped to check in. The owner can tell it to go on, which gives it the same room again. */
export const TASK_PAUSED = "This task has used a lot of tokens, so it paused to check with you.";

export const DEFAULT_LIMITS: Limits = {
  maxSteps: Infinity,
  maxInputTokens: 20_000_000,
  maxOutputTokens: 500_000,
  deadlineMs: Infinity,
  turnTimeoutMs: 20 * 60_000,
  maxRepeatCalls: 3,
  maxToolErrorStreak: 10,
  toolTimeoutMs: 120_000,
  maxToolResultChars: 20_000,
  maxTokensPerTurn: 64_000,
  maxHistoryChars: 240_000,
};

export type EventSink = (event: RunEvent) => void;
