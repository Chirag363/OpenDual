// An owner's message with attachments is stored as blocks, not as one string, so the search view now reads the first
// plain text block of such a message: what the owner typed. A file's contents and an image's label are never indexed.
export const chatSearchAttachmentsMigration = `
  DROP TRIGGER chat_message_added;
  DROP TRIGGER chat_message_removed;
  DROP VIEW searchable_messages;
  CREATE VIEW searchable_messages(message_id, conversation_id, run_order, role, created_at, text) AS
    SELECT message_id, conversation_id, run_order, role, created_at, text FROM (
      SELECT m.id AS message_id, r.conversation_id AS conversation_id, r.rowid AS run_order, m.role AS role, m.created_at AS created_at,
        CASE
          WHEN json_type(m.body, '$.content') = 'text' THEN json_extract(m.body, '$.content')
          WHEN m.role = 'assistant' AND json_type(m.body, '$.content') = 'array' THEN (
            SELECT group_concat(json_extract(block.value, '$.text'), char(10)) FROM json_each(m.body, '$.content') AS block
            WHERE json_extract(block.value, '$.type') = 'text'
          )
          WHEN m.role = 'user' AND json_type(m.body, '$.content') = 'array' THEN (
            SELECT json_extract(block.value, '$.text') FROM json_each(m.body, '$.content') AS block
            WHERE json_extract(block.value, '$.type') = 'text'
              AND json_extract(block.value, '$.text') NOT LIKE 'Attached file %'
              AND json_extract(block.value, '$.text') NOT LIKE 'Attached image %'
            LIMIT 1
          )
        END AS text
      FROM messages m JOIN runs r ON r.id = m.run_id
      WHERE json_extract(r.body, '$.origin.type') IN ('message', 'speech')
        AND COALESCE(json_extract(r.body, '$.origin.presence'), '') != 'meeting'
    ) WHERE text IS NOT NULL AND trim(text) != '' AND instr(ltrim(text), '[Note from the OpenDual host') != 1;
  DELETE FROM chat_search;
  INSERT INTO chat_search (text, message_id) SELECT text, message_id FROM searchable_messages;
  CREATE TRIGGER chat_message_added AFTER INSERT ON messages BEGIN
    INSERT INTO chat_search (text, message_id) SELECT text, message_id FROM searchable_messages WHERE message_id = new.id;
  END;
  CREATE TRIGGER chat_message_removed AFTER DELETE ON messages BEGIN
    DELETE FROM chat_search WHERE message_id = old.id;
  END;
`;
