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
export type RemoteConfig = Required<z.infer<typeof remoteInputSchema>>;

const sshOptions = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const saved = z.object({ name: z.string(), target: z.string() });

/** The OpenDual host this desktop uses instead of its own: saved settings, plus an SSH tunnel to its loopback port. */
export class RemoteHost {
  private readonly file: string;
  private readonly tokenFile: string;
  private config: RemoteConfig | null = null;
  private tunnel?: ChildProcess;

  constructor(file: string, tokenFile: string) {
    this.file = file;
    this.tokenFile = tokenFile;
  }

  current(): RemoteConfig | null {
    return this.config;
  }

  use(config: RemoteConfig | null): void {
    this.config = config;
  }

  async load(): Promise<void> {
    try {
      const { name, target } = saved.parse(JSON.parse(readFileSync(this.file, "utf8")));
      const token = (await safeStorage.decryptStringAsync(readFileSync(this.tokenFile))).result;
      this.config = remoteInputSchema.required().parse({ name, target, token });
    } catch { this.config = null; /* nothing saved, or it cannot be read: this computer's own host */ }
  }

  /** Saves the connection (encrypted token) or, with null, forgets it. */
  async persist(config: RemoteConfig | null): Promise<void> {
    if (!config) { rmSync(this.file, { force: true }); rmSync(this.tokenFile, { force: true }); return; }
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error("Secure credential storage is unavailable.");
    const encrypted = await safeStorage.encryptStringAsync(config.token);
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const write = (path: string, data: string | Buffer) => {
      const temporary = `${path}.${randomUUID()}`;
      try { writeFileSync(temporary, data, { flag: "wx", mode: 0o600 }); renameSync(temporary, path); } finally { rmSync(temporary, { force: true }); }
    };
    write(this.tokenFile, encrypted);
    write(this.file, JSON.stringify({ name: config.name, target: config.target }));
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
    const config = this.config;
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
