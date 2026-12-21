import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loginOptions, remoteInputSchema } from "../src/main/remote.ts";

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
