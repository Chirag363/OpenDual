import { useEffect, useState, type FormEvent } from "react";
import type { ConnectResult, DesktopApi, RemoteState } from "../shared/bridge.ts";

const message = (error: unknown, fallback: string) => error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")
  : fallback;

type SignIn = "usual" | "file" | "own";
const signIns: { id: SignIn; label: string }[] = [
  { id: "usual", label: "My SSH setup" }, { id: "file", label: "A key file" }, { id: "own", label: "A new key" },
];

/** What the owner runs on the server so it accepts this app's key. */
export const addKeyCommand = (publicKey: string) =>
  `mkdir -p ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`;

/** Add the computers OpenDual runs on besides this one (the VPS install), reached over SSH. Switch from the sidebar. */
export function RemoteSection({ api }: { api: DesktopApi }) {
  const [state, setState] = useState<RemoteState>();
  const [form, setForm] = useState({ name: "", target: "", port: "", token: "" });
  const [signIn, setSignIn] = useState<SignIn>("usual");
  const [keyFile, setKeyFile] = useState("");
  const [own, setOwn] = useState<{ keyFile: string; publicKey: string }>();
  const [copied, setCopied] = useState(false);
  /** The fingerprint of a server SSH has not seen, until the owner accepts it or changes the form. */
  const [unknownKey, setUnknownKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    void api.remote().then((value) => { if (current) setState(value); }, (error: unknown) => { if (current) setProblem(message(error, "Could not read your servers.")); });
    return () => { current = false; };
  }, [api]);

  async function act(change: () => Promise<ConnectResult>, fallback: string) {
    setBusy(true);
    setProblem("");
    try {
      const next = await change();
      setUnknownKey(next.unknownKey ?? "");
      if (next.unknownKey) setBusy(false);
      else setState(next); // the window reloads a moment later, onto the other host's chats
    } catch (error) {
      setProblem(message(error, fallback));
      setBusy(false);
    }
  }

  function edit(change: Partial<typeof form>) {
    setForm({ ...form, ...change });
    setUnknownKey("");
  }

  const key = signIn === "file" ? keyFile : signIn === "own" ? own?.keyFile ?? "" : "";

  function connect(event: FormEvent) {
    event.preventDefault();
    if (signIn !== "usual" && !key) { setProblem("Choose a key file first."); return; }
    void act(() => api.connectRemote({
      name: form.name, target: form.target,
      ...(form.token && { token: form.token }), ...(form.port && { port: Number(form.port) }),
      ...(key && { keyFile: key }), ...(unknownKey && { trust: unknownKey }),
    }), "Could not connect.");
  }

  async function choose(next: SignIn) {
    setSignIn(next);
    setUnknownKey("");
    setProblem("");
    if (next === "own" && !own) await api.ownSshKey().then(setOwn, (error: unknown) => setProblem(message(error, "Could not make a key.")));
  }

  return (
    <fieldset disabled={busy}>
      <legend>Servers</legend>
      <p className="settings-note">Use an OpenDual that already runs on your own server. It keeps its own chats, memory, keys and apps, and is reached over SSH, so OpenDual itself is not exposed to the internet.</p>
      {state && state.servers.length > 0 && <ul className="device-list">
        {state.servers.map((server) => <li key={server.id} className={state.active === server.id ? "connected" : undefined}>
          <span><span className="server-name">{server.name}</span><small className="mono-meta">{server.target}{server.port ? `:${server.port}` : ""}{state.active === server.id ? " · in use" : ""}</small></span>
          {state.active !== server.id && <button type="button" className="quiet-button" onClick={() => void act(() => api.switchComputer(server.id), "Could not switch.")}>Use</button>}
          <button type="button" className="quiet-button" onClick={() => void act(() => api.removeRemote(server.id), "Could not remove the server.")}>Remove</button>
        </li>)}
      </ul>}
      {state?.active && <button type="button" className="button button-line" onClick={() => void act(() => api.switchComputer(null), "Could not switch.")}>Use this computer instead</button>}
      <h4 className="apps-heading">Add a server</h4>
      <form className="mcp-form" onSubmit={connect}>
        <div className="settings-grid">
          <label>Name<input required maxLength={60} placeholder="My VPS" value={form.name} onChange={(event) => edit({ name: event.target.value })} /></label>
          <label>SSH address<input required maxLength={121} placeholder="my-vps or me@203.0.113.7" value={form.target} onChange={(event) => edit({ target: event.target.value })} /></label>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Sign in with">
          {signIns.map(({ id, label }) => <label key={id}><input type="radio" name="ssh-sign-in" checked={signIn === id} onChange={() => void choose(id)} />{label}</label>)}
        </div>
        {signIn === "usual" && <p className="settings-note">Uses the keys and names already set up for SSH on this computer.</p>}
        {signIn === "file" && <div className="mcp-actions">
          <span className="mono-meta">{keyFile || "No key chosen"}</span>
          <button type="button" className="button button-line" onClick={() => void api.chooseSshKey().then((path) => { if (path) { setKeyFile(path); setUnknownKey(""); setProblem(""); } },
            (error: unknown) => setProblem(message(error, "Could not read that file.")))}>Choose key file</button>
        </div>}
        {signIn === "own" && own && <>
          <p className="settings-note">OpenDual made a key on this computer. Run this once on the server, for example in your hosting provider's web console, then connect:</p>
          <pre className="mono-meta" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{addKeyCommand(own.publicKey)}</pre>
          <div className="mcp-actions"><button type="button" className="button button-line"
            onClick={() => void api.copyMessage(addKeyCommand(own.publicKey)).then(() => setCopied(true), () => setProblem("Could not copy the command."))}>{copied ? "Copied" : "Copy command"}</button></div>
        </>}
        {/* A field the form refuses must be in view, or Connect would seem to do nothing. */}
        <details className="form-more" onInvalidCapture={(event) => { event.currentTarget.open = true; }}>
          <summary>Port and token</summary>
          <div className="settings-grid">
            <label>Port (optional)<input type="number" min={1} max={65535} placeholder="22" value={form.port} onChange={(event) => edit({ port: event.target.value })} /></label>
            <label>Host token (optional)<input type="password" autoComplete="off" maxLength={43} placeholder="Read from the server" value={form.token}
              onChange={(event) => edit({ token: event.target.value })} /></label>
          </div>
          <p className="settings-note">Left empty, the token is read from the server with sudo.</p>
        </details>
        {unknownKey && <div role="alert">
          <p className="settings-note">This computer has not connected to {form.target} before. If you can, check that the server's key is:</p>
          <p className="mono-meta" style={{ overflowWrap: "anywhere" }}>{unknownKey}</p>
        </div>}
        <div className="mcp-actions">
          {unknownKey && <button type="button" className="quiet-button" onClick={() => setUnknownKey("")}>Cancel</button>}
          <button type="submit" className="button button-primary">{busy ? "Connecting" : unknownKey ? "Trust and connect" : "Connect"}</button>
        </div>
      </form>
      {!!state?.servers.length && <p className="settings-note">Switch at the bottom of the sidebar. While you use a server, Settings shows and changes the server's.</p>}
      {problem && <p className="inline-error" role="alert">{problem}</p>}
    </fieldset>
  );
}
