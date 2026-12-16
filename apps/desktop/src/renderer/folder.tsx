import { useState } from "react";
import { FolderOpen } from "lucide-react";
import type { DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";

const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** The one folder OpenDual's file tools work in, and the button that changes it. */
export function FolderPicker({ api, folder, changed, disabled }: {
  api: DesktopApi; folder: FolderStatus | undefined; changed: (folder: FolderStatus) => void; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function choose() {
    setBusy(true);
    setProblem("");
    try {
      const next = await api.chooseFolder();
      if (next) changed(next);
    } catch (error) {
      setProblem(errorText(error, "Could not use that folder."));
    } finally {
      setBusy(false);
    }
  }
  const own = !folder?.path || folder.own;
  return <>
    <div className="folder-picker">
      <span className="app-icon"><FolderOpen aria-hidden="true" /></span>
      <span className="app-text">
        <strong>{!folder ? "Loading…" : own ? "OpenDual's own folder" : nameOf(folder.path!)}</strong>
        <small title={folder?.path ?? undefined}>{!folder ? "" : own ? "Empty until something is saved there" : folder.path}</small>
      </span>
      <button type="button" className="button button-line" disabled={disabled || busy || !folder} onClick={() => void choose()}>
        {busy ? "Opening…" : own ? "Choose a folder" : "Change"}</button>
    </div>
    {folder?.unavailable && <p className="inline-error">{folder.unavailable} can't be opened, so OpenDual is using its own folder. Reconnect the drive and restart OpenDual, or choose another folder.</p>}
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </>;
}
