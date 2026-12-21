import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { checkKeyFile, loginOptions, RemoteHost, remoteInputSchema } from "../src/main/remote.ts";

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "opendual-login-")); });
afterEach(() => rm(directory, { recursive: true, force: true }));

it("signs in with only the chosen key and port, and leaves both to SSH otherwise", () => {
  const keyFile = join(directory, "100%key");
  expect(loginOptions({ target: "vps" }).join(" ")).not.toMatch(/-i|-p|IdentitiesOnly/);
  const options = loginOptions({ target: "me@host", port: 2222, keyFile });
  expect(options.slice(-6)).toEqual(["-p", "2222", "-i", keyFile.replace("%", "%%"), "-o", "IdentitiesOnly=yes"]);
});

it("refuses a key path or port ssh could misread", () => {
  const input = { name: "VPS", target: "me@host" };
  expect(remoteInputSchema.safeParse({ ...input, port: 22, keyFile: join(directory, "key") }).success).toBe(true);
  for (const bad of [{ port: 0 }, { port: 1.5 }, { keyFile: "key" }, { keyFile: `${directory}/a\nb` }]) {
    expect(remoteInputSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  }
});

it("makes its own key once, and tells a private key from its public half", async () => {
  const first = await RemoteHost.ownKey(directory);
  expect(first.publicKey).toMatch(/^ssh-ed25519 \S+ opendual$/);
  expect(await RemoteHost.ownKey(directory)).toEqual(first);
  expect(checkKeyFile(first.keyFile)).toBe(first.keyFile);
  expect(() => checkKeyFile(`${first.keyFile}.pub`)).toThrow("not an OpenSSH private key");
});

it("adds an accepted server key without touching the ones already known", async () => {
  const file = join(directory, "known_hosts");
  await writeFile(file, "old ssh-ed25519 AAAA");
  RemoteHost.trust({ fingerprint: "SHA256:x", line: "new ssh-ed25519 BBBB" }, file);
  expect(await readFile(file, "utf8")).toBe("old ssh-ed25519 AAAA\nnew ssh-ed25519 BBBB\n");
});
