import { useState } from "react";
import { Plus, X } from "lucide-react";
import { MAX_AREAS, type Area, type CounterpartProfile, type Dual, type DualState, type Traits } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { Frame } from "./manage.tsx";

/** How the Dual works and speaks, as choices in words. Each is stored as a point on the matching 0 to 100 dial. */
export const voiceChoices = [
  { key: "tone", title: "How should it talk to you?", options: [[20, "Gently"], [50, "Plainly"], [85, "Directly"]] },
  { key: "detail", title: "How much should it say?", options: [[20, "Only the point"], [50, "Enough to act on"], [85, "The full reasoning"]] },
  { key: "initiative", title: "When it sees a next step?", options: [[20, "Do only what I ask"], [50, "Suggest it"], [85, "Prepare it for me"]] },
] as const;

const nearest = (options: readonly (readonly [number, string])[], value: number) =>
  options.reduce((best, option) => Math.abs(option[0] - value) < Math.abs(best[0] - value) ? option : best)[0];

/** The same news in the chosen voice, so the owner hears the difference before saving. */
export function voiceSample({ tone, detail, initiative }: Traits): string {
  return [
    tone > 65 ? "This isn't ready." : tone < 35 ? "This is close, and one thing needs another look." : "One thing needs fixing first.",
    detail < 35 ? "The save can fail silently."
      : detail > 65 ? "The save can fail silently: the error is ignored, so people see \"Saved\" while their work is lost. It happens whenever the disk is full or the connection drops, and nothing records it."
        : "The save can fail silently, so people see \"Saved\" while their work is lost.",
    initiative > 65 ? "I've prepared the fix for you to look at." : initiative < 35 ? "" : "I'd fix that before anything else. Shall I?",
  ].filter(Boolean).join(" ");
}

export function VoiceFields({ voice, change }: { voice: Traits; change: (voice: Traits) => void }) {
  return <div className="voice-fields">
    {voiceChoices.map(({ key, title, options }) => <fieldset key={key}>
      <legend>{title}</legend>
      <div className="choice-row">{options.map(([value, text]) => <label key={value}>
        <input type="radio" name={`voice-${key}`} checked={nearest(options, voice[key]) === value} onChange={() => change({ ...voice, [key]: value })} />{text}</label>)}</div>
    </fieldset>)}
    <blockquote className="voice-sample"><p>{voiceSample(voice)}</p><footer>An example of how it would sound</footer></blockquote>
  </div>;
}

/** What the owner expects of every bot, and what none may do. */
export function RuleFields({ standards, never, change }: { standards: string; never: string; change: (rules: { standards?: string; never?: string }) => void }) {
  return <div className="settings-grid wizard-grid">
    <label className="wizard-wide">What good work means to you
      <textarea rows={3} maxLength={2000} value={standards} onChange={(event) => change({ standards: event.target.value })} /></label>
    <label className="wizard-wide">What it must never do
      <textarea rows={2} maxLength={1000} placeholder="Never promise a delivery date for me" value={never} onChange={(event) => change({ never: event.target.value })} /></label>
  </div>;
}

/** Why the areas cannot be saved as they are, or an empty string. */
export function areaProblem(areas: readonly Pick<Area, "name">[]): string {
  const names = areas.map(({ name }) => name.trim().toLowerCase());
  if (!names.length) return "Keep at least one area.";
  if (names.some((name) => !name)) return "Give each area a name.";
  return new Set(names).size < names.length ? "Two areas have the same name." : "";
}

/** The areas of work: rename, remove or add one. */
export function AreaFields<T extends Area>({ areas, change, add, note }: {
  areas: T[]; change: (areas: T[]) => void; add: () => T;
  /** A few words on what an area holds. */
  note: (area: T) => string;
}) {
  return <div className="area-fields">
    {areas.map((area) => <div className="area-field" key={area.id}>
      <label><span className="sr-only">Area name</span>
        <input value={area.name} maxLength={80} placeholder="Name this area" onChange={(event) => change(areas.map((item) => item.id === area.id ? { ...item, name: event.target.value } : item))} /></label>
      <small>{note(area)}</small>
      <button type="button" className="icon-button small-icon" aria-label={`Remove ${area.name || "this area"}`} title="Remove" disabled={areas.length === 1}
        onClick={() => change(areas.filter(({ id }) => id !== area.id))}><X aria-hidden="true" /></button>
    </div>)}
    {areas.length < MAX_AREAS && <button type="button" className="quiet-button area-add" onClick={() => change([...areas, add()])}><Plus aria-hidden="true" />Add an area</button>}
  </div>;
}

/** The owner's Dual: one place for who it is. Every bot follows it from its next message. */
export function DualPage({ api, dual, profiles, dismiss, saved, reload }: {
  api: DesktopApi; dual: Dual; profiles: CounterpartProfile[]; dismiss: () => void; saved: (state: DualState) => void; reload: () => void;
}) {
  const [draft, setDraft] = useState(dual);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const change = (next: Partial<Dual>) => setDraft((current) => ({ ...current, ...next }));
  const wrong = areaProblem(draft.areas);
  const gone = dual.areas.filter(({ id }) => !draft.areas.some((area) => area.id === id));
  const loose = profiles.filter(({ areaId, status }) => status === "active" && gone.some(({ id }) => id === areaId)).length;

  async function save() {
    setBusy(true);
    setProblem("");
    try {
      saved(await api.saveDual({ ...draft, title: draft.title.trim(), areas: draft.areas.map((area) => ({ ...area, name: area.name.trim() })) }));
    } catch (error) {
      setProblem(errorText(error, "Could not save your Dual."));
      setBusy(false);
      reload();
    }
  }

  return <Frame title="Your Dual" dismiss={dismiss} wide footer={<>
    {problem || wrong ? <p role="alert" className="inline-error">{problem || wrong}</p>
      : <p>{loose ? `${loose === 1 ? "One bot moves" : `${loose} bots move`} to Other bots.` : "Every bot follows this from its next message."}</p>}
    <button type="button" className="quiet-button" onClick={dismiss}>Cancel</button>
    <button type="button" className="button button-primary" disabled={busy || !draft.title.trim() || Boolean(wrong)} onClick={() => void save()}>{busy ? "Saving" : "Save"}</button>
  </>}>
    <fieldset>
      <legend>Who it is at work</legend>
      <div className="settings-grid wizard-grid"><label className="wizard-wide">What you do<input value={draft.title} maxLength={80} onChange={(event) => change({ title: event.target.value })} /></label></div>
      <RuleFields standards={draft.standards} never={draft.never} change={change} />
    </fieldset>
    <VoiceFields voice={draft.voice} change={(voice) => change({ voice })} />
    <fieldset>
      <legend>Areas of work</legend>
      <AreaFields areas={draft.areas} change={(areas) => change({ areas })} add={() => ({ id: crypto.randomUUID(), name: "" })}
        note={({ id }) => { const count = profiles.filter(({ areaId, status }) => areaId === id && status === "active").length; return count === 1 ? "1 bot" : count ? `${count} bots` : "No bots yet"; }} />
    </fieldset>
  </Frame>;
}
