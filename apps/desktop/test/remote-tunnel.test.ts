import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { startHost } from "@opendual/host";
import { readToken } from "@opendual/host/config";
import { hostClient } from "@opendual/host-client";
import { scriptedProvider } from "@opendual/core/providers/scripted";
import { settingsSchema } from "@opendual/protocol";

it("verifies a host reached through a tunnel whose local port differs from the host's", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "opendual-tunnel-"));
  const host = await startHost({ dataDir, port: 0, provider: scriptedProvider([]) });
  const hostPort = Number(new URL(host.url).port);
  // What `ssh -L local:127.0.0.1:hostPort` does.
  const forward = createServer((inbound) => {
    const outbound = connect(hostPort, "127.0.0.1");
    inbound.pipe(outbound).pipe(inbound);
    for (const socket of [inbound, outbound]) socket.on("error", () => { inbound.destroy(); outbound.destroy(); });
  });
  await new Promise<void>((resolve) => forward.listen(0, "127.0.0.1", resolve));
  const local = (forward.address() as { port: number }).port;
  try {
    const token = readToken(dataDir);
    await expect(hostClient(local, token, "no", hostPort).request("/v1/settings", settingsSchema)).resolves.toBeTruthy();
    // Without naming the host's own port, the proof is for the wrong port and the host is refused.
    await expect(hostClient(local, token, "no").request("/v1/settings", settingsSchema)).rejects.toThrow("no");
    await expect(hostClient(local, "A".repeat(43), "no", hostPort).request("/v1/settings", settingsSchema)).rejects.toThrow("no");
  } finally {
    forward.close();
    await host.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
});
