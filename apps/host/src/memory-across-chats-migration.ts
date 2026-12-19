// Memory across chats (Q4): provenance and usage tracking on facts, a persistent record of forgotten facts so learning
// never brings them back, per-conversation summaries for the Recent Chats prompt section, and background token usage so
// summaries and learning count against a Dual's daily limit.
export const memoryAcrossChatsMigration = `
  ALTER TABLE memory_facts ADD COLUMN source TEXT NOT NULL DEFAULT 'owner' CHECK (source IN ('owner', 'learned'));
  ALTER TABLE memory_facts ADD COLUMN source_run_id TEXT;
  ALTER TABLE memory_facts ADD COLUMN source_conversation_id TEXT;
  ALTER TABLE memory_facts ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE memory_facts ADD COLUMN last_used_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE memory_facts ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE memory_facts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));
  CREATE TABLE forgotten_facts (
    owner TEXT NOT NULL REFERENCES counterparts(id),
    search_text TEXT NOT NULL,
    forgotten_at INTEGER NOT NULL,
    PRIMARY KEY (owner, search_text)
  ) STRICT;
  CREATE TABLE chat_summaries (
    conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),
    through_run_id TEXT NOT NULL REFERENCES runs(id),
    summary TEXT NOT NULL,
    one_line TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE background_usage (
    id INTEGER PRIMARY KEY,
    counterpart_id TEXT NOT NULL REFERENCES counterparts(id),
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('summary', 'learning')),
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX background_usage_by_counterpart ON background_usage(counterpart_id, created_at);
`;
