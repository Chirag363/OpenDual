import type { CSSProperties } from "react";
import { colorOf } from "@opendual/conversation";
import type { CounterpartProfile } from "@opendual/protocol";

export function Avatar({ profile, size = 32 }: { profile: CounterpartProfile | undefined; size?: number }) {
  const style = { "--cp": colorOf(profile), width: size, height: size, fontSize: Math.round(size * 0.42) } as CSSProperties;
  return <span className="avatar" style={style} aria-hidden="true">{(profile?.name ?? "O").slice(0, 1).toUpperCase()}</span>;
}

/** Starter prompts each role can actually do with the tools it gets. */
export function startersFor(profile: CounterpartProfile | undefined): string[] {
  if (profile?.templateId === "senior-developer") {
    return profile.workspace
      ? ["List the project files and explain the layout", "Review the code that matters most"]
      : ["Explain a design trade-off I'm weighing", "What should a good test suite cover here?"];
  }
  if (profile?.templateId === "researcher") {
    return [profile.web ? "Read a page I give you and summarize it" : "Help me plan what to look into", "Compare two sources and tell me where they disagree"];
  }
  if (profile?.templateId === "custom") return ["Help me define what you should handle"];
  return ["What time is it?", "Save a note to follow up tomorrow"];
}
