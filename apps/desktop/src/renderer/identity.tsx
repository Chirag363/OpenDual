import type { CSSProperties } from "react";
import type { CounterpartProfile } from "@opendual/protocol";

export type Color = NonNullable<CounterpartProfile["color"]>;
export const palette: Record<Color, string> = {
  sky: "#7cc4ff", coral: "#ff9a86", lilac: "#c9a7ff", lime: "#c8f169", amber: "#f5c451",
};
const byTemplate: Record<string, Color> = { personal: "coral", "senior-developer": "sky", researcher: "lilac", custom: "amber" };

/** The counterpart's signature colour: chosen, else its template's, so older profiles still get one. */
export function colorKey(profile: Pick<CounterpartProfile, "color" | "templateId"> | undefined): Color {
  return profile?.color ?? byTemplate[profile?.templateId ?? ""] ?? "lilac";
}
export const colorOf = (profile: Pick<CounterpartProfile, "color" | "templateId"> | undefined): string => palette[colorKey(profile)];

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
