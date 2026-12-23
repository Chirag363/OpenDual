import { useEffect, useId, useState } from "react";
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
  const own = fact.owner === scopeId;
  const [sharing, setSharing] = useState(false);
  const nameOf = (id: string) => profiles.find((profile) => profile.id === id)?.name ?? "another bot";
  const others = profiles.filter((profile) => profile.id !== scopeId && (profile.status !== "archived" || fact.recipients.includes(profile.id)));
  const text = useId();
  return <li className="fact-row">
    <p id={text}>{fact.text}</p>
    <div className="fact-meta" role="group" aria-labelledby={text}>
      <small>{learned && <><span>Learned</span> · </>}{fact.pinned && <><span>Pinned</span> · </>}
        {!own ? `Shared by ${nameOf(fact.owner)}` : fact.recipients.length ? `Shared with ${fact.recipients.map(nameOf).join(", ")}` : "Private"}</small>
      {own && <>
        {others.length > 0 && <button type="button" className="quiet-button" aria-expanded={sharing} disabled={busy} onClick={() => setSharing(!sharing)}>Share</button>}
        <button type="button" className="quiet-button" disabled={busy} onClick={() => change({ action: fact.pinned ? "unpin" : "pin", factId: fact.id })}>
          {fact.pinned ? "Unpin" : "Pin"}
        </button>
        {confirm === fact.id && !learned ? <>
          <button type="button" className="quiet-button" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</button>
          <button type="button" className="button button-line" disabled={busy} onClick={() => change({ action: "forget", factId: fact.id })}>Forget for everyone</button>
        </> : <button type="button" className="quiet-button" disabled={busy} aria-label={learned ? `Forget learned fact: ${fact.text}` : undefined}
          onClick={() => { if (learned) change({ action: "forget", factId: fact.id }); else setConfirm(fact.id); }}>Forget</button>}
      </>}
    </div>
    {own && sharing && <div className="fact-share">{others.map((profile) => {
      const shared = fact.recipients.includes(profile.id);
      return <label key={profile.id} className="switch-row">
        <span>{profile.name}<small>{profile.role}</small></span>
        <input type="checkbox" role="switch" className="switch" aria-label={`Share with ${profile.name}`} checked={shared} disabled={busy}
          onChange={() => change({ action: shared ? "revoke" : "share", recipient: profile.id, factId: fact.id })} />
      </label>;
    })}</div>}
  </li>;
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

  return <fieldset disabled={busy}>
    <legend>Memory</legend>
    <div className="memory-of">
      <p className="settings-note">What each bot remembers. A fact stays private until you share it.</p>
      <select aria-label="Whose memory" value={id} onChange={(event) => {
        setFacts(undefined);
        setProblem("");
        setConfirm(undefined);
        select(event.target.value);
      }}>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select>
    </div>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    {!facts && !problem && <SkeletonRows rows={3} label="Loading saved facts" />}
    {facts?.length === 0 && <p className="key-state">Nothing saved yet. Ask in a chat to remember something.</p>}
    {!!facts?.length && <>
      <ul className="connected-list">{facts.map((fact) => <FactItem key={fact.id} fact={fact} scopeId={id} profiles={profiles} busy={busy}
        confirm={confirm} setConfirm={setConfirm} change={(input) => void change(input)} />)}</ul>
      <p className="settings-note">Forgetting removes a fact for every bot, and a learned one is not saved again. Past chats keep their history.</p>
    </>}
  </fieldset>;
}
