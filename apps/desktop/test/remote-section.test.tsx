import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { addKeyCommand, RemoteSection } from "../src/renderer/remote.tsx";
import type { DesktopApi } from "../src/shared/bridge.ts";

it("offers a port and three ways to sign in", () => {
  const html = renderToStaticMarkup(<RemoteSection api={{} as DesktopApi} />);
  for (const text of ["SSH address", "Port (optional)", "My SSH setup", "A key file", "A new key"]) expect(html).toContain(text);
});

it("gives a command that adds the key and keeps the ones already there", () => {
  expect(addKeyCommand("ssh-ed25519 AAAA opendual")).toContain("echo 'ssh-ed25519 AAAA opendual' >> ~/.ssh/authorized_keys");
});
