import {
  approvalDecisionSchema, approvalsSchema, conversationSchema, conversationsSchema,
  auditSchema, promptPreviewSchema, createGrantSchema, cursorSchema, spendingSchema, evalRunsSchema, standingGrantsSchema,
  createAppRoutineSchema, appRoutinesSchema, createRoutineSchema, routineSchema, routineEnabledSchema, updateRoutineSchema, routineOverviewSchema,
  inboxSchema, counterpartProfileSchema, counterpartProfilesSchema, counterpartTemplatesSchema, counterpartChoiceSchema, createCounterpartSchema, updateCounterpartSchema,
  abilitiesSchema, memoryChangeSchema, ownerProfileSchema, savedFactsSchema, updateConversationSchema, usageSchema,
  codexSignInSchema, codexStatusSchema, createConversationSchema, evalCaseSchema, idSchema, keyKinds, messagesSchema, modelsRequestSchema, modelsSchema,
  runsSchema, chatMessageSchema, settingsSchema, workspaceStatusSchema, type WorkspaceStatus,
} from "@opendual/protocol";
import type { Presence } from "@opendual/protocol/presence";
import { DEFAULT_OPENAI_BASE_URL } from "@opendual/core/providers/openai";
import { connectApp, disconnectApp, listAppTools, listConnections, searchApps } from "@opendual/tools/apps";
import { z } from "zod";
import { realpathSync } from "node:fs";
import type { AppsState, AppToolSetting, FolderStatus } from "../shared/bridge.ts";
import { isOpenAiPage, webLink } from "../shared/web-link.ts";
import type { Credentials } from "./credentials.ts";
import { addServer, appToolClasses, isInside, listServers, removeServer, setAppToolClass, setWorkspaceFolder, usableFolder } from "./tools-config.ts";
import { RemoteHost, remoteInputSchema } from "./remote.ts";
import type { Supervisor } from "./supervisor.ts";

const secretSchema = z.string().trim().min(1).max(4096).regex(/^\S+$/).nullable();
const kindSchema = z.enum(keyKinds);
/** The origin an OpenAI-compatible key belongs to: the server URL in Settings, or OpenAI's. */
const originOf = (baseUrl: unknown) => new URL(settingsSchema.shape.baseUrl.parse(baseUrl ?? undefined) ?? DEFAULT_OPENAI_BASE_URL).origin;

/** The desktop app is an owner presence: it shows replies and answers approvals. */
export const desktopPresence: Presence = { kind: "desktop", name: "Desktop", can: ["text", "owner"] };

