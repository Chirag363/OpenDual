import { useEffect, useState } from "react";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile, type MemoryChange, type SavedFact } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { SkeletonRows } from "./skeleton.tsx";

/** One saved fact row in Settings → Memory. Learned facts forget in a single click. */
export function FactItem({ fact, scopeId, profiles, busy, confirm, setConfirm, change }: {
  fact: SavedFact;
  scopeId: string;
  profiles: readonly CounterpartProfile[];
  busy: boolean;
  confirm?: string;
  setConfirm: (id: string | undefined) => void;
  change: (input: MemoryChange) => void;
}) {
  const learned = fact.source === "learned";
  return <fieldset disabled={busy}>
    <legend style={{ overflowWrap: "anywhere" }}>
      {fact.text}{" "}
      {learned && <span className="action-tag">Learned</span>}
      {fact.pinned && <>{" "}<span className="action-tag">Pinned</span></>}
    </legend>
    {fact.owner !== scopeId
      ? <p className="settings-note">Shared by {profiles.find((profile) => profile.id === fact.owner)?.name}</p>
      : <>
        <p className="settings-note">{fact.recipients.length ? "Shared with selected counterparts" : "Private"}</p>
        {profiles.filter((profile) => profile.id !== scopeId).map((profile) => {
          const shared = fact.recipients.includes(profile.id);
          return <label key={profile.id} style={{ display: "block" }}>
            <input type="checkbox" checked={shared} disabled={!shared && profile.status === "archived"}
              onChange={() => change({ action: shared ? "revoke" : "share", recipient: profile.id, factId: fact.id })} />
            Share with {profile.name} · {profile.role}
          </label>;
        })}
        <button type="button" className="quiet-button" onClick={() => change({ action: fact.pinned ? "unpin" : "pin", factId: fact.id })}>
          {fact.pinned ? "Unpin" : "Pin"}
        </button>
        {learned ? (
          <button type="button" className="quiet-button" aria-label={`Forget learned fact: ${fact.text}`}
            onClick={() => change({ action: "forget", factId: fact.id })}>Forget</button>
        ) : confirm === fact.id ? <>
          <button type="button" className="quiet-button" onClick={() => setConfirm(undefined)}>Cancel</button>
          <button type="button" className="button button-line" onClick={() => change({ action: "forget", factId: fact.id })}>Forget for everyone</button>
        </> : <button type="button" className="quiet-button" onClick={() => setConfirm(fact.id)}>Forget</button>}
      </>}
  </fieldset>;
}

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
      <p className="settings-note">Sharing lets another counterpart recall a fact. Forgetting removes it from saved memory for everyone, and learned facts will not be saved again. Past conversations keep their history.</p>
      <select aria-label="Counterpart" value={id} onChange={(event) => {
        setFacts(undefined);
        setProblem("");
        setConfirm(undefined);
        select(event.target.value);
      }}>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profile.role}</option>)}
      </select>
      {problem && <p role="alert" className="inline-error">{problem}</p>}
      {!facts && !problem && <SkeletonRows rows={3} label="Loading saved facts" />}
      {facts?.length === 0 && <p className="settings-note">No saved facts yet.</p>}
    </fieldset>
    {facts?.map((fact) => <FactItem key={fact.id} fact={fact} scopeId={id} profiles={profiles} busy={busy}
      confirm={confirm} setConfirm={setConfirm} change={(input) => void change(input)} />)}
  </>;
}
