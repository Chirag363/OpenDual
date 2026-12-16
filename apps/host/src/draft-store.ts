import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AppRoutine, CreateAppRoutine } from "@opendual/protocol";

export interface DraftState extends CreateAppRoutine {
  id: string;
  enabled: boolean;
  revision: number;
  since: number;
  seen: Array<[string, number]>;
  lastRun?: string;
  skipped?: AppRoutine["skipped"];
}

/** Keep cursors private. The desktop gets only the destination, status and owner's instruction. */
export class DraftStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; }

  all(): DraftState[] {
    return this.db.prepare("SELECT state FROM app_watches WHERE kind GLOB 'draft:*' ORDER BY rowid")
      .all().map((row) => JSON.parse(String(row.state)) as DraftState);
  }

  get(id: string): DraftState | undefined {
    const row = this.db.prepare("SELECT state FROM app_watches WHERE kind = ?").get("draft:" + id);
    return row && JSON.parse(String(row.state)) as DraftState;
  }

  save(state: DraftState) {
    this.db.prepare("INSERT INTO app_watches (kind,state) VALUES (?,?) ON CONFLICT(kind) DO UPDATE SET state = excluded.state")
      .run("draft:" + state.id, JSON.stringify(state));
    return state;
  }

  create(input: CreateAppRoutine, now: number) {
    return this.save({ ...input, id: randomUUID(), enabled: true, revision: 1, since: now, seen: [] });
  }

  enable(state: DraftState, enabled: boolean, now: number) {
    if (state.enabled === enabled) return state;
    return this.save({ ...state, enabled, revision: state.revision + 1, since: now, skipped: undefined });
  }

  list(): AppRoutine[] {
    return this.all().map(({ id, conversationId, account, app, prompt, enabled, skipped, lastRun }) => {
      const chat = this.db.prepare("SELECT counterpart_id, body FROM conversations WHERE id = ?").get(conversationId)!;
      const run = lastRun && this.db.prepare("SELECT status, body FROM runs WHERE id = ?").get(lastRun);
      return { id, conversationId, account, app, prompt, enabled, skipped,
        counterpartId: String(chat.counterpart_id), title: JSON.parse(String(chat.body)).title,
        last: !run ? null : run.status === "finished" ? JSON.parse(String(run.body)).outcome : run.status };
    });
  }
}
