// Standing permissions the owner gave: saving files in one folder without asking. Every use is recorded before it happens.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { createGrantSchema, StandingGrant } from "@opendual/protocol";
import { workspaceParts } from "@opendual/tools/workspace";
import type { z } from "zod";

const DAY_MS = 86_400_000;
export const MAX_GRANTS = 50;

// A removed permission keeps its row, so the list of past actions can still say which one allowed them.
export const grantMigration = `
  CREATE TABLE standing_grants (
    id TEXT PRIMARY KEY,
    counterpart_id TEXT NOT NULL REFERENCES counterparts(id),
    body TEXT NOT NULL
  ) STRICT;
  CREATE INDEX counterpart_grants ON standing_grants(counterpart_id);
`;

interface SavedGrant extends Omit<StandingGrant, "usedToday"> {
  /** The project folder it was given for: choosing another one later does not carry it over. */
  root: string;
  revokedAt: number | null;
  /** When it was used, the last 24 hours only. */
  uses: number[];
}

export class GrantStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; }

  private save(grant: SavedGrant): void {
    this.db.prepare("INSERT INTO standing_grants (id, counterpart_id, body) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body")
      .run(grant.id, grant.counterpartId, JSON.stringify(grant));
  }

  private get(id: string): SavedGrant | undefined {
    const row = this.db.prepare("SELECT body FROM standing_grants WHERE id = ?").get(id);
    return row && JSON.parse(String(row.body)) as SavedGrant;
  }

  private live(counterpartId: string, root: string, now: number): SavedGrant[] {
    return this.db.prepare("SELECT body FROM standing_grants WHERE counterpart_id = ? ORDER BY rowid").all(counterpartId)
      .map((row) => JSON.parse(String(row.body)) as SavedGrant)
      .filter((grant) => grant.root === root && grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt > now))
      .map((grant) => ({ ...grant, uses: grant.uses.filter((at) => at > now - DAY_MS) }));
  }

  list(counterpartId: string, root: string, now: number): StandingGrant[] {
    return this.live(counterpartId, root, now).map(({ root: _root, revokedAt: _revoked, uses, ...grant }) => ({ ...grant, usedToday: uses.length }));
  }

  /** Allowing a folder again replaces its permission, and keeps the count of what it already allowed today. */
  create(counterpartId: string, root: string, { folder, days, perDay }: z.output<typeof createGrantSchema>, now: number): void {
    const previous = this.live(counterpartId, root, now).filter((grant) => grant.folder === folder);
    for (const grant of previous) this.revoke(grant.id, now);
    this.save({
      id: randomUUID(), counterpartId, action: "write_file", root, folder, perDay, createdAt: now,
      expiresAt: days === null ? null : now + days * DAY_MS, revokedAt: null, uses: previous.flatMap((grant) => grant.uses),
    });
  }

  revoke(id: string, now: number): string | undefined {
    const grant = this.get(id);
    if (grant && grant.revokedAt === null) this.save({ ...grant, revokedAt: now });
    return grant?.counterpartId;
  }

  revokeAll(counterpartId: string, now: number): void {
    for (const { id } of this.db.prepare("SELECT id FROM standing_grants WHERE counterpart_id = ?").all(counterpartId)) this.revoke(String(id), now);
  }

  /** The folder a permission was for, also once it is over. */
  folderOf(id: string): string | undefined {
    return this.get(id)?.folder;
  }

  /** The permission that covers saving this file, with the use recorded, or undefined when the owner must be asked. */
  use(counterpartId: string, root: string, input: unknown, now: number): string | undefined {
    const path = (input as { path?: unknown } | null)?.path;
    if (typeof path !== "string") return undefined;
    let parts: string[];
    try {
      parts = workspaceParts(path);
    } catch {
      return undefined;
    }
    // Hidden files can configure or run programs, so they always ask. A name in other letter case asks too.
    if (parts.some((part) => part.startsWith("."))) return undefined;
    const grant = this.live(counterpartId, root, now).find(({ folder, uses, perDay }) => {
      const names = folder.split("/");
      return uses.length < perDay && parts.length > names.length && names.every((name, index) => parts[index] === name);
    });
    if (!grant) return undefined;
    this.save({ ...grant, uses: [...grant.uses, now] });
    return grant.id;
  }
}
