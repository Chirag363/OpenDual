// The computers and servers this phone is paired with, and the one it is showing. Each pairing is an item of its own in
// the phone's secure storage, since a single item there is only meant for small values.
import { deviceIdSchema, fromBase64Url, KEY_BYTES, toBase64Url, type Pairing } from "@opendual/secure-channel";
import { z } from "zod";

const INDEX_KEY = "opendual.computers";
/** Where the app kept its only pairing before it could hold several. */
const FIRST_KEY = "opendual.pairing";
const itemKey = (id: string) => `opendual.computer.${id}`;

export interface SecretStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface Computer {
  pairing: Pairing;
  /** What that computer calls this phone. */
  name: string;
  /** What this phone calls that computer. */
  label: string;
}

export interface Computers { active: Computer | null; all: Computer[] }

const indexSchema = z.object({ active: z.string().nullable(), ids: z.array(deviceIdSchema) });
const itemSchema = z.object({
  urls: z.array(z.string()).min(1).max(4), deviceId: deviceIdSchema, key: z.string(), name: z.string(), label: z.string().default("My computer"),
});

/** Unreadable storage means pairing again, never a crash. */
function read(raw: string | null): Computer | undefined {
  if (!raw) return undefined;
  try {
    const { urls, deviceId, key: text, name, label } = itemSchema.parse(JSON.parse(raw));
    const key = fromBase64Url(text);
    return key.length === KEY_BYTES ? { pairing: { urls, deviceId, key }, name, label } : undefined;
  } catch {
    return undefined;
  }
}

/** Storage that fails to answer is an error, so a save never replaces a list it could not see. */
async function readIndex(store: SecretStore): Promise<z.infer<typeof indexSchema>> {
  const raw = await store.getItemAsync(INDEX_KEY);
  try {
    return indexSchema.parse(JSON.parse(raw ?? "null"));
  } catch {
    return { active: null, ids: [] };
  }
}

export async function loadComputers(store: SecretStore): Promise<Computers> {
  const first = read(await store.getItemAsync(FIRST_KEY));
  if (first) {
    await addComputer(store, first);
    await store.deleteItemAsync(FIRST_KEY);
  }
  const { active, ids } = await readIndex(store);
  const all = (await Promise.all(ids.map(async (id) => read(await store.getItemAsync(itemKey(id)).catch(() => null))))).filter((item) => item !== undefined);
  return { all, active: all.find(({ pairing }) => pairing.deviceId === active) ?? all[0] ?? null };
}

/** Saves a pairing and shows that computer. */
export async function addComputer(store: SecretStore, { pairing, name, label }: Computer): Promise<void> {
  const { ids } = await readIndex(store);
  const id = pairing.deviceId;
  await store.setItemAsync(itemKey(id), JSON.stringify({ urls: pairing.urls, deviceId: id, key: toBase64Url(pairing.key), name, label }));
  await store.setItemAsync(INDEX_KEY, JSON.stringify({ active: id, ids: [...ids.filter((other) => other !== id), id] }));
}

export async function showComputer(store: SecretStore, id: string): Promise<void> {
  const { ids } = await readIndex(store);
  if (ids.includes(id)) await store.setItemAsync(INDEX_KEY, JSON.stringify({ active: id, ids }));
}

/** Forgets a pairing, its key first. Another computer, if there is one, is shown instead. */
export async function removeComputer(store: SecretStore, id: string): Promise<void> {
  await store.deleteItemAsync(itemKey(id));
  const { active, ids } = await readIndex(store);
  const left = ids.filter((other) => other !== id);
  await store.setItemAsync(INDEX_KEY, JSON.stringify({ active: active === id ? left[0] ?? null : active, ids: left }));
}