export function hostService(supervisor: Supervisor, credentials: Credentials, openExternal: (url: string) => Promise<void>) {
  let pendingUpdate: Promise<unknown> = Promise.resolve();
  function updateHost<T>(change: () => T | Promise<T>): Promise<T> {
    // These settings live in this computer's own host; a restart would not carry them to the server.
    if (supervisor.remote) return Promise.reject(new Error(`This is set on ${supervisor.remote.name}, not here. On the server, run: sudo opendual setup`));
    const update = pendingUpdate.then(async () => {
      const result = await change();
      await supervisor.restart();
      return result;
    });
    pendingUpdate = update.catch(() => {});
    return update;
  }
  const folderStatus = (status: WorkspaceStatus): FolderStatus =>
    ({ ...status, own: status.path !== null && isInside(realpathSync.native(supervisor.dataDirectory), status.path) });
  const workspace = async () => folderStatus(await (await supervisor.client()).request("/v1/workspace", workspaceStatusSchema));
  const composioKey = async () => {
    const { key, error } = await credentials.composio();
    if (!key) throw new Error(error ?? "Add your Composio key first.");
    return key;
  };
  const apps = async (): Promise<AppsState> => {
    const { state, key, error } = await credentials.composio();
    if (!key) return { key: state, connections: [], error };
    try {
      return { key: state, connections: await listConnections(key) };
    } catch (error) {
      return { key: state, connections: [], error: error instanceof Error ? error.message : "Could not reach Composio." };
    }
  };
  return {
    remote: () => supervisor.servers,
    async connectRemote(input: unknown) {
      const { name, target, token } = remoteInputSchema.parse(input);
      const saved = token ?? await RemoteHost.fetchToken(target);
      await supervisor.useRemote((remote) => remote.add({ name, target, token: saved }));
      return supervisor.servers;
    },
    /** A saved server by id, or null for this computer. */
    async switchComputer(id: unknown) {
      const next = z.string().min(1).max(100).nullable().parse(id);
      await supervisor.useRemote((remote) => remote.use(next));
      return supervisor.servers;
    },
    async removeRemote(id: unknown) {
      const gone = z.string().min(1).max(100).parse(id);
      await supervisor.useRemote((remote) => remote.remove(gone));
      return supervisor.servers;
    },
    async list(counterpartId?: unknown) {
      const query = counterpartId === undefined ? "" : `?counterpartId=${idSchema.parse(counterpartId)}`;
      return (await supervisor.client()).request(`/v1/conversations${query}`, conversationsSchema);
    },
    async appRoutines() {
      return (await supervisor.client()).request("/v1/app-routines", appRoutinesSchema);
    },
    async createAppRoutine(input: unknown) {
      return (await supervisor.client()).request("/v1/app-routines", appRoutinesSchema, createAppRoutineSchema.parse(input));
    },
    async enableAppRoutine(id: unknown, enabled: unknown) {
      return (await supervisor.client()).request(`/v1/app-routines/${idSchema.parse(id)}`, appRoutinesSchema,
        routineEnabledSchema.parse({ enabled }), "PUT");
    },
    async routines() {
      return (await supervisor.client()).request("/v1/routines", routineOverviewSchema);
    },
    async schedule(id: unknown, input: unknown) {
      const routine = createRoutineSchema.parse(input);
      return (await supervisor.client()).request(`/v1/conversations/${idSchema.parse(id)}/routines`, routineSchema,
        routine.saves ? routine : { ...routine, draftOnly: true });
    },
    async enableRoutine(id: unknown, enabled: unknown) {
      return (await supervisor.client()).request(`/v1/routines/${idSchema.parse(id)}`, routineSchema,
        routineEnabledSchema.parse({ enabled }), "PUT");
    },
    async updateRoutine(id: unknown, input: unknown) {
      return (await supervisor.client()).request(`/v1/routines/${idSchema.parse(id)}`, routineSchema,
        updateRoutineSchema.parse(input), "PUT");
    },
    async runRoutine(id: unknown) {
      return (await supervisor.client()).request(`/v1/routines/${idSchema.parse(id)}/run`, routineSchema, {}, "POST");
    },
    async deleteRoutine(id: unknown) {
      return (await supervisor.client()).request(`/v1/routines/${idSchema.parse(id)}`, routineSchema, undefined, "DELETE");
    },
    async inbox() {
      return (await supervisor.client()).request("/v1/inbox", inboxSchema);
    },
    async create(title: unknown, counterpartId?: unknown) {
      return (await supervisor.client()).request("/v1/conversations", conversationSchema, createConversationSchema.parse({ title, counterpartId }));
    },
    async conversation(id: unknown) {
      const base = `/v1/conversations/${idSchema.parse(id)}`;
      const client = await supervisor.client();
      const [messages, runs, approvals] = await Promise.all([
        client.request(base + "/messages", messagesSchema),
        client.request(base + "/runs", runsSchema),
        client.request(base + "/approvals", approvalsSchema),
      ]);
      return { messages, runs, approvals };
    },
    /** The owner's message, with whatever they attached. The text may be empty when something is attached. */
    async send(id: unknown, text: unknown, attachments?: unknown) {
      const message = chatMessageSchema.parse({ text, attachments: attachments ?? [] });
      const event = { type: "owner.message", conversationId: idSchema.parse(id), ...message } as const;
      return (await supervisor.client()).send(desktopPresence, event);
    },
    async stop(id: unknown) {
      return (await supervisor.client()).send(desktopPresence, { type: "run.stop", runId: idSchema.parse(id) });
    },
    async decide(id: unknown, decision: unknown, choice?: unknown) {
      const event = { type: "approval.answer", approvalId: idSchema.parse(id), ...approvalDecisionSchema.parse({ decision }),
        ...(choice !== undefined && { counterpart: counterpartChoiceSchema.parse(choice) }) } as const;
      return (await supervisor.client()).send(desktopPresence, event);
    },
    async settings() {
      return (await supervisor.client()).request("/v1/settings", settingsSchema);
    },
    async counterparts() {
      return (await supervisor.client()).request("/v1/counterparts", counterpartProfilesSchema);
    },
    async templates() {
      return (await supervisor.client()).request("/v1/counterpart-templates", counterpartTemplatesSchema);
    },
    async createCounterpart(input: unknown) {
      return (await supervisor.client()).request("/v1/counterparts", counterpartProfileSchema, createCounterpartSchema.parse(input), "POST");
    },
    async updateCounterpart(id: unknown, changes: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}`, counterpartProfileSchema,
        updateCounterpartSchema.parse(changes), "PUT");
    },
    async abilities() {
      return (await supervisor.client()).request("/v1/abilities", abilitiesSchema);
    },
    async usage(id: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/usage`, usageSchema);
    },
    async standingGrants(id: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/grants`, standingGrantsSchema);
    },
    async allowFolder(id: unknown, input: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/grants`, standingGrantsSchema, createGrantSchema.parse(input));
    },
    async revokeGrant(id: unknown) {
      return (await supervisor.client()).request(`/v1/grants/${idSchema.parse(id)}`, standingGrantsSchema, { revoked: true }, "PUT");
    },
    async audit(id: unknown, before?: unknown) {
      const page = before === undefined ? "" : `?before=${cursorSchema.parse(before)}`;
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/audit${page}`, auditSchema);
    },
    async prompt(id: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/prompt`, promptPreviewSchema);
    },
    async spending() {
      return (await supervisor.client()).request("/v1/spending", spendingSchema);
    },
    async evals() {
      return (await supervisor.client()).request("/v1/evals", evalRunsSchema);
    },
    async reportBadAnswer(runId: unknown) {
      return (await supervisor.client()).request(`/v1/runs/${idSchema.parse(runId)}/eval-case`, evalCaseSchema, {}, "POST");
    },
    async setChatModel(id: unknown, model: unknown) {
      return (await supervisor.client()).request(`/v1/conversations/${idSchema.parse(id)}`, conversationSchema,
        updateConversationSchema.parse({ model }), "PUT");
    },
    async ownerProfile() {
      return (await (await supervisor.client()).request("/v1/owner-profile", ownerProfileSchema)).text;
    },
    async saveOwnerProfile(text: unknown) {
      return (await (await supervisor.client()).request("/v1/owner-profile", ownerProfileSchema, ownerProfileSchema.parse({ text }), "PUT")).text;
    },
    async facts(id: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/memory`, savedFactsSchema);
    },
    async changeFact(id: unknown, change: unknown) {
      return (await supervisor.client()).request(`/v1/counterparts/${idSchema.parse(id)}/memory`,
        savedFactsSchema, memoryChangeSchema.parse(change), "PUT");
    },
    workspace,
    /** Makes `path` the project folder. The host restarts to use it, so nothing may be running. */
    async setFolder(path: string) {
      if ((await workspace()).path === path) return workspace();
      await updateHost(async () => {
        const client = await supervisor.client();
        if ((await client.request("/v1/inbox", inboxSchema)).active.length) {
          throw new Error("OpenDual is still working, or waiting for your answer. Finish or stop that first.");
        }
        const folder = usableFolder(supervisor.dataDirectory, path);
        setWorkspaceFolder(supervisor.dataDirectory, folder);
      });
      return workspace();
    },
    credential(kind: unknown, baseUrl?: unknown) {
      return credentials.info(kindSchema.parse(kind), originOf(baseUrl));
    },
    async models(provider: unknown, baseUrl?: unknown) {
      const body = modelsRequestSchema.parse({ provider, baseUrl: baseUrl ?? undefined });
      return (await (await supervisor.client()).request("/v1/models", modelsSchema, body)).models;
    },
    async codexStatus() {
      return (await supervisor.client()).request("/v1/engines/codex", codexStatusSchema);
    },
    async connectChatGpt() {
      const client = await supervisor.client();
      const { url } = await client.request("/v1/engines/codex/sign-in", codexSignInSchema, undefined, "POST");
      try {
        if (!isOpenAiPage(url)) throw new Error("Codex returned an unexpected sign-in address.");
        await openExternal(url);
      } catch (error) {
        await client.request("/v1/engines/codex/sign-in", codexStatusSchema, undefined, "DELETE");
        throw error;
      }
      return client.request("/v1/engines/codex", codexStatusSchema);
    },
    async cancelChatGpt() {
      return (await supervisor.client()).request("/v1/engines/codex/sign-in", codexStatusSchema, undefined, "DELETE");
    },
    async disconnectChatGpt() {
      return (await supervisor.client()).request("/v1/engines/codex", codexStatusSchema, undefined, "DELETE");
    },
    async saveSettings(input: unknown) {
      const value = settingsSchema.parse(input);
      return (await supervisor.client()).request("/v1/settings", settingsSchema, value, "PUT");
    },
    apps,
    async searchApps(query: unknown) {
      return searchApps(await composioKey(), z.string().max(100).parse(query));
    },
    /** Opens the app's sign-in page in the owner's browser. */
    async connectApp(slug: unknown) {
      const url = webLink(await connectApp(await composioKey(), z.string().parse(slug)));
      if (!url?.startsWith("https://")) throw new Error("Composio returned an unexpected sign-in address.");
      await openExternal(url);
    },
    async disconnectApp(id: unknown) {
      await disconnectApp(await composioKey(), z.string().parse(id));
      return apps();
    },
    /** One connected app's tools, each with the class it runs under. */
    async appTools(app: unknown): Promise<AppToolSetting[]> {
      const key = await composioKey();
      const [tools, chosen] = await Promise.all([listAppTools(key, z.string().parse(app)), appToolClasses(supervisor.dataDirectory)]);
      return tools.map((tool) => Object.hasOwn(chosen, tool.slug)
        ? { ...tool, class: chosen[tool.slug]!, chosen: true }
        : { ...tool, class: tool.readOnly ? "read" : "external", chosen: false });
    },
    /** Sets (or clears, with null) the owner's class for an app tool. The host restarts to use it. */
    async setAppToolClass(slug: unknown, toolClass: unknown) {
      await updateHost(() => setAppToolClass(supervisor.dataDirectory, slug, toolClass));
    },
    /** Saves or removes the Composio key. The host restarts so the Dual gets (or loses) the apps tools. */
    async saveAppsKey(input: unknown) {
      const result = secretSchema.safeParse(input);
      if (!result.success) throw new Error("Use a nonempty key without spaces.");
      if (result.data !== null) await listConnections(result.data); // fails with a clear message for a wrong key
      await updateHost(() => credentials.saveComposio(result.data));
      return apps();
    },
    mcpServers() {
      return listServers(supervisor.dataDirectory);
    },
    /** Saves a server that answered, then restarts the host so the Dual gets its tools. */
    async addMcpServer(input: unknown) {
      const tools = await updateHost(() => addServer(supervisor.dataDirectory, input, credentials));
      return { servers: await listServers(supervisor.dataDirectory), tools };
    },
    async removeMcpServer(name: unknown) {
      await updateHost(() => removeServer(supervisor.dataDirectory, name));
      return listServers(supervisor.dataDirectory);
    },
    async saveKey(kindInput: unknown, input: unknown, baseUrlInput?: unknown) {
      const kind = kindSchema.parse(kindInput);
      // An OpenAI-compatible key is saved for the server shown in Settings, and the host sends it nowhere else.
      const origin = originOf(baseUrlInput);
      // Zod errors for the password field are replaced with a fixed message before IPC sees them.
      const result = secretSchema.safeParse(input);
      if (!result.success) throw new Error("Use a nonempty API key without spaces.");
      await updateHost(() => credentials.save(kind, result.data, origin));
      return credentials.info(kind, origin);
    },
  };
}

export type HostService = ReturnType<typeof hostService>;
