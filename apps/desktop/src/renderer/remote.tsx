import { useEffect, useState, type FormEvent } from "react";
import type { DesktopApi, RemoteState } from "../shared/bridge.ts";

const message = (error: unknown, fallback: string) => error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")
  : fallback;

/** Use OpenDual running on a server (the VPS install) from this app, over SSH. */
export function RemoteSection({ api }: { api: DesktopApi }) {
  const [state, setState] = useState<RemoteState>();
  const [form, setForm] = useState({ name: "", target: "", token: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    void api.remote().then((value) => { if (current) setState(value); }, (error: unknown) => { if (current) setProblem(message(error, "Could not read the server setting.")); });
    return () => { current = false; };
  }, [api]);

  async function act(change: () => Promise<RemoteState>, fallback: string) {
    setBusy(true);
    setProblem("");
    try {
      setState(await change()); // the window reloads a moment later, onto the other host's chats
    } catch (error) {
      setProblem(message(error, fallback));
      setBusy(false);
    }
  }

  function connect(event: FormEvent) {
    event.preventDefault();
    void act(() => api.connectRemote({ name: form.name, target: form.target, ...(form.token ? { token: form.token } : {}) }), "Could not connect.");
  }

  return (
    <fieldset disabled={busy}>
      <legend>Server</legend>
      {state?.connected ? <>
        <p className="key-state" role="status"><span className="dot dot-green" aria-hidden="true" />Using {state.name} <small className="mono-meta">{state.target}</small></p>
        <p className="settings-note">Chats, routines, memory and models all live on the server. Keys, apps, MCP servers and the project folder are set there with <code>sudo opendual setup</code>.</p>
        <button type="button" className="button button-line" onClick={() => void act(() => api.disconnectRemote(), "Could not disconnect.")}>Use this computer instead</button>
      </> : <>
        <p className="settings-note">Use OpenDual running on your own server instead of this computer. This app opens an SSH tunnel to it, so nothing is exposed to the internet.</p>
        <form className="mcp-form" onSubmit={connect}>
          <div className="settings-grid">
            <label>Name<input required maxLength={60} placeholder="My VPS" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <label>SSH address<input required maxLength={121} placeholder="my-vps or me@203.0.113.7" value={form.target} onChange={(event) => setForm({ ...form, target: event.target.value })} /></label>
          </div>
          <label className="mcp-token">Host token (optional)
            <input type="password" autoComplete="off" maxLength={43} placeholder="Left empty, it is read from the server with sudo" value={form.token}
              onChange={(event) => setForm({ ...form, token: event.target.value })} />
          </label>
          <div className="mcp-actions"><button type="submit" className="button button-primary">{busy ? "Connecting" : "Connect"}</button></div>
        </form>
        <p className="settings-note">Sign in with an SSH key (ssh-agent or your SSH config), and connect once in a terminal first so the server's host key is trusted. If sudo asks for a password there, paste the token from <code>sudo cat /var/lib/opendual/host/host-token</code>.</p>
      </>}
      {problem && <p className="inline-error" role="alert">{problem}</p>}
    </fieldset>
  );
}
