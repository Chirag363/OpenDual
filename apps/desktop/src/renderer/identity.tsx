import type { CSSProperties } from "react";
import { BellRing, FolderOpen, MessageCircleQuestion, NotebookPen, type LucideIcon } from "lucide-react";
import { avatarOf, colorOf } from "@opendual/conversation";
import type { CounterpartAvatar, CounterpartProfile, CounterpartTemplate } from "@opendual/protocol";
import { AvatarArt, avatarPresetMeta } from "./avatar-art.tsx";

export type AvatarProfile = Pick<Partial<CounterpartProfile>, "avatar" | "color" | "id" | "name" | "templateId">;
export type AvatarState = "idle" | "working" | "waiting";

/** A counterpart's face: its chosen built-in drawing or uploaded picture, else a stable preset for its role. */
export function Avatar({ profile, avatar, size = 32, state = "idle" }: {
  profile: AvatarProfile | undefined; avatar?: CounterpartAvatar; size?: number; state?: AvatarState;
}) {
  const current = avatar ?? avatarOf(profile);
  const preset = current.kind === "preset" ? avatarPresetMeta(current.id) : undefined;
  const classes = [
    "avatar",
    `avatar-${current.kind}`,
    preset ? `avatar-shape-${preset.shape} avatar-scale-${preset.scale} avatar-anim-${preset.anim}` : "avatar-shape-circle",
    state !== "idle" ? `avatar-state-${state}` : "",
  ].filter(Boolean).join(" ");
  const style = {
    "--cp": colorOf(profile),
    "--av-delay": preset ? `${preset.delay}` : "0",
    width: size,
    height: size,
  } as CSSProperties;
  return <span className={classes} style={style} aria-hidden="true">
    {current.kind === "upload" ? <img src={current.data} alt="" draggable={false} /> : <AvatarArt preset={current.id} />}
  </span>;
}

/** First things to ask the default Dual, each one it can really do: an empty folder has nothing to read. */
export function tasksFor(hasFolder: boolean): { icon: LucideIcon; label: string; text: string }[] {
  return [
    ...(hasFolder ? [{ icon: FolderOpen, label: "Explain my folder", text: "Look through my project folder and tell me what it is and where I should start" }] : []),
    { icon: BellRing, label: "Set a reminder", text: "Remind me in ten minutes to stretch" },
    { icon: NotebookPen, label: "Save a note", text: "Save a note: try OpenDual's reminders this week" },
    { icon: MessageCircleQuestion, label: "See what it can do", text: "What can you do for me on this computer?" },
  ];
}

/** Starter prompts each role can actually do with the tools it gets. */
export function startersFor(profile: CounterpartProfile | undefined, hasFolder: boolean, templates: readonly CounterpartTemplate[] = []): string[] {
  const job = templates.find(({ id, playbook }) => id === profile?.templateId && playbook);
  if (job) return [job.firstTask, "What can you do for me, and what do you need from me?"];
  if (profile?.templateId === "senior-developer") {
    return profile.workspace
      ? ["Review what I changed since the last commit", "List the project files and explain the layout"]
      : ["Explain a design trade-off I'm weighing", "What should a good test suite cover here?"];
  }
  if (profile?.templateId === "researcher") {
    return [profile.web ? "Read a page I give you and summarize it" : "Help me plan what to look into", "Compare two sources and tell me where they disagree"];
  }
  if (profile?.templateId === "custom") return ["Help me define what you should handle"];
  if (profile?.templateId === "personal") return ["Help me prioritize my tasks for today", "Remember how I like my updates"];
  return tasksFor(hasFolder).map(({ text }) => text);
}
