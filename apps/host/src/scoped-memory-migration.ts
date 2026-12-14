import { DEFAULT_COUNTERPART_ID } from "@opendual/protocol";

// Fact text is unique within a profile. A new id prevents a late embedding or
// a stale sharing request from attaching to a re-created fact.
export const scopedMemoryMigration = `
  DROP TRIGGER memory_fact_added;
  DROP TRIGGER memory_fact_forgotten;
  ALTER TABLE memory_facts RENAME TO legacy_facts;
  CREATE TABLE memory_facts (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    owner TEXT NOT NULL REFERENCES counterparts(id),
    search_text TEXT NOT NULL,
    fact TEXT NOT NULL,
    vector BLOB,
    vector_model TEXT,
    UNIQUE(owner, search_text)
  ) STRICT;
  DELETE FROM memory_search WHERE kind = 'fact';
  CREATE TRIGGER memory_fact_added AFTER INSERT ON memory_facts BEGIN
    INSERT INTO memory_search (text, kind, ref) VALUES (new.fact, 'fact', new.id);
  END;
  CREATE TRIGGER memory_fact_forgotten AFTER DELETE ON memory_facts BEGIN
    DELETE FROM memory_search WHERE kind = 'fact' AND ref = old.id;
  END;
  INSERT INTO memory_facts (owner, search_text, fact, vector, vector_model)
    SELECT '${DEFAULT_COUNTERPART_ID}', search_text, fact, vector, vector_model FROM legacy_facts;
  DROP TABLE legacy_facts;
  CREATE TABLE memory_shares (
    fact_id TEXT NOT NULL REFERENCES memory_facts(id) ON DELETE CASCADE,
    recipient TEXT NOT NULL REFERENCES counterparts(id),
    PRIMARY KEY (fact_id, recipient)
  ) STRICT;
  CREATE INDEX shares_by_recipient ON memory_shares(recipient);
  CREATE VIEW visible_memories(scope, kind, ref) AS
    SELECT owner, 'fact', id FROM memory_facts
    UNION ALL SELECT recipient, 'fact', fact_id FROM memory_shares
    UNION ALL SELECT c.counterpart_id, 'summary', h.through_run_id FROM history_compactions h
      JOIN runs r ON r.id = h.through_run_id JOIN conversations c ON c.id = r.conversation_id;
`;
