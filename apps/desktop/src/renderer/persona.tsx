import { useState, type CSSProperties, type ReactNode } from "react";
import type { CounterpartAvatar, Traits } from "@opendual/protocol";
import { palette, type Color } from "@opendual/conversation";
import { avatarPresetLabel } from "./avatar-art.tsx";
import { AvatarPicker } from "./avatar-picker.tsx";
import { Avatar } from "./identity.tsx";

/** Who a counterpart is: what the wizard asks for and the edit dialog changes. */
export interface Persona {
  name: string;
  style: string;
  /** One per line. */
  responsibilities: string;
  color: Color;
  avatar: CounterpartAvatar;
  traits: Traits;
}

const dials = [
  { key: "tone", title: "Tone", left: "Gentle", right: "Direct" },
  { key: "detail", title: "Detail", left: "Brief", right: "Thorough" },
  { key: "initiative", title: "Initiative", left: "Asks first", right: "Proposes and acts" },
] as const;

/** A sample reply written from the dials, so the owner hears the personality before creating it. */
export function sampleReply(templateId: string | undefined, { tone, detail, initiative }: Traits): string {
  const direct = tone > 65, gentle = tone < 35, brief = detail < 35, thorough = detail > 65;
  const opener = direct ? "Two problems, one minor." : gentle ? "Nice work overall! A couple of small things:" : "Looks good. A few notes:";
  if (templateId === "senior-developer") {
    const body = brief ? "1. A retry can orphan a profile.\n2. No folder picker." : thorough
      ? "1. A retry can orphan a profile: the chat is created after the counterpart, and an edited retry is refused.\n2. There is no folder picker, so the grant is the host's folder.\n3. The Codex path has no end-to-end test."
      : "1. A retry can orphan a profile after a failed chat create.\n2. No folder picker yet.";
    const close = initiative > 65 ? "I've drafted the fixes. Approve and I'll write them." : initiative < 35 ? "Want me to look into either?" : "I can draft fixes for these if you like.";
    return `${opener}\n${body}\n${close}`;
  }
  if (templateId === "researcher") {
    const body = brief ? "Two of three sources agree. The third is older." : thorough
      ? "1. Two sources agree on the main figure and cite the same study.\n2. The third is two years older and uses a different method.\n3. None of them covers small companies, so treat that part as open."
      : "1. Two of the three sources agree.\n2. The third is older and measures something else.";
    const close = initiative > 65 ? "I've drafted the notes with links. Approve and I'll save them." : initiative < 35 ? "Should I look for a fourth source?" : "I can write this up with links if you like.";
    return `${direct ? "Short answer: probably yes." : gentle ? "Good question! Here is what I found:" : "Here is what the sources say."}\n${body}\n${close}`;
  }
  if (templateId === "personal") {
    const plan = brief ? "Interview prep first, then the domain email." : "Your 13:00 interview is the big one, so prep comes first. After that, the domain email needs a reply before Friday.";
    return `${gentle ? "Good morning! " : ""}${plan}${initiative > 65 ? " I've drafted the reply for you to check." : " Want me to draft the reply?"}`;
  }
  return `${gentle ? "Happy to help! " : ""}Tell me what to handle and what I may touch.${initiative > 65 ? " I'll propose a first task." : " I'll ask before doing anything."}`;
}

export const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

/** Name, colour, personality dials and instructions, with a sample reply written from them. */
export function PersonaFields({ persona, set, role, templateId, nameOnly, children }: {
  persona: Persona;
  set: (change: Partial<Persona>) => void;
  role: string | undefined;
  templateId: string | undefined;
  /** Only the name, colour and avatar: the default Dual's replies follow its own prompt, not these fields. */
  nameOnly?: boolean;
  /** More fields, after the name. */
  children?: ReactNode;
}) {
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const name = persona.name.trim() || "This counterpart";
  const avatarProfile = { name: persona.name, color: persona.color, templateId };
  const avatarText = persona.avatar.kind === "upload" ? "Uploaded image" : `Built-in · ${avatarPresetLabel(persona.avatar.id)}`;
  const nameAndColor = <>
    <label>Name<input value={persona.name} maxLength={80} autoFocus onChange={(event) => set({ name: event.target.value })} /></label>
    <div className="wizard-colors" role="radiogroup" aria-label="Signature colour">Signature colour
      <div>{(Object.keys(palette) as Color[]).map((color) => <button type="button" role="radio" key={color} aria-checked={persona.color === color}
        aria-label={color} className="swatch" style={{ "--cp": palette[color] } as CSSProperties} onClick={() => set({ color })} />)}</div>
    </div>
    <div className="wizard-avatar wizard-wide">
      <span className="wizard-avatar-caption">Avatar</span>
      <button type="button" className="wizard-avatar-button" onClick={() => setPickingAvatar(true)}>
        <Avatar profile={avatarProfile} avatar={persona.avatar} size={40} />
        <span className="wizard-avatar-text"><strong>{avatarText}</strong><small>{persona.avatar.kind === "upload" ? "Custom picture" : "From the built-in pack"}</small></span>
        <span className="wizard-avatar-change">Change</span>
      </button>
      {pickingAvatar && <AvatarPicker avatar={persona.avatar} profile={avatarProfile} close={() => setPickingAvatar(false)}
        confirm={(avatar) => { set({ avatar }); setPickingAvatar(false); }} />}
    </div>
  </>;
  if (nameOnly) {
    return <fieldset>
      <legend>Name, colour and avatar</legend>
      <div className="settings-grid wizard-grid">{nameAndColor}</div>
    </fieldset>;
  }
  return <div className="wizard-persona">
    <fieldset>
      <legend>Give it a personality</legend>
      <div className="settings-grid wizard-grid">
        {nameAndColor}
        {children}
      </div>
      {dials.map(({ key, title, left, right }) => <label className="wizard-dial" key={key}>
        <span><span>{left}</span><strong>{title}</strong><span>{right}</span></span>
        <input type="range" min={0} max={100} value={persona.traits[key]} style={{ accentColor: palette[persona.color] }}
          onChange={(event) => set({ traits: { ...persona.traits, [key]: Number(event.target.value) } })} />
      </label>)}
      <div className="settings-grid wizard-grid">
        <label className="wizard-wide">How it should communicate
          <textarea rows={2} maxLength={500} value={persona.style} onChange={(event) => set({ style: event.target.value })} /></label>
        <label className="wizard-wide">What it handles, one per line
          <textarea rows={3} value={persona.responsibilities} onChange={(event) => set({ responsibilities: event.target.value })} /></label>
      </div>
    </fieldset>
    <aside className="wizard-preview" aria-label="Preview" style={{ "--cp": palette[persona.color] } as CSSProperties}>
      <div className="panel-identity">
        <Avatar profile={avatarProfile} avatar={persona.avatar} size={48} />
        <div><h3>{name}</h3>{role && <span className="role-chip">{role}</span>}</div>
      </div>
      <p className="wizard-sample">{sampleReply(templateId, persona.traits)}</p>
      <p className="panel-note">A sample written from your choices. The real replies come from your model.</p>
    </aside>
  </div>;
}
