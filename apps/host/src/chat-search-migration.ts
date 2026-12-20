// Search over what was said in chats. `searchable_messages` is the one definition of what may be found: text the owner
// typed or spoke, and the Dual's own text replies, from runs the owner started. Tool results, host notes, and runs started
// by schedules, apps or hand-offs never appear, and neither does anything said in a meeting presence. The FTS5 index is
// filled from that view, for messages already stored and then for each new one. Who may see a hit is decided at query
// time from the conversation, so the index holds no copy of it.
export const chatSearchMigration = `
  CREATE VIEW searchable_messages(message_id, conversation_id, run_order, role, created_at, text) AS
    SELECT message_id, conversation_id, run_order, role, created_at, text FROM (
      SELECT m.id AS message_id, r.conversation_id AS conversation_id, r.rowid AS run_order, m.role AS role, m.created_at AS created_at,
        CASE
          WHEN json_type(m.body, '$.content') = 'text' THEN json_extract(m.body, '$.content')
          WHEN m.role = 'assistant' AND json_type(m.body, '$.content') = 'array' THEN (
            SELECT group_concat(json_extract(block.value, '$.text'), char(10)) FROM json_each(m.body, '$.content') AS block
            WHERE json_extract(block.value, '$.type') = 'text'
          )
        END AS text
      FROM messages m JOIN runs r ON r.id = m.run_id
      WHERE json_extract(r.body, '$.origin.type') IN ('message', 'speech')
        AND COALESCE(json_extract(r.body, '$.origin.presence'), '') != 'meeting'
    ) WHERE text IS NOT NULL AND trim(text) != '' AND instr(ltrim(text), '[Note from the OpenDual host') != 1;
  CREATE VIRTUAL TABLE chat_search USING fts5(text, message_id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
  INSERT INTO chat_search (text, message_id) SELECT text, message_id FROM searchable_messages;
  CREATE TRIGGER chat_message_added AFTER INSERT ON messages BEGIN
    INSERT INTO chat_search (text, message_id) SELECT text, message_id FROM searchable_messages WHERE message_id = new.id;
  END;
  CREATE TRIGGER chat_message_removed AFTER DELETE ON messages BEGIN
    DELETE FROM chat_search WHERE message_id = old.id;
  END;
`;
