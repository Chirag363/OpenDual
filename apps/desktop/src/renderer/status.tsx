import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_COUNTERPART_ID, type PromptPreview, type Settings } from "@opendual/protocol";
import type { AppsState, DesktopApi, HostStatus, PhoneState } from "../shared/bridge.ts";
import { appAccountName, appName } from "./app-name.ts";
import { needsSignIn, useAppSignIn } from "./app-sign-in.ts";
import { ChatGptConnection, useChatGpt } from "./chatgpt.tsx";
import { checkConnection, errorText, presetOf, type Check } from "../shared/model-setup.ts";

/** Why OpenDual is off, said once: some reasons already begin that way. */
export const notRunning = (error = "unknown error") => error.startsWith("OpenDual ") ? error : `OpenDual is not running: ${error}`;

const WAITING = "Can be checked once OpenDual runs";

/** How the host, the model, connected apps and the phone are doing, with a way to retry each. */
export function StatusSection({ api, server }: { api: DesktopApi; server?: string }) {
  const [host, setHost] = useState<HostStatus>();
  const [settings, setSettings] = useState<Settings>();
  const [check, setCheck] = useState<Check & { testing?: boolean }>();
  const [apps, setApps] = useState<AppsState>();
  const [appsProblem, setAppsProblem] = useState("");
  const [phone, setPhone] = useState<PhoneState>();
  const [phoneProblem, setPhoneProblem] = useState("");
  const [report, setReport] = useState<{ text: string; copied: boolean }>();
  const [prompt, setPrompt] = useState<PromptPreview>();
  const signIn = useAppSignIn(api, setApps);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [refresh, again] = useState(0);

  useEffect(() => {
    let current = true;
    const keep = <T,>(set: (value: T) => void) => (value: T) => { if (current) set(value); };
    setCheck(undefined);
    void api.status().then((status) => {
      if (!current) return;
      setHost(status);
      if (!status.running) { setSettings(undefined); return; }
      void api.settings().then(keep(setSettings), () => {});
    }, (error: unknown) => {
      if (!current) return;
      setHost({ running: false, dataFolder: "", error: errorText(error, "It could not be reached.") });
      setSettings(undefined);
    });
    setAppsProblem("");
    void api.apps().then(keep(setApps), (error: unknown) => { if (current) setAppsProblem(errorText(error, "Could not check your apps.")); });
    setPhoneProblem("");
    void api.phone().then(keep(setPhone), (error: unknown) => { if (current) setPhoneProblem(errorText(error, "Could not be checked.")); });
    return () => { current = false; };
  }, [api, refresh]);
  // The chat behind this window connecting again means OpenDual is back.
  useEffect(() => api.onStatus(({ state }) => { if (state === "live") again((count) => count + 1); }), [api]);

  async function act(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setProblem("");
    try {
      await action();
    } catch (error) {
      setProblem(errorText(error, "That did not work."));
    } finally {
      setBusy("");
    }
  }

  async function test(current: Settings) {
    setCheck({ ok: false, text: "Testing…", testing: true });
    const outcome = await api.models(current.provider, current.baseUrl).then((models) => ({ models }),
      (error: unknown) => ({ error: errorText(error, "Could not reach the provider.") }));
    setCheck(checkConnection(current, outcome));
  }

  const chatGpt = useChatGpt(api, settings?.provider === "codex");
  const row = (key: string, name: string, state: string, good: boolean | undefined, action?: ReactNode) => <li key={key}>
    <span className={`dot ${good ? "dot-green" : good === undefined ? "dot-quiet" : ""}`} aria-hidden="true" />
    <span className="app-text"><strong>{name}</strong><small title={state}>{state}</small></span>{action}
  </li>;
  const paired = phone?.devices.filter(({ status }) => status === "paired").length ?? 0;
  const signedOut = apps?.connections.some(needsSignIn);
  return <>
    <fieldset>
      <legend>Status</legend>
      <ul className="status-list">
        {row("host", "OpenDual", !host ? "Checking" : host.running ? `Running on ${server ?? "this computer"}${host.version ? `, version ${host.version}` : ""}` : "Not running", host?.running,
          <button type="button" className="button button-line" disabled={Boolean(busy)}
            onClick={() => void act("restart", async () => { setHost(await api.restartHost()); again((count) => count + 1); })}>
            {busy === "restart" ? "Restarting" : "Restart"}</button>)}
        {row("model", "Model", !settings ? host?.running === false ? WAITING : "Checking"
          : `${presetOf(settings).name.replace("this computer", server ?? "this computer")}, ${settings.model === "default" && settings.provider === "codex" ? "automatic model" : settings.model}`,
          settings?.provider === "codex" ? chatGpt.status && Boolean(chatGpt.status.signedIn) : check && !check.testing ? check.ok : undefined,
          settings && settings.provider !== "codex" && <button type="button" className="button button-line" disabled={check?.testing} onClick={() => void test(settings)}>Test connection</button>)}
        {row("phone", "Phone", phoneProblem ? host?.running === false ? WAITING : phoneProblem : !phone ? "Checking" : !phone.enabled ? "Off"
          : `${paired} paired, ${phone.running ? `on at ${phone.urls.map((url) => url.replace("http://", "")).join(", ") || "no network address yet"}` : "not listening"}`,
          !phoneProblem && phone?.enabled ? phone.running : undefined)}
        {!apps?.connections.length && row("apps", "Apps", appsProblem || (!apps ? "Checking" : apps.error ? "Could not be checked" : apps.key.source === "missing" ? "Not set up yet. Turn them on under Apps" : "None connected"),
          appsProblem || apps?.error ? false : undefined)}
        {apps?.connections.map((connection) => row(connection.id, appAccountName(connection, apps.connections),
          connection.status === "ACTIVE" ? "Connected" : needsSignIn(connection) ? "Sign-in expired" : "Sign-in not finished", connection.status === "ACTIVE",
          needsSignIn(connection) && <button type="button" className="button button-line" disabled={Boolean(busy || signIn.waiting || signIn.starting || signIn.changing(connection.app))}
            onClick={() => void signIn.start(connection.app, connection.id)}>Reconnect</button>))}
      </ul>
      {host && !host.running && <p className="inline-error" role="alert">{notRunning(host.error)}</p>}
      {check && <p role="status" className={check.ok || check.testing ? "key-state" : "inline-error"}>{check.text}{check.next && <><br />{check.next}</>}</p>}
      {settings?.provider === "codex" && <ChatGptConnection api={api} chatGpt={chatGpt} server={server} />}
      {phone?.error && <p className="inline-error">{phone.error}</p>}
      {apps?.error && host?.running !== false && <p className="inline-error">{apps.error}</p>}
      {signIn.problem && <p className="inline-error" role="alert">{signIn.problem}</p>}
      {(signIn.waiting || signIn.done) && <p className="key-state" role="status">{signIn.waiting ? `Finish signing in to ${appName(signIn.waiting)} in your browser.` : signIn.done!.text}</p>}
      {problem && <p className="inline-error" role="alert">{problem}</p>}
      <p className="settings-note">Restarting stops work in progress.{signedOut && " Reconnect with the same account, and the bots and automations that used it carry on."}</p>
    </fieldset>
    <fieldset>
      <legend>Your data</legend>
      <p className="settings-note">{server ? `Chats, memory and settings shown here are kept on ${server}.`
        : "Chats, memory and settings are in one folder on this computer. Updating or uninstalling OpenDual keeps it."}</p>
      {!server && <div className="status-actions"><button type="button" className="button button-line" onClick={() => void act("folder", () => api.openDataFolder())}>Open data folder</button></div>}
    </fieldset>
    <fieldset>
      <legend>What your Dual reads</legend>
      <p className="settings-note">The exact instructions your Dual gets before every chat, for when an answer seems off</p>
      <div className="status-actions">
        <button type="button" className="button button-line" disabled={Boolean(busy) || host?.running === false}
          onClick={() => void act("prompt", async () => setPrompt(await api.prompt(DEFAULT_COUNTERPART_ID)))}>
          {prompt ? "Refresh" : "Show instructions"}</button>
      </div>
      {prompt && prompt.map((section) => <details key={section.id}>
        <summary>{section.label} · {section.chars.toLocaleString()} characters</summary>
        <pre className="status-report">{section.text}</pre>
      </details>)}
    </fieldset>
    <fieldset>
      <legend>Report a problem</legend>
      <p className="settings-note">Copies versions and settings for a bug report. Keys, messages, notes, memory and account names are left out.</p>
      <div className="status-actions">
        <button type="button" className="button button-line" disabled={Boolean(busy)}
          onClick={() => void act("report", async () => setReport(await api.copyDiagnostics()))}>Copy diagnostics</button>
        <button type="button" className="quiet-button" onClick={() => again((count) => count + 1)}>Check again</button>
      </div>
      {report && <><p className="key-state" role="status">{report.copied ? "Copied. Paste it into your bug report." : "Your browser did not allow copying. Select the text below and copy it into your bug report."}</p>
        <pre className="status-report">{report.text}</pre></>}
    </fieldset>
  </>;
}
