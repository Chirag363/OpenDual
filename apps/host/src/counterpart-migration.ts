import { DEFAULT_COUNTERPART_ID } from "@opendual/protocol";

// Freeze the initial profile here so catalog edits cannot change an upgrade.
export const counterpartMigration = `
  CREATE TABLE counterparts (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL CHECK (json_extract(body, '$.id') IS id)
  ) STRICT;
  INSERT INTO counterparts (id, body) VALUES (
    '${DEFAULT_COUNTERPART_ID}',
    json_object(
      'id', '${DEFAULT_COUNTERPART_ID}', 'name', 'Personal Dual',
      'templateId', 'personal', 'templateVersion', 1, 'revision', 1,
      'role', 'Personal assistant', 'style', 'Be brief.',
      'responsibilities', json_array('Help with everyday tasks and follow-ups'),
      'model', json_object('kind', 'inherit'), 'mode', 'copilot', 'status', 'active'
    )
  );
  UPDATE conversations SET body = json_set(body, '$.counterpartId', '${DEFAULT_COUNTERPART_ID}');
  ALTER TABLE conversations ADD COLUMN counterpart_id TEXT
    GENERATED ALWAYS AS (json_extract(body, '$.counterpartId')) VIRTUAL
    NOT NULL REFERENCES counterparts(id);
  CREATE INDEX counterpart_conversations ON conversations(counterpart_id);
`;
