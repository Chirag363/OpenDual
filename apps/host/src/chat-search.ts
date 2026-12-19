import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { defineTool } from "@opendual/core/tools";
import { z } from "zod";

const MAX_HITS = 10;
const SNIPPET_WORDS = 24;
const NEIGHBOURS = 3;
const MATCH_CHARS = 6_000;
const NEIGHBOUR_CHARS = 1_500;

type Row = Record<string, SQLOutputValue>;

export interface ChatHit {
  /** Pass this to `open` to read more around the match. */
  match: number;
  chat: string;
  date: string;
  role: "user" | "assistant";
  snippet: string;
}

export interface ChatExcerpt {
  chat: string;
  date: string;
  messages: Array<{ match?: true; role: "user" | "assistant"; date: string; text: string }>;
}

const dayOf = (at: unknown) => new Date(Number(at)).toISOString().slice(0, 10);
const titleOf = (body: unknown) => String((JSON.parse(String(body)) as { title?: unknown }).title ?? "");

/** Finds what the owner and one Dual said in that Dual's own chats. The index it reads is built by the chat search migration. */
export class ChatSearch {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Best matches first. `except` leaves out one run, so the request that started the search does not find itself. */
  search(scope: string, query: string, except?: string, limit = MAX_HITS): ChatHit[] {
    // Each word is quoted, so FTS5 syntax in the query is plain text, and matched as a prefix.
    const words = query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    if (words.length === 0) return [];
    return this.db.prepare(`
      SELECT m.id, m.role, m.created_at, c.body AS chat, snippet(chat_search, 0, '«', '»', '…', ${SNIPPET_WORDS}) AS snippet
      FROM chat_search
        JOIN messages m ON m.id = chat_search.message_id
        JOIN runs r ON r.id = m.run_id
        JOIN conversations c ON c.id = r.conversation_id
      WHERE chat_search MATCH ? AND c.counterpart_id = ? AND m.run_id IS NOT ?
      ORDER BY rank LIMIT ?
    `).all(words.map((word) => `"${word}"*`).join(" "), scope, except ?? null, Math.min(limit, MAX_HITS)).map((row: Row) => ({
      match: Number(row.id), chat: titleOf(row.chat), date: dayOf(row.created_at),
      role: row.role === "assistant" ? "assistant" : "user", snippet: String(row.snippet),
    }));
  }

  /** A match in full, with the searchable messages just before and after it, or undefined when this Dual has no such match. */
  open(scope: string, match: number): ChatExcerpt | undefined {
    const row = this.db.prepare(`
      SELECT s.conversation_id, s.run_order, s.message_id, c.body AS chat FROM searchable_messages s
        JOIN conversations c ON c.id = s.conversation_id
      WHERE s.message_id = ? AND c.counterpart_id = ?
    `).get(match, scope);
    if (!row) return undefined;
    const near = (compare: "<" | ">", order: "ASC" | "DESC") => this.db.prepare(`
      SELECT message_id, role, created_at, text FROM searchable_messages
      WHERE conversation_id = ? AND (run_order, message_id) ${compare} (?, ?) ORDER BY run_order ${order}, message_id ${order} LIMIT ${NEIGHBOURS}
    `).all(row.conversation_id!, row.run_order!, row.message_id!);
    const here = this.db.prepare("SELECT message_id, role, created_at, text FROM searchable_messages WHERE message_id = ?").all(match);
    const message = (entry: Row, chars: number, found?: true) => ({
      ...(found && { match: found }), role: entry.role === "assistant" ? "assistant" as const : "user" as const,
      date: dayOf(entry.created_at), text: String(entry.text).slice(0, chars),
    });
    return {
      chat: titleOf(row.chat), date: dayOf(here[0]!.created_at),
      messages: [
        ...near("<", "DESC").reverse().map((entry) => message(entry, NEIGHBOUR_CHARS)),
        ...here.map((entry) => message(entry, MATCH_CHARS, true)),
        ...near(">", "ASC").map((entry) => message(entry, NEIGHBOUR_CHARS)),
      ],
    };
  }
}

export function chatSearchTools(search: ChatSearch, scope: string) {
  return [
    defineTool({
      name: "search_chats", actionClass: "read",
      description: "Search your own earlier conversations with the owner, by keyword. Returns up to ten snippets with the chat title and date. "
        + "To read more of one, call again with its `match` number as `open`. Only text the owner wrote and your own replies are searched.",
      input: z.object({
        query: z.string().trim().min(1).max(200).optional(),
        open: z.int().positive().optional(),
      }).refine((input) => (input.query === undefined) !== (input.open === undefined), "Give either query or open."),
      run: ({ query, open }, { signal, runId }) => {
        signal.throwIfAborted();
        if (open !== undefined) {
          const excerpt = search.open(scope, open);
          return excerpt ? JSON.stringify(excerpt) : "No earlier chat of yours has that match.";
        }
        const hits = search.search(scope, query!, runId);
        return hits.length ? JSON.stringify({ hits }) : "Nothing in your earlier chats matches.";
      },
    }),
  ];
}
