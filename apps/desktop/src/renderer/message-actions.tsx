import { useState } from "react";
import { Check, Copy, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import type { TranscriptMessage } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";

type Reaction = "up" | "down";

/** Reactions are private to this desktop; they are not sent to a model provider. */
export function MessageActions({ api, message, retry, retryDisabled }: {
  api: DesktopApi; message: TranscriptMessage; retry?: (() => void) | undefined; retryDisabled?: boolean;
}) {
  const storageKey = `opendual.reaction.${message.conversationId}.${message.id}`;
  const [reaction, setReaction] = useState<Reaction | null>(() => {
    try { const value = localStorage.getItem(storageKey); return value === "up" || value === "down" ? value : null; }
    catch { return null; }
  });
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState("");
  function react(value: Reaction) {
    const next = reaction === value ? null : value;
    setReaction(next);
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
      setError("");
    } catch { setError("Reaction could not be saved on this device."); }
  }
  async function copy() {
    try { await api.copyMessage(message.text); setCopied(true); setError(""); }
    catch { setCopied(false); setError("Could not copy the message."); }
  }
  async function report() {
    if (reaction !== "down") react("down");
    setReporting(true);
    try {
      const saved = await api.reportBadAnswer(message.runId);
      setReported(saved.id);
      setError("");
    } catch {
      setError("Could not save this answer as an eval case. Try again.");
    } finally {
      setReporting(false);
    }
  }
  return <div className="message-actions-wrap">
    <div className="message-actions" role="group" aria-label="Message actions">
      <button type="button" className="icon-button" aria-label={copied ? "Copied message" : "Copy message"} title={copied ? "Copied" : "Copy message"} onClick={() => void copy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
      {retry && <button type="button" className="icon-button" aria-label="Retry response" title="Retry response" disabled={retryDisabled} onClick={() => setConfirming(true)}><RotateCcw aria-hidden="true" /></button>}
      <button type="button" className="icon-button" aria-label="Good response" title="Good response" aria-pressed={reaction === "up"} onClick={() => react("up")}><ThumbsUp aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label={reported ? "Bad answer reported" : "Report a bad answer"}
        title={reported ? "Saved as an eval case" : "Report a bad answer"} aria-pressed={reaction === "down"}
        disabled={reporting || !!reported} onClick={() => void report()}><ThumbsDown aria-hidden="true" /></button>
    </div>
    {confirming && retry && <div className="message-retry" role="group" aria-label="Confirm retry">
      <span>This sends your request again as a new message. Actions may run again.</span>
      <button type="button" className="quiet-button" disabled={retryDisabled} onClick={() => { setConfirming(false); retry(); }}>Retry</button>
      <button type="button" className="quiet-button" onClick={() => setConfirming(false)}>Cancel</button>
    </div>}
    {reported && <p className="key-state" role="status">Saved privately in your eval folder as {reported}.json.</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </div>;
}
