import { chmodSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import type { startCompanion } from "./companion.ts";
import { terminalQr } from "./network.ts";

type Companion = Awaited<ReturnType<typeof startCompanion>>;

export function command(companion: Companion, verb?: string, id?: string): string {
  if (verb === "pair" && id === undefined) {
    const offer = companion.pair();
    return `${terminalQr(offer.qr)}\nScan with OpenDual before ${new Date(offer.expiresAt).toISOString()}.\n`;
  }
  if (verb === "devices" && id === undefined) {
    return companion.devices().map((device) =>
      `${device.id}  ${device.status}  ${JSON.stringify(device.name ?? "")}\n`).join("") || "No devices.\n";
  }
  if (verb === "revoke" && id) return companion.revoke(id) ? "Removed.\n" : "No such device.\n";
  throw new Error("Use pair, devices, or revoke <id>.");
}

export async function listenAdmin(path: string, companion: Companion) {
  const server = createServer({ requestTimeout: 5_000, headersTimeout: 5_000 }, (req, res) => {
    try {
      if (req.method !== "POST") throw new Error("Expected POST.");
      const [, verb, id, extra] = (req.url ?? "").split("/");
      if (extra !== undefined) throw new Error("Invalid command.");
      res.end(command(companion, verb, id && decodeURIComponent(id)));
    } catch {
      res.writeHead(400).end("Command failed. Check the command and companion address.\n");
    }
  });
  server.listen(path);
  await once(server, "listening");
  chmodSync(path, 0o600);
  return async () => {
    const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await stopped;
  };
}
