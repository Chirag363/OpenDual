// The owner's controls over one computer's Dual, for the desktop app and for a host that is a computer of its own.
import { DEFAULT_OPENAI_BASE_URL } from "@opendual/core/providers/openai";
import { keyKinds, settingsSchema, type KeyKind } from "@opendual/protocol";
import type { ControlMethod, ControlResult, CredentialState } from "@opendual/protocol/controls";
import { z } from "zod";

/** Where this computer keeps the owner's keys: the system's secure storage on a desktop, a private file on a server. */
export interface KeyVault {
  info(kind: KeyKind, origin: string): Promise<CredentialState>;
  save(kind: KeyKind, key: string | null, origin: string): Promise<void>;
}

export interface OwnerControlOptions {
  vault: KeyVault;
  /** Tools and keys are read when the host starts, so a change to them restarts it. */
  restart(): Promise<unknown>;
}

export type OwnerControls = { [M in ControlMethod]: (...args: unknown[]) => Promise<ControlResult<M>> };

const secretSchema = z.string().trim().min(1).max(4096).regex(/^\S+$/).nullable();
const kindSchema = z.enum(keyKinds);
/** The origin an OpenAI-compatible key belongs to: the server URL in Settings, or OpenAI's. */
export const keyOrigin = (baseUrl: unknown) => new URL(settingsSchema.shape.baseUrl.parse(baseUrl ?? undefined) ?? DEFAULT_OPENAI_BASE_URL).origin;

function secret(input: unknown, problem: string): string | null {
  // Zod's own errors are replaced, so nothing about a pasted key is ever shown.
  const result = secretSchema.safeParse(input);
  if (!result.success) throw new Error(problem);
  return result.data;
}

export function ownerControls({ vault, restart }: OwnerControlOptions): OwnerControls {
  let pending: Promise<unknown> = Promise.resolve();
  /** One change at a time, each followed by the restart that puts it to use. */
  function update<T>(change: () => T | Promise<T>): Promise<T> {
    const next = pending.then(async () => {
      const result = await change();
      await restart();
      return result;
    });
    pending = next.catch(() => {});
    return next;
  }
  return {
    credential: async (kind, baseUrl) => vault.info(kindSchema.parse(kind), keyOrigin(baseUrl)),
    async saveKey(kindInput, input, baseUrl) {
      const kind = kindSchema.parse(kindInput);
      // An OpenAI-compatible key is saved for the server shown in Settings, and the host sends it nowhere else.
      const origin = keyOrigin(baseUrl);
      const key = secret(input, "Use a nonempty API key without spaces.");
      await update(() => vault.save(kind, key, origin));
      return vault.info(kind, origin);
    },
  };
}
