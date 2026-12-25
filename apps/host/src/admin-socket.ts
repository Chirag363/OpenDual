import { once } from "node:events";
import { chmodSync } from "node:fs";
import { createServer, request } from "node:http";
import { pairingViewSchema, phoneStateSchema } from "@opendual/protocol/controls";
import type { PhoneControl } from "./owner-controls.ts";

/** Answers a service's commands on a private socket. File permissions decide who may send one. */
export async function listenAdmin(path: string, answer: (verb?: string, id?: string) => string | Promise<string>): Promise<() => Promise<void>> {
  const server = createServer({ requestTimeout: 5_000, headersTimeout: 5_000 }, (req, res) => {
    void (async () => {
      if (req.method !== "POST") throw new Error("Expected POST.");
      const [, verb, id, extra] = (req.url ?? "").split("/");
      if (extra !== undefined) throw new Error("Invalid command.");
      res.end(await answer(verb, id && decodeURIComponent(id)));
    })().catch(() => { res.writeHead(400).end("Command failed. Check the command and the address the service uses.\n"); });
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

/** One command to a service's private socket. */
export function adminCommand(path: string, verb: string, id?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: path, path: `/${encodeURIComponent(verb)}${id === undefined ? "" : "/" + encodeURIComponent(id)}`,
      method: "POST", signal: AbortSignal.timeout(5_000) }, (res) => {
      res.setEncoding("utf8");
      let reply = "";
      res.on("data", (part: string) => { reply += part; });
      res.on("error", reject);
      res.on("end", () => res.statusCode === 200 ? resolve(reply) : reject(new Error(reply.trim())));
    });
    req.on("error", reject);
    req.end();
  });
}

/** Phone access on a server, where the companion is a service of its own next to the host. */
export function serverPhone(socket: string): PhoneControl {
  const ask = async (verb: string, id?: string): Promise<unknown> => {
    let reply: string;
    try {
      reply = await adminCommand(socket, verb, id);
    } catch (error) {
      if (error instanceof Error && "code" in error) throw new Error("Phone access is not running on this server.", { cause: error });
      throw error;
    }
    return JSON.parse(reply);
  };
  const state = async () => phoneStateSchema.parse(await ask("state"));
  return {
    state,
    enable: async (on) => phoneStateSchema.parse(await ask(on ? "on" : "off")),
    pair: async () => pairingViewSchema.parse(await ask("offer")),
    revoke: async (id) => { await ask("remove", id); return state(); },
    cancelPairing: async (id) => { await ask("cancel", id); },
  };
}
