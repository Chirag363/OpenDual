import { useEffect, useState } from "react";
import type { AuditEntry } from "@opendual/protocol";
import { auditNote, auditOrigin, auditTitle } from "@opendual/conversation";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { SkeletonRows } from "./skeleton.tsx";

const PAGE = 50; // the host's page size
const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
interface List { entries: AuditEntry[]; more: boolean }
/** A newer first page over the list on screen: keeps the older pages below it, unless so much happened that they no longer meet. */
export function refresh(shown: List | undefined, page: AuditEntry[]): List {
  const last = page.at(-1)?.seq;
  const meets = last !== undefined && page.length === PAGE && shown?.entries.some(({ seq }) => seq === last);
  return meets ? { entries: [...page, ...shown!.entries.filter(({ seq }) => seq < last)], more: shown!.more } : { entries: page, more: page.length === PAGE };
}

/** Everything a counterpart did beyond reading, in every chat, with what allowed it. */
export function Audit({ api, id, name, working, open }: { api: DesktopApi; id: string; name: string; working: boolean; open: (conversationId: string) => void }) {
  const [list, setList] = useState<List>();
  const { entries, more } = list ?? {};
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Read again when work starts or ends, so a finished request shows up.
  useEffect(() => {
    let current = true;
    void api.audit(id).then((items) => {
      if (!current) return;
      setList((shown) => refresh(shown, items));
      setProblem("");
    }).catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load what it did.")); });
    return () => { current = false; };
  }, [api, id, working]);

  async function older() {
    setBusy(true);
    try {
      const last = entries!.at(-1)!.seq;
      const items = await api.audit(id, last);
      // Ignored if the list changed underneath, so no entries go missing in between.
      setList((shown) => shown?.entries.at(-1)?.seq === last ? { entries: [...shown.entries, ...items], more: items.length === PAGE } : shown);
    } catch (error) {
      setProblem(errorText(error, "Could not load older actions."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="panel-body">
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    {!entries && !problem && <SkeletonRows rows={4} label="Loading actions" />}
    {entries?.length === 0 && <p className="panel-note">Nothing yet.</p>}
    {!!entries?.length && <p className="panel-note">Allowed by your approval rules, unless it says otherwise</p>}
    {!!entries?.length && <ol className="audit-list">
      {entries.map((entry) => {
        const note = auditNote(entry);
        const usual = entry.result === "allowed" && !entry.grant && !note.warn;
        return <li key={entry.seq}>
          <strong>{auditTitle(entry, name)}</strong>
          {!usual && <span className={note.warn ? "status-waiting" : undefined}>{note.text}</span>}
          <small><time dateTime={new Date(entry.at).toISOString()}>{when.format(entry.at)}</time>{auditOrigin(entry) && ` · ${auditOrigin(entry)}`} · <button type="button" className="link-button"
            onClick={() => open(entry.conversationId)}>{entry.title}</button></small>
        </li>;
      })}
    </ol>}
    {more && <button type="button" className="button button-line" disabled={busy} onClick={() => void older()}>{busy ? "Loading" : "Show older"}</button>}
  </div>;
}
