// Offering a connection in a chat. The host's tool and the desktop's card both read the model's words through here, so a
// card can only ever be for an app or server in OpenDual's own lists, never for an address the model or a page made up.
import { z } from "zod";
import { catalogApps, findApps, type CatalogApp } from "./app-catalog.ts";
import { mcpPresets, type McpPreset } from "./mcp-catalog.ts";

export const CONNECT_APP = "connect_app";

const names = z.array(z.string().trim().min(1).max(80)).max(6).default([]);
export const connectInputSchema = z.strictObject({
  apps: names.describe("Apps by name, such as Outlook or Google Drive"),
  servers: names.describe("MCP servers by name. Only when the owner asks for an MCP server, or no app does the job"),
});

export type Connectable = { kind: "app"; app: CatalogApp } | { kind: "server"; server: McpPreset };

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

function appNamed(name: string): CatalogApp | undefined {
  const exact = [...catalogApps.values()].find((app) => plain(app.name) === plain(name) || plain(app.slug) === plain(name));
  if (exact) return exact;
  // "Teams" is Microsoft Teams, but "Drive" could be two apps, so that one is asked about.
  const found = findApps(name);
  const inName = found.filter((app) => app.name.toLowerCase().includes(name.toLowerCase()));
  return found.length === 1 ? found[0] : inName.length === 1 ? inName[0] : undefined;
}
const serverNamed = (name: string) => mcpPresets.find((server) => plain(server.title) === plain(name) || plain(server.name) === plain(name));

/** What the words stand for, each once, and the words that fit nothing or more than one thing. */
export function connectChoices(input: unknown): { found: Connectable[]; unknown: string[] } {
  const parsed = connectInputSchema.safeParse(input);
  const found = new Map<string, Connectable>();
  const unknown: string[] = [];
  const add = (name: string, app: CatalogApp | undefined, server: McpPreset | undefined) => {
    if (app) found.set(`app ${app.slug}`, { kind: "app", app });
    else if (server) found.set(`server ${server.name}`, { kind: "server", server });
    else unknown.push(name);
  };
  for (const name of parsed.data?.apps ?? []) { const app = appNamed(name); add(name, app, app ? undefined : serverNamed(name)); }
  for (const name of parsed.data?.servers ?? []) { const server = serverNamed(name); add(name, server ? undefined : appNamed(name), server); }
  return { found: [...found.values()], unknown };
}
