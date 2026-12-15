import { useEffect, useState } from "react";
import { approvalPreview, approvalTitle, words } from "@opendual/conversation";
import type { Approval, ApprovalDecision } from "@opendual/protocol";

export function ApprovalCard({ approval, decide, who }: {
  approval: Approval;
  /** Names the asker when the approval predates counterpart names. */
  who?: string;
  decide: (id: string, decision: ApprovalDecision) => Promise<void>;
}) {
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = approval.status === "pending";
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [pending]);
  const seconds = Math.max(0, Math.ceil((approval.expiresAt - now) / 1000));
  const countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const preview = approvalPreview(approval);

  async function answer(decision: ApprovalDecision) {
    setSaving(true);
    setError("");
    try {
      await decide(approval.id, decision);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The decision could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={`approval ${pending ? "approval-pending" : ""}`} aria-label={pending ? "Approval requested" : "Approval record"}>
      <div className="approval-heading">
        {pending && <span className="dot" aria-hidden="true" />}
        <h3>{pending ? approvalTitle(approval, who) : `${words(approval.status)}: ${approvalTitle(approval, who).replace(" wants to ", " asked to ")}`}</h3>
        {approval.tool === "write_file" && approval.counterpart?.workspace && <span className="approval-place" title={approval.counterpart.workspace}>{approval.counterpart.workspace}</span>}
        <span className="action-tag">{words(approval.actionClass)}</span>
      </div>
      {approval.actionClass === "commitment" && <p className="settings-note">The commitment details are written by the assistant. Check that the arguments do what they describe.</p>}
      <pre dir="ltr" className={preview.kind === "diff" ? "approval-diff" : undefined}>
        {preview.lines.map((line, index) => <span key={index} data-added={preview.kind === "diff" && index > 0 ? "" : undefined}>{line}{"\n"}</span>)}
        {preview.more > 0 && <span className="approval-more">… {preview.more} more lines</span>}
      </pre>
      {pending && <div className="approval-actions">
        <span className="timer">{seconds ? `Expires in ${countdown}` : "Expiring"}</span>
        <button type="button" className="button button-line" disabled={saving || !seconds} onClick={() => void answer("reject")}>Decline</button>
        <button type="button" className="button button-green" disabled={saving || !seconds} onClick={() => void answer("approve")}>{approval.tool === "write_file" ? "Approve write" : "Approve"}</button>
      </div>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </section>
  );
}
