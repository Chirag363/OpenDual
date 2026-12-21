import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { dirname } from "node:path";
import { safeStorage } from "electron";
import { DEFAULT_PORT, LOOPBACK } from "@opendual/host/config";
import { z } from "zod";

/** Where the VPS install keeps the host's token (deploy/vps). */
const VPS_TOKEN_PATH = "/var/lib/opendual/host/host-token";

export const remoteInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** An SSH alias or user@host. Never starts with "-", so ssh cannot read it as an option. */
  target: z.string().trim().regex(/^[A-Za-z0-9_][A-Za-z0-9._@-]{0,120}$/, "Use an SSH alias or user@host."),
  token: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/, "That is not a host token.").optional(),
});
export type RemoteConfig = Required<z.infer<typeof remoteInputSchema>> & { id: string };
export interface RemoteServer { id: string; name: string; target: string }

const sshOptions = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const saved = z.object({
  servers: z.array(z.object({ id: z.string().min(1), name: z.string(), target: z.string() })),
  active: z.string().nullable(),
});

/** The servers this desktop knows, which one it is using instead of its own host (if any), and an SSH tunnel to that one. */
export class RemoteHost {
  private readonly file: string;
  private readonly tokenFile: string;
  private servers: RemoteConfig[] = [];
  private active: string | null = null;
  private tunnel?: ChildProcess;

  constructor(file: string, tokenFile: string) {
    this.file = file;
    this.tokenFile = tokenFile;
  }

  /** The server in use, or null for this computer's own host. */
  current(): RemoteConfig | null {
    return this.servers.find(({ id }) => id === this.active) ?? null;
  }

  list(): { active: string | null; servers: RemoteServer[] } {
    return { active: this.current()?.id ?? null, servers: this.servers.map(({ id, name, target }) => ({ id, name, target })) };
  }

  /** Adds a server (or replaces the one with the same address) and makes it the one in use. */
  add(input: Omit<RemoteConfig, "id">): void {
    const existing = this.servers.find(({ target }) => target === input.target);
    const config = { ...input, id: existing?.id ?? randomUUID() };
    this.servers = [...this.servers.filter(({ id }) => id !== config.id), config];
    this.active = config.id;
  }

  /** Uses this server, or with null this computer's own host. */
  use(id: string | null): void {
    if (id !== null && !this.servers.some((server) => server.id === id)) throw new Error("That server is not saved.");
    this.active = id;
  }

  remove(id: string): void {
    this.servers = this.servers.filter((server) => server.id !== id);
    if (this.active === id) this.active = null;
  }

  snapshot() {
    return { servers: this.servers, active: this.active };
  }

  restore(snapshot: ReturnType<RemoteHost["snapshot"]>): void {
    this.servers = snapshot.servers;
    this.active = snapshot.active;
  }

  async load(): Promise<void> {
    try {
      const file: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      const text = (await safeStorage.decryptStringAsync(readFileSync(this.tokenFile))).result;
      const current = saved.safeParse(file);
      if (!current.success) {
        // Saved by the first version: one server, in use, with its token alone in the file.
        const { name, target } = z.object({ name: z.string(), target: z.string() }).parse(file);
        this.servers = [{ ...remoteInputSchema.required().parse({ name, target, token: text }), id: randomUUID() }];
        this.active = this.servers[0]!.id;
        await this.persist().catch(() => {});
        return;
      }
      const tokens = z.record(z.string(), z.string()).parse(JSON.parse(text));
      this.servers = current.data.servers.flatMap(({ id, name, target }) => {
        const parsed = remoteInputSchema.required().safeParse({ name, target, token: tokens[id] });
        return parsed.success ? [{ ...parsed.data, id }] : [];
      });
      this.active = this.servers.some((server) => server.id === current.data.active) ? current.data.active : null;
    } catch { this.servers = []; this.active = null; /* nothing saved, or it cannot be read: this computer's own host */ }
  }

  /** Saves the servers and which one is in use; the tokens go in one encrypted file. */
  async persist(): Promise<void> {
    if (this.servers.length === 0) { rmSync(this.file, { force: true }); rmSync(this.tokenFile, { force: true }); return; }
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error("Secure credential storage is unavailable.");
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(Object.fromEntries(this.servers.map(({ id, token }) => [id, token]))));
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const write = (path: string, data: string | Buffer) => {
      const temporary = `${path}.${randomUUID()}`;
      try { writeFileSync(temporary, data, { flag: "wx", mode: 0o600 }); renameSync(temporary, path); } finally { rmSync(temporary, { force: true }); }
    };
    write(this.tokenFile, encrypted);
    write(this.file, JSON.stringify({ servers: this.servers.map(({ id, name, target }) => ({ id, name, target })), active: this.active }));
  }

  /** The host's token, read over SSH. Needs passwordless sudo there; otherwise the owner pastes it. */
  static fetchToken(target: string): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile("ssh", [...sshOptions, "--", target, "sudo", "-n", "cat", VPS_TOKEN_PATH], { timeout: 20_000, windowsHide: true }, (error, stdout, stderr) => {
        const token = stdout.trim();
        if (!error && /^[A-Za-z0-9_-]{43}$/.test(token)) return resolve(token);
        reject(new Error(sshProblem(error, stderr) ?? `Could not read the host token. On the server run: sudo cat ${VPS_TOKEN_PATH}, then paste it here.`));
      });
    });
  }

  /** Opens a tunnel from a free local port to the server's host port. Resolves with the local port. */
  async open(): Promise<number> {
    const config = this.current();
    if (!config) throw new Error("No remote host is set.");
    this.close();
    const local = await freePort();
    const child = spawn("ssh", [
      "-N", "-T", ...sshOptions, "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
      "-L", `${LOOPBACK}:${local}:${LOOPBACK}:${DEFAULT_PORT}`, "--", config.target,
    ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    this.tunnel = child;
    let errors = "";
    child.stderr?.on("data", (chunk: Buffer) => { errors = (errors + chunk.toString()).slice(-2000); });
    const exited = new Promise<never>((_resolve, reject) => {
      child.once("error", () => reject(new Error("OpenSSH is not installed. Turn on the OpenSSH Client in Windows optional features.")));
      child.once("exit", () => reject(new Error(sshProblem(null, errors) ?? "The SSH connection closed.")));
    });
    exited.catch(() => {});
    const deadline = Date.now() + 20_000;
    while (!await listening(local)) {
      if (Date.now() > deadline) { this.close(); throw new Error(`Could not reach ${config.target} over SSH in time.`); }
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 200))]);
    }
    return local;
  }

  /** Calls `lost` once if the tunnel drops after it was open. */
  onLost(lost: () => void): void {
    const child = this.tunnel;
    child?.once("exit", () => { if (this.tunnel === child) { this.tunnel = undefined; lost(); } });
  }

  close(): void {
    const child = this.tunnel;
    this.tunnel = undefined;
    child?.kill();
  }
}

/** The line of ssh's own message that says what is wrong, without our guessing at the rest. */
function sshProblem(error: Error | null, stderr: string): string | undefined {
  const text = stderr.trim().split("\n").filter(Boolean).at(-1);
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION/.test(stderr)) return "SSH does not know this server yet. Connect once in a terminal (ssh <server>) to check its host key, then try again.";
  if (/Permission denied/.test(stderr)) return "SSH refused the login. Load your key into ssh-agent or set it in your SSH config; passwords are not asked here.";
  if (text) return `SSH: ${text}`;
  return error ? "Could not run SSH to the server." : undefined;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, LOOPBACK, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: LOOPBACK, port }, () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}
