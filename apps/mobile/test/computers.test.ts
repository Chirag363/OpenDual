import { newId, newKey, toBase64Url } from "@opendual/secure-channel";
import { expect, it } from "vitest";
import { addComputer, loadComputers, removeComputer, showComputer, type Computer, type SecretStore } from "../src/computers.ts";

function memory() {
  const items = new Map<string, string>();
  const store: SecretStore = {
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => { items.set(key, value); },
    deleteItemAsync: async (key) => { items.delete(key); },
  };
  return { items, store };
}
const computer = (label: string): Computer => ({ pairing: { urls: ["http://100.64.1.2:45433"], deviceId: newId(), key: newKey() }, name: "Phone", label });

it("holds several computers, switches between them, and forgets one with its key", async () => {
  const { items, store } = memory();
  const [home, server] = [computer("Home"), computer("Server")];
  await addComputer(store, home);
  await addComputer(store, server);
  expect(await loadComputers(store)).toEqual({ all: [home, server], active: server });
  await showComputer(store, home.pairing.deviceId);
  expect((await loadComputers(store)).active).toEqual(home);
  await removeComputer(store, home.pairing.deviceId);
  expect(await loadComputers(store)).toEqual({ all: [server], active: server });
  expect(JSON.stringify([...items])).not.toContain(toBase64Url(home.pairing.key));
  await removeComputer(store, server.pairing.deviceId);
  expect(await loadComputers(store)).toEqual({ all: [], active: null });
});

it("keeps the pairing from before there could be several", async () => {
  const { items, store } = memory();
  const { pairing } = computer("");
  items.set("opendual.pairing", JSON.stringify({ urls: pairing.urls, deviceId: pairing.deviceId, key: toBase64Url(pairing.key), name: "Pixel" }));
  const expected = { pairing, name: "Pixel", label: "My computer" };
  expect(await loadComputers(store)).toEqual({ all: [expected], active: expected });
  expect(items.has("opendual.pairing")).toBe(false);
  expect((await loadComputers(store)).all).toHaveLength(1);
});

it("skips a pairing that cannot be read and still opens the others", async () => {
  const { items, store } = memory();
  const [broken, good] = [computer("Broken"), computer("Good")];
  await addComputer(store, good);
  await addComputer(store, broken);
  items.set(`opendual.computer.${broken.pairing.deviceId}`, "{");
  expect(await loadComputers(store)).toEqual({ all: [good], active: good });
});
