import { expect, it } from "vitest";
import { remoteInputSchema } from "../src/main/remote.ts";

it("takes an SSH alias or user@host and never something ssh would read as an option", () => {
  for (const target of ["my-vps", "me@203.0.113.7", "deploy@box.tail1234.ts.net"]) {
    expect(remoteInputSchema.safeParse({ name: "VPS", target }).success).toBe(true);
  }
  for (const target of ["-oProxyCommand=calc", "a b", "me@host; rm -rf /", "", "host\n-oFoo"]) {
    expect(remoteInputSchema.safeParse({ name: "VPS", target }).success).toBe(false);
  }
});

it("accepts only a real host token", () => {
  expect(remoteInputSchema.safeParse({ name: "VPS", target: "vps", token: "A".repeat(43) }).success).toBe(true);
  expect(remoteInputSchema.safeParse({ name: "VPS", target: "vps", token: "short" }).success).toBe(false);
});
