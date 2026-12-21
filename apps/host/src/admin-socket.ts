import { request } from "node:http";

/** One command to the phone companion's private socket. File permissions decide who may send one. */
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
