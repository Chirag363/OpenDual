import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

// A stand-in for the system's secure storage: "encrypts" by reversing the bytes.
vi.mock("electron", () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text: string) => Buffer.from(text).reverse(),
    decryptStringAsync: async (data: Buffer) => ({ result: Buffer.from(data).reverse().toString() }),
  },
}));
const { RemoteHost } = await import("../src/main/remote.ts");

const token = "A".repeat(43);

it("keeps several servers and the one in use across restarts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-remote-"));
  const make = () => new RemoteHost(join(directory, "remote-host.json"), join(directory, "remote-host-token.bin"));
  try {
    const first = make();
    first.add({ name: "VPS", target: "hermes-server", token });
    first.add({ name: "Home", target: "me@home", token: "B".repeat(43), port: 2222, keyFile: join(directory, "key") });
    first.use(first.list().servers.find(({ name }) => name === "VPS")!.id);
    await first.persist();
    const second = make();
    await second.load();
    expect(second.list().servers.map(({ name }) => name)).toEqual(["VPS", "Home"]);
    expect(second.current()).toMatchObject({ name: "VPS", token });
    expect(second.list().servers[1]).toMatchObject({ port: 2222, keyFile: join(directory, "key") });
    expect(second.list().servers[1]).not.toHaveProperty("token");
    second.use(null);
    expect(second.current()).toBeNull();
    expect(() => second.use("missing")).toThrow("not saved");
    expect(await readFile(join(directory, "remote-host.json"), "utf8")).not.toContain(token);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("still opens a server saved by the first version, in use", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-remote-"));
  try {
    await writeFile(join(directory, "remote-host.json"), JSON.stringify({ name: "VPS", target: "hermes-server" }));
    await writeFile(join(directory, "remote-host-token.bin"), Buffer.from(token).reverse());
    const host = new RemoteHost(join(directory, "remote-host.json"), join(directory, "remote-host-token.bin"));
    await host.load();
    expect(host.current()).toMatchObject({ name: "VPS", target: "hermes-server", token });
    expect(JSON.parse(await readFile(join(directory, "remote-host.json"), "utf8")).servers).toHaveLength(1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
