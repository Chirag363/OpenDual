import { whenAborted } from "./guards.ts";
import type { ActionClass, Decision } from "./types.ts";

export interface ApprovalRequest {
  tool: string;
  actionClass: ActionClass;
  input: unknown;
  /** The tool asks before every call, whatever the policy allows. */
  alwaysAsk?: boolean | "owner";
  signal: AbortSignal;
}

/** The owner's answer, or the standing permission that already answers for them. */
export type Answer = boolean | { grant: string };

/** Asks the owner. Resolves true to approve, false to reject. The harness enforces the timeout. */
export type Approver = (request: ApprovalRequest) => Promise<Answer>;

export interface Policy {
  /** Run every available tool without an approval prompt, except those only the owner can answer and what `askBeyondRead` covers. */
  autoApprove?: boolean;
  classes: Record<ActionClass, Decision>;
  /** Per-tool decisions win over the class decision. */
  tools?: Record<string, Decision>;
  approvalTimeoutMs: number;
  /** Every action beyond reading asks, whatever the class or tool decision or `autoApprove` allows. Denials still hold. */
  askBeyondRead?: boolean;
}

export const DEFAULT_POLICY: Policy = {
  classes: { read: "allow", write: "ask", external: "ask", commitment: "ask" },
  approvalTimeoutMs: 120_000,
};

export function decide(policy: Policy, tool: string, actionClass: ActionClass, alwaysAsk: boolean | "owner" = false): Decision {
  const decision = (policy.tools && Object.hasOwn(policy.tools, tool) ? policy.tools[tool] : undefined) ?? policy.classes[actionClass];
  if (alwaysAsk === "owner") return decision === "deny" ? "deny" : "ask";
  // First, since work an email started may carry a stranger's instructions.
  if (policy.askBeyondRead && actionClass !== "read") return decision === "deny" ? "deny" : "ask";
  if (policy.autoApprove) return decision === "deny" ? "deny" : "allow";
  return alwaysAsk && decision === "allow" ? "ask" : decision;
}

/**
 * The policy for work a live turn handed off, and for a chat an email started. Whatever the owner allows, every action
 * that changes something asks first: a fast model wrote the task from spoken words, which may quote other people, or
 * a stranger's email is in view. Reads follow the owner's policy, and denials still hold.
 */
export const handOffPolicy = (policy: Policy): Policy => ({ ...policy, askBeyondRead: true });

export type GateResult = "allowed" | "denied" | "approved" | "rejected" | "expired" | "stopped";

/** Applies the policy to one call. An ask that is not answered in time expires: a refusal, never a hang. */
export async function gate(
  policy: Policy,
  approver: Approver | undefined,
  request: Omit<ApprovalRequest, "signal">,
  signal: AbortSignal,
): Promise<{ decision: Decision; result: GateResult; grant?: string }> {
  const decision = decide(policy, request.tool, request.actionClass, request.alwaysAsk);
  if (decision === "allow") return { decision, result: "allowed" };
  // No approver means nobody can say yes, so an ask cannot pass.
  if (decision === "deny" || !approver) return { decision, result: "denied" };

  if (signal.aborted) return { decision, result: "stopped" };
  const both = AbortSignal.any([signal, AbortSignal.timeout(policy.approvalTimeoutMs)]);
  // An approver that throws, even synchronously, counts as a no.
  const asked = Promise.resolve().then(() => approver({ ...request, signal: both })).catch(() => false);
  const answer = await Promise.race([asked, whenAborted(both).then(() => "ended" as const)]);
  if (answer === "ended" || both.aborted) return { decision, result: signal.aborted ? "stopped" : "expired" };
  if (typeof answer === "object") return { decision, result: "allowed", grant: answer.grant };
  return { decision, result: answer ? "approved" : "rejected" };
}
