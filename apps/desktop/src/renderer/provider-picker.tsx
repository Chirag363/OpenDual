// Every model provider in sight, grouped by how the owner gets in, instead of a dropdown.
import { useId } from "react";
import { Server } from "lucide-react";
import { groupOf, presets, type PresetGroup } from "../shared/model-setup.ts";
import { Logo } from "./logo.tsx";

const groups: { id: PresetGroup; label: string }[] = [
  { id: "subscription", label: "Subscriptions" }, { id: "key", label: "API keys" }, { id: "local", label: "On this computer" },
];

/** `only` shows one group, for a screen that already asked how. `press` is a click or tap, not a move with the arrow keys. */
export function ProviderPicker({ value, pick, press, only }: { value: string; pick: (id: string) => void; press?: (id: string) => void; only?: PresetGroup }) {
  const name = useId();
  return <div className="providers" role="radiogroup" aria-label="Provider">
    {groups.filter(({ id }) => !only || id === only).map(({ id, label }) => <div key={id} role="group" aria-label={label}>
      {!only && <h4>{label}</h4>}
      <div className="provider-grid">
        {presets.filter((preset) => groupOf(preset) === id).map((preset) => <label key={preset.id} onPointerUp={(event) => { if (event.button === 0) press?.(preset.id); }}>
          <input type="radio" name={name} value={preset.id} checked={preset.id === value} onChange={() => pick(preset.id)} />
          <Logo id={preset.id} name={preset.name} {...(preset.id === "custom" && { icon: Server })} />
          <span>{preset.name.replace(" (on this computer)", "").replace("Other OpenAI-compatible server", "Another server")}</span>
        </label>)}
        {id === "subscription" && <label>
          <input type="radio" name={name} disabled />
          <Logo id="claude" name="Claude" />
          <span>Claude subscription<small>Not allowed by Anthropic</small></span>
        </label>}
      </div>
    </div>)}
  </div>;
}
