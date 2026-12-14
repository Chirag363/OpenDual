import { useEffect, useState } from "react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile, type MemoryChange, type SavedFact } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";

export function MemorySection({ api }: { api: DesktopApi }) {
  const [profiles, setProfiles] = useState<CounterpartProfile[]>([]);
  const [id, select] = useState(DEFAULT_COUNTERPART_ID);
  const [facts, setFacts] = useState<SavedFact[]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [confirm, setConfirm] = useState<string>();

  useEffect(() => {
    let active = true;
    void Promise.all([api.counterparts(), api.facts(id)]).then(([items, saved]) => {
      if (!active) return;
      setProfiles(items);
      setFacts(saved);
    }).catch(() => { if (active) setProblem("Could not load saved facts. Reopen Memory to retry."); });
    return () => { active = false; };
  }, [api, id]);

  async function change(input: MemoryChange) {
    setBusy(true);
    setProblem("");
    setConfirm(undefined);
    try {
      setFacts(await api.changeFact(id, input));
    } catch {
      setProblem("Could not confirm the change. Reopen Memory to refresh.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <fieldset disabled={busy}>
      <legend>Saved facts</legend>
      <p className="settings-note">Sharing lets another counterpart recall a fact. Forgetting removes it from saved memory for everyone. Past conversations keep their history.</p>
      <select aria-label="Counterpart" value={id} onChange={(event) => {
        setFacts(undefined);
        setProblem("");
        setConfirm(undefined);
        select(event.target.value);
      }}>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profile.role}</option>)}
      </select>
      {problem && <p role="alert" className="inline-error">{problem}</p>}
      {!facts && !problem && <p role="status">Loading…</p>}
      {facts?.length === 0 && <p className="settings-note">No saved facts yet.</p>}
    </fieldset>
    {facts?.map((fact) => <fieldset key={fact.id} disabled={busy}>
      <legend style={{ overflowWrap: "anywhere" }}>{fact.text}</legend>
      {fact.owner !== id
        ? <p className="settings-note">Shared by {profiles.find((profile) => profile.id === fact.owner)?.name}</p>
        : <>
          <p className="settings-note">{fact.recipients.length ? "Shared with selected counterparts" : "Private"}</p>
          {profiles.filter((profile) => profile.id !== id).map((profile) => {
            const shared = fact.recipients.includes(profile.id);
            return <label key={profile.id} style={{ display: "block" }}>
              <input type="checkbox" checked={shared} disabled={!shared && profile.status === "archived"}
                onChange={() => void change({ action: shared ? "revoke" : "share", recipient: profile.id, factId: fact.id })} />
              Share with {profile.name} · {profile.role}
            </label>;
          })}
          {confirm === fact.id ? <>
            <button type="button" className="quiet-button" onClick={() => setConfirm(undefined)}>Cancel</button>
            <button type="button" className="button button-line" onClick={() => void change({ action: "forget", factId: fact.id })}>Forget for everyone</button>
          </> : <button type="button" className="quiet-button" onClick={() => setConfirm(fact.id)}>Forget</button>}
        </>}
    </fieldset>)}
  </>;
}
