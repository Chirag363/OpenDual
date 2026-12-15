import { useEffect, useState } from "react";
import { approvalInput, words } from "@opendual/conversation";
import type { Approval, ApprovalDecision } from "@opendual/protocol";

export { approvalInput, words } from "@opendual/conversation";

const PREVIEW_LINES = 40;
/** Direction-control characters shown as escapes, so file content cannot hide text in the preview. */
const visible = (text: string) => text.replace(/\p{Bidi_Control}/gu, (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));

/** "send email in gmail (Work)" for an action a counterpart runs in a connected app. */
export function appAction(value: unknown): string {
  const input = value as { account?: unknown; action?: unknown } | null;
  const account = typeof input?.account === "string" ? visible(input.account) : "a connected app";
  if (typeof input?.action !== "string") return `an action in ${account}`;
  // GMAIL_SEND_EMAIL in gmail reads as "send email".
  const app = account.split(" ")[0]!.toUpperCase();
  const name = visible(input.action);
  return `${words(name.startsWith(`${app}_`) ? name.slice(app.length + 1) : name).toLowerCase()} in ${account}`;
}
/** The site a web address opens, or the address itself when it cannot be read. */
export function siteOf(value: unknown): string {
  const url = (value as { url?: unknown } | null)?.url;
  return typeof url !== "string" ? "a web page" : URL.canParse(url) ? new URL(url).hostname : visible(url.slice(0, 80));
}

/** A sentence for what is asked: "Atlas wants to write REVIEW.md". */
export function approvalTitle(approval: Approval, fallback = "OpenDual"): string {
  const who = approval.counterpart?.name ?? fallback;
  const input = approval.input as { path?: unknown } | null;
  const path = typeof input?.path === "string" ? visible(input.path) : undefined;
  if (approval.tool === "write_file") return `${who} wants to write ${path ?? "a file"}`;
  if (approval.tool === "remember") return `${who} wants to remember a fact`;
  if (approval.tool === "forget") return `${who} wants to forget a fact`;
  if (approval.tool === "act_in_app" || approval.tool === "read_from_app") return `${who} wants to ${appAction(approval.input)}`;
  if (approval.tool === "web_fetch") return `${who} wants to open a page on ${siteOf(approval.input)}`;
  return `${who} wants to use ${words(approval.tool).toLowerCase()}`;
}

/** A file write reads as the lines it adds; anything else as its full input. */
export function approvalPreview(approval: Approval): { kind: "diff" | "json"; lines: string[]; more: number } {
  const input = approval.input as { path?: unknown; content?: unknown } | null;
  if (approval.tool === "write_file" && typeof input?.path === "string" && typeof input.content === "string") {
    const lines = visible(input.content).split("\n");
    return { kind: "diff", lines: [`+++ ${visible(input.path)}`, ...lines.slice(0, PREVIEW_LINES).map((line) => `+ ${line}`)], more: Math.max(0, lines.length - PREVIEW_LINES) };
  }
  return { kind: "json", lines: approvalInput(approval.input).split("\n"), more: 0 };
}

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
