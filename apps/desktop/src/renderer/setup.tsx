import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { type Area, type CounterpartTemplate, type DualState, type ModelOption, type Profession, type Settings, type SetupDual, type Traits } from "@opendual/protocol";
import type { CredentialState, DesktopApi, FolderStatus } from "../shared/bridge.ts";
import { ChatGptConnection, useChatGpt } from "./chatgpt.tsx";
import { ProviderPicker } from "./provider-picker.tsx";
import { checkConnection, errorText, groupOf, isLocal, presetOf, presets, webAddress, zones, type Check, type PresetGroup } from "../shared/model-setup.ts";
import { OpenDualMark } from "./brand-mark.tsx";
import { AreaFields, areaProblem, RuleFields, VoiceFields } from "./dual.tsx";
import { FolderPicker } from "./folder.tsx";
import { tasksFor } from "./identity.tsx";
import { SkeletonRows } from "./skeleton.tsx";
import { TwoCircles } from "./two-circles.tsx";

type Step = "profile" | "work" | "areas" | "way" | "team" | "model" | "connect" | "first";
const everyStep: readonly Step[] = ["profile", "work", "areas", "way", "team", "model", "connect", "first"];
const STEP_KEY = "opendual.setup";
const PLAN_KEY = "opendual.setup.plan";
const LATER_KEY = "opendual.setup.model-later";
const stepNames: Record<Step, string> = {
  profile: "You", work: "Your work", areas: "Areas", way: "How you work", team: "Your bots", model: "Model", connect: "Access", first: "First job",
};

/** One suggested bot, and whether the owner wants it. */
export interface PlanBot { id: string; job: string; areaId: string; on: boolean; files: "none" | "read" | "write"; web: boolean }
/** What the owner has chosen so far. Nothing exists on the host until the last step but one. */
export interface Plan { profession: string; title: string; standards: string; never: string; voice: Traits; areas: Area[]; bots: PlanBot[] }

/** A profession's suggestions, with the first job in each area ticked. */
export function planFor(profession: Profession): Plan {
  const areas = profession.areas.map(({ name, jobs }) => ({ id: crypto.randomUUID(), name, jobs }));
  return {
    profession: profession.id, title: profession.id === "other" ? "" : profession.title, standards: profession.standards, never: "",
    voice: { tone: 50, detail: 50, initiative: 50 }, areas: areas.map(({ id, name }) => ({ id, name })),
    bots: areas.flatMap(({ id: areaId, jobs }) => jobs.map((job, index) => ({ id: crypto.randomUUID(), job, areaId, on: index === 0, files: "none" as const, web: false }))),
  };
}

/** What the host gets: only the ticked bots, and only the access the owner turned on. */
export function setupInput({ bots, ...plan }: Plan, folder: string | null): SetupDual {
  return {
    dual: { ...plan, title: plan.title.trim(), standards: plan.standards.trim(), never: plan.never.trim(), areas: plan.areas.map(({ id, name }) => ({ id, name: name.trim() })) },
    bots: bots.filter(({ on, areaId }) => on && plan.areas.some(({ id }) => id === areaId)).map(({ id, job, areaId, files, web }) => ({
      id, templateId: job, areaId, ...(folder && files !== "none" && { workspace: { root: folder, access: files } }), ...(web && { web: true }),
    })),
  };
}

function remembered(): Plan | undefined {
  try {
    const plan = JSON.parse(localStorage.getItem(PLAN_KEY) ?? "null") as Plan | null;
    return plan && Array.isArray(plan.areas) && Array.isArray(plan.bots) ? plan : undefined;
  } catch { return undefined; }
}
/** Where to pick up. What was chosen is kept on this computer until setup is done. */
function resumeAt(steps: readonly Step[], settings: Settings, plan: Plan | undefined): Step {
  if (steps.includes("profile") && !settings.owner) return "profile";
  let saved: string | null = null;
  try { saved = localStorage.getItem(STEP_KEY); } catch { /* starts from the beginning */ }
  const step = steps.find((item) => item === saved && item !== "profile");
  return step && (plan || step === "model" || step === "connect" || step === "first") ? step : "work";
}
function remember(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* setup starts over next time */ }
}

/** What to open once setup is done: a message ready to send, to a new bot or to the Dual itself. */
export type AfterSetup = { draft: string; bot?: string } | undefined;

/**
 * First-run setup: who the owner is and what they do, then the bots for each part of their work, then the model and the
 * access those bots need. A host that already has a model, such as a server, is asked only what it does not know yet.
 */
export function Setup({ api, initial, dual, finish }: { api: DesktopApi; initial: Settings; dual: DualState | null | undefined; finish: (next: AfterSetup) => void }) {
  const [settings, setSettings] = useState(initial);
  /** Everything but the Dual was set up before: this window can simply be closed. */
  const known = Boolean(initial.setupDone);
  // An old server has no Dual to set up, and one that is set up keeps it.
  const [steps] = useState(() => everyStep.filter((item) => known ? item !== "profile" && item !== "model" : dual && !dual.dual ? true : !["work", "areas", "way", "team"].includes(item)));
  const [plan, setPlan] = useState(remembered);
  const [step, setStep] = useState<Step>(() => { const at = resumeAt(steps, initial, plan); return steps.includes(at) ? at : steps[initial.owner ? 1 : 0]!; });
  /** The furthest step seen, so going back does not put the Dual to sleep. */
  const [reached, setReached] = useState(() => steps.indexOf(step));
  const [modelSkipped, setModelSkipped] = useState(() => { try { return localStorage.getItem(LATER_KEY) !== null; } catch { return false; } });
  const main = useRef<HTMLElement>(null);
  const shown = useRef(step);
  /** The name and time zone as they are typed, for the circles. */
  const [owner, setOwner] = useState<Settings["owner"]>();
  const [folder, setFolder] = useState<FolderStatus>();
  const [professions, setProfessions] = useState<Profession[]>();
  const [jobs, setJobs] = useState<CounterpartTemplate[]>([]);
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const planned = steps.includes("work");

  useEffect(() => {
    let current = true;
    void api.workspace().then((value) => { if (current) setFolder(value); }, () => {});
    return () => { current = false; };
  }, [api]);
  useEffect(() => {
    if (!planned) return;
    let current = true;
    void Promise.all([api.professions(), api.templates()]).then(([lines, templates]) => {
      if (!current) return;
      setProfessions(lines);
      setJobs(templates);
    }).catch((error: unknown) => { if (current) setProblem(errorText(error, "Could not load the suggestions.")); });
    return () => { current = false; };
  }, [api, planned, attempt]);
  useEffect(() => { if (plan) remember(PLAN_KEY, JSON.stringify(plan)); }, [plan]);

  // The button that was pressed is gone, so a new step takes the focus and is read out. The first one focuses its field.
  useEffect(() => {
    if (shown.current !== step) main.current?.querySelector<HTMLElement>("h1")?.focus();
    shown.current = step;
  }, [step]);

  function skipModel(skipped: boolean) {
    setModelSkipped(skipped);
    remember(LATER_KEY, skipped ? "1" : null);
  }
  function go(next: Step) { remember(STEP_KEY, next); setProblem(""); setStep(next); setReached((most) => Math.max(most, steps.indexOf(next))); }
  const index = steps.indexOf(step);
  const forward = () => go(steps[index + 1]!);
  const back = index > 0 ? () => go(steps[index - 1]!) : undefined;
  const change = (next: Partial<Plan>) => setPlan((current) => current && { ...current, ...next });
  async function save(change: Partial<Settings>) {
    setBusy(true);
    setProblem("");
    try {
      const saved = await api.saveSettings({ ...settings, ...change });
      setSettings(saved);
      return saved;
    } catch (error) {
      setProblem(errorText(error, "Could not save."));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  /** Creates the Dual and its bots. Asking again after a lost answer finds what the first one made. */
  async function create() {
    if (!plan) return forward();
    setBusy(true);
    setProblem("");
    try {
      await api.setUpDual(setupInput(plan, folder?.path ?? null));
      forward();
    } catch (error) {
      setProblem(errorText(error, "Could not create your bots."));
    } finally {
      setBusy(false);
    }
  }
  function leave(next: AfterSetup) {
    for (const key of [STEP_KEY, PLAN_KEY, LATER_KEY]) remember(key, null);
    finish(next);
  }
  async function done(next: AfterSetup) {
    if (known || await save({ setupDone: true })) leave(next);
  }

  const person = owner ?? settings.owner;
  const name = settings.owner?.name;
  const job = (id: string) => jobs.find((template) => template.id === id);
  const team = plan?.bots.filter(({ on, areaId }) => on && plan.areas.some(({ id }) => id === areaId)) ?? [];
  const uses = (bot: PlanBot, tool: string) => job(bot.job)?.suggestedTools.includes(tool) ?? false;
  const setBot = (id: string, next: Partial<PlanBot>) => { if (plan) change({ bots: plan.bots.map((bot) => bot.id === id ? { ...bot, ...next } : bot) }); };
  const wrongAreas = plan ? areaProblem(plan.areas) : "";
  const wanted = [...new Set(team.flatMap((bot) => job(bot.job)?.suggestedApps ?? []))];
  const heading = (text: string) => <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">{text}</h1>;
  const actions = (next: ReactNode) => <div className="setup-actions">{back ? <button type="button" className="quiet-button" disabled={busy} onClick={back}>Back</button> : <span />}{next}</div>;
  const proceed = (disabled = false) => <button type="button" className="button button-primary" disabled={disabled} onClick={forward}>Continue</button>;
  return (
    <div className="setup">
      <main className="setup-main" ref={main}>
        <header className="setup-top">
          <div className="brand"><OpenDualMark /><span>OpenDual</span></div>
          <p id="setup-step">Step {index + 1} of {steps.length}<span aria-hidden="true"> · </span><span>{stepNames[step]}</span></p>
        </header>
        {step === "profile" && <Profile settings={settings} busy={busy} typed={setOwner} save={(owner) => void save({ owner }).then((saved) => { if (saved) forward(); })} />}

        {step === "work" && <section aria-labelledby="setup-title">
          {heading(`${name ? `${name}, what` : "What"} do you do?`)}
          <p>Your Dual takes on your line of work. Its bots then share your standards and do one job each.</p>
          {!professions && !problem && <SkeletonRows rows={4} label="Loading suggestions" />}
          {!professions && problem && <button type="button" className="button button-line" onClick={() => { setProblem(""); retry((count) => count + 1); }}>Try again</button>}
          <div className="setup-kinds">
            {professions?.map((item) => <label key={item.id}>
              <input type="radio" name="profession" checked={plan?.profession === item.id} onChange={() => setPlan(planFor(item))} />
              <span><strong>{item.title}</strong><span>{item.description}</span></span>
            </label>)}
          </div>
          {plan && <div className="settings-grid setup-title-field"><label>What you call it<input maxLength={80} placeholder="Architect, teacher, consultant…" value={plan.title} onChange={(event) => change({ title: event.target.value })} /></label></div>}
          <div className="setup-actions">
            {back ? <button type="button" className="quiet-button" onClick={back}>Back</button> : <span />}
            {known && <button type="button" className="quiet-button setup-later" onClick={() => leave(undefined)}>Not now</button>}
            {proceed(!plan?.title.trim())}
          </div>
        </section>}

        {step === "areas" && plan && <section aria-labelledby="setup-title">
          {heading("What fills your week?")}
          <p>Each area holds the bots for one kind of work. Keep what fits, rename it, or add your own.</p>
          <AreaFields areas={plan.areas} change={(areas) => change({ areas })} add={() => ({ id: crypto.randomUUID(), name: "" })}
            note={(area) => plan.bots.filter(({ areaId }) => areaId === area.id).map((bot) => job(bot.job)?.role).filter(Boolean).join(", ") || "You can add bots to it next"} />
          {wrongAreas && <p className="inline-error" role="alert">{wrongAreas}</p>}
          {actions(proceed(Boolean(wrongAreas)))}
        </section>}

        {step === "way" && plan && <section aria-labelledby="setup-title">
          {heading("How do you like work done?")}
          <p>You say it once. Every bot works this way.</p>
          <VoiceFields voice={plan.voice} change={(voice) => change({ voice })} />
          <RuleFields standards={plan.standards} never={plan.never} change={change} />
          {actions(proceed())}
        </section>}

        {step === "team" && plan && <section aria-labelledby="setup-title">
          {heading("Who should help you?")}
          <p>Start with a few. You can add more at any time.</p>
          <TeamFields plan={plan} jobs={jobs} change={(bots) => change({ bots })} />
          {actions(proceed())}
        </section>}

        {step === "model" && <Model name={name} api={api} settings={settings} saving={busy} back={() => back?.()}
          later={() => { skipModel(true); forward(); }}
          save={(change) => void save(change).then((saved) => { if (saved) { skipModel(false); forward(); } })} />}

        {step === "connect" && <section aria-labelledby="setup-title">
          {heading("What may they use?")}
          <p>Choose a project or a folder of documents. File tools stay inside it, and what a bot reads goes to the model you chose.</p>
          <FolderPicker api={api} folder={folder} changed={setFolder} />
          {team.some((bot) => uses(bot, "read_file") || uses(bot, "web_fetch")) && <fieldset className="setup-access">
            <legend>Access for each bot</legend>
            <p className="settings-note">Everything is off until you turn it on. What you turn on runs without asking again, including saving files.</p>
            {team.filter((bot) => uses(bot, "read_file") || uses(bot, "web_fetch")).map((bot) => <div className="access-row" key={bot.id}>
              <strong>{job(bot.job)?.role}</strong>
              {uses(bot, "web_fetch") && <label className="access-web"><input type="checkbox" checked={bot.web} onChange={(event) => setBot(bot.id, { web: event.target.checked })} />Web pages</label>}
              {uses(bot, "read_file") && <select aria-label={`Files for ${job(bot.job)?.role}`} value={bot.files} onChange={(event) => setBot(bot.id, { files: event.target.value as PlanBot["files"] })}>
                <option value="none">No files</option><option value="read">Read files</option><option value="write">Read and save files</option>
              </select>}
            </div>)}
          </fieldset>}
          {wanted.length > 0 && <p className="settings-note">Your bots also work well with {new Intl.ListFormat("en", { type: "disjunction" }).format(wanted.slice(0, 5))}. Connect apps later in Settings, then turn them on in a bot's Abilities.</p>}
          {actions(<button type="button" className="button button-primary" disabled={busy || !folder} onClick={() => void create()}>
            {busy ? "Creating…" : planned ? team.length ? `Create ${team.length === 1 ? "my bot" : `my ${team.length} bots`}` : "Create my Dual" : "Continue"}</button>)}
        </section>}

        {step === "first" && <section aria-labelledby="setup-title">
          {heading(planned ? "Ready. What's the first job?" : "Meet your Dual. What should it do first?")}
          <p>Pick one and it goes in the message box for you to read and send.</p>
          <div className="setup-tasks">
            {team.length ? team.map((bot) => <button type="button" key={bot.id} disabled={busy} onClick={() => void done({ bot: bot.id, draft: job(bot.job)?.firstTask ?? "" })}>
              <strong>{job(bot.job)?.role ?? "Your bot"}</strong><span>{job(bot.job)?.firstTask}</span>
            </button>) : tasksFor(folder?.own === false).map(({ icon: Icon, label, text }) => <button type="button" key={label} disabled={busy} onClick={() => void done({ draft: text })}>
              <Icon aria-hidden="true" /><strong>{label}</strong><span>{text}</span>
            </button>)}
          </div>
          <div className="setup-actions">
            <span />
            <button type="button" className="button button-line" disabled={busy} onClick={() => void done(undefined)}>Skip and start</button>
          </div>
        </section>}
        {problem && <p className="inline-error" role="alert">{problem}</p>}
      </main>
      <aside className="setup-side">
        <TwoCircles step={Math.round(index * 3 / Math.max(1, steps.length - 1))} name={person?.name.trim() ?? ""} place={person?.timeZone.split("/").at(-1)?.replaceAll("_", " ") ?? ""} title={plan?.title.trim()}
          model={known || (reached > steps.indexOf("model") && !modelSkipped) ? presetOf(settings).name.replace(/ \(.*/, "") : undefined}
          folder={reached >= steps.indexOf("connect") && folder?.own === false ? folder.path?.split(/[\\/]/).at(-1) : undefined} />
        <p className="setup-line">{step === "first" && "One human. Two presences."}</p>
        <p className="setup-private">No account and no sign-up. Your chats, notes and memory are kept on the computer OpenDual runs on. Only what a task needs goes to the model you choose.</p>
      </aside>
    </div>
  );
}

/** The bots for each area, to tick, and any other job to add. */
export function TeamFields({ plan, jobs, change }: { plan: Plan; jobs: CounterpartTemplate[]; change: (bots: PlanBot[]) => void }) {
  const offered = jobs.filter(({ playbook }) => playbook);
  return <>{plan.areas.map((area) => {
    const mine = plan.bots.filter(({ areaId }) => areaId === area.id);
    const others = offered.filter(({ id }) => !mine.some(({ job }) => job === id));
    return <fieldset className="team-area" key={area.id}>
      <legend>{area.name}</legend>
      {mine.map((bot) => {
        const template = jobs.find(({ id }) => id === bot.job);
        return template && <label className="team-bot" key={bot.id}>
          <input type="checkbox" checked={bot.on} onChange={() => change(plan.bots.map((item) => item.id === bot.id ? { ...item, on: !item.on } : item))} />
          <span><strong>{template.role}</strong><span>{template.description}</span></span>
        </label>;
      })}
      {others.length > 0 && <select aria-label={`Add another bot to ${area.name}`} value="" onChange={(event) => {
        change([...plan.bots, { id: crypto.randomUUID(), job: event.target.value, areaId: area.id, on: true, files: "none", web: false }]);
      }}><option value="">Add another…</option>{others.map(({ id, role }) => <option key={id} value={id}>{role}</option>)}</select>}
    </fieldset>;
  })}</>;
}

function Profile({ settings, busy, typed, save }: { settings: Settings; busy: boolean; typed: (owner: NonNullable<Settings["owner"]>) => void; save: (owner: NonNullable<Settings["owner"]>) => void }) {
  const [name, setName] = useState(settings.owner?.name ?? "");
  const [timeZone, setTimeZone] = useState(settings.owner?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  return <form aria-labelledby="setup-title" onSubmit={(event) => { event.preventDefault(); save({ name: name.trim(), timeZone }); }}>
    <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">First, who are you?</h1>
    <p>OpenDual is your counterpart at work. First you, then what it should take on for you.</p>
    <fieldset disabled={busy}>
      <div className="settings-grid">
        <label>Your name<input required autoFocus={!settings.owner} maxLength={80} autoComplete="name" value={name} onChange={(event) => { setName(event.target.value); typed({ name: event.target.value, timeZone }); }} /></label>
        <label>Time zone<select value={timeZone} onChange={(event) => { setTimeZone(event.target.value); typed({ name, timeZone: event.target.value }); }}>
          {zones(timeZone).map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
        </select></label>
      </div>
    </fieldset>
    <div className="setup-actions"><span /><button type="submit" className="button button-primary" disabled={busy || !name.trim()}>Continue</button></div>
  </form>;
}

const kinds: { id: PresetGroup; name: string; detail: string }[] = [
  { id: "subscription", name: "ChatGPT subscription", detail: "Sign in with the plan you already have. No key needed." },
  { id: "key", name: "An API key", detail: "From Anthropic, OpenAI, Google and others. You pay them for what you use. Everything in OpenDual works." },
  { id: "local", name: "A model on this computer", detail: "With Ollama or LM Studio. Free, and your chats stay here. Needs a capable machine." },
];

function Model({ name, api, settings, saving, back, later, save }: {
  name?: string; api: DesktopApi; settings: Settings; saving: boolean; back: () => void; later: () => void;
  save: (change: Partial<Settings>) => void;
}) {
  const [choice, setChoice] = useState(() => ({ provider: settings.provider, baseUrl: settings.baseUrl, model: settings.model }));
  // "Other server" with no address yet would read as OpenAI, so it is remembered apart from the address.
  const [custom, setCustom] = useState(() => presetOf(settings).id === "custom");
  const preset = custom ? presets.at(-1)! : presetOf(choice);
  const kind = groupOf(preset);
  const chatGpt = useChatGpt(api);
  const [credential, setCredential] = useState<CredentialState>();
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [check, setCheck] = useState<Check>();
  const [connecting, setConnecting] = useState(false);
  const busy = saving || connecting;
  const addressed = !custom || webAddress(choice.baseUrl);
  const keyed = (credential?.source ?? "missing") !== "missing";

  useEffect(() => {
    let current = true;
    setCredential(undefined);
    // Without an address, a custom server's key would be looked up (and saved) for OpenAI.
    if (choice.provider === "codex" || !addressed) return;
    void api.credential(choice.provider, choice.baseUrl).then((value) => { if (current) setCredential(value); }, () => {});
    return () => { current = false; };
  }, [api, choice.provider, choice.baseUrl, addressed]);
  useEffect(() => {
    let current = true;
    setModels([]);
    // The list needs a key, except from local servers.
    if (choice.provider === "codex" || (!isLocal(choice.baseUrl) && !keyed)) return;
    void api.models(choice.provider, choice.baseUrl).then((list) => { if (current) setModels(list); }, () => {});
    return () => { current = false; };
  }, [api, choice.provider, choice.baseUrl, keyed]);

  function change(next: Partial<typeof choice>) { setCheck(undefined); setChoice((current) => ({ ...current, ...next })); }
  function pick(id: string) {
    const next = presets.find((item) => item.id === id)!;
    setCustom(next.id === "custom");
    setKey(""); // a key typed for one server is never saved for another
    change({ provider: next.provider, baseUrl: next.baseUrl, model: next.provider === "codex" ? "default" : "" });
  }

  const needsKey = kind === "key" && !custom;
  const ready = kind === "subscription" ? Boolean(chatGpt.status?.signedIn) : addressed && (!needsKey || keyed || Boolean(key.trim()));

  /** One button: save the key if one was typed, ask the provider for its models, and go on once the chosen one is there. */
  // ponytail: a provider that lists models without checking the key lets a wrong key through until the first message.
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    const { provider, baseUrl } = choice;
    const model = choice.model.trim();
    if (provider === "codex") return save({ provider, model: model || "default", baseUrl: undefined, fastModel: undefined });
    setConnecting(true);
    setCheck(undefined);
    try {
      if (key.trim()) {
        setCredential(await api.saveKey(provider, key.trim(), baseUrl));
        setKey("");
      }
      const list = await api.models(provider, baseUrl);
      setModels(list);
      if (!model) {
        const standard = list.find((item) => item.isDefault);
        if (standard) setChoice((current) => ({ ...current, model: standard.id }));
        setCheck({ ok: true, text: `Connected to ${preset.name}.`, next: standard ? "Continue with this model, or choose another." : "Now choose a model." });
        return;
      }
      const result = checkConnection({ provider, baseUrl, model }, { models: list });
      setCheck(result);
      if (result.ok) save({ provider, model, baseUrl, fastModel: undefined });
    } catch (error) {
      setCheck(checkConnection({ provider, baseUrl, model }, { error: errorText(error, "Could not reach the provider.") }));
    } finally {
      setConnecting(false);
    }
  }

  return <form aria-labelledby="setup-title" onSubmit={(event) => void connect(event)}>
    <h1 id="setup-title" tabIndex={-1} aria-describedby="setup-step">{name && `Hi ${name}. `}Give your Dual a mind.</h1>
    <p>It thinks with a model you choose. Nothing comes built in, so use one you already have.</p>
    <fieldset disabled={busy}>
      <legend className="sr-only">Where the model comes from</legend>
      <div className="setup-kinds">
        {kinds.map(({ id, name, detail }) => <label key={id} onClick={(event) => { if (id === "subscription" && event.detail > 0 && !busy) chatGpt.choose(); }}>
          <input type="radio" name="kind" checked={kind === id} onChange={() => pick(id === "subscription" ? "codex" : id === "local" ? "ollama" : "anthropic")} />
          <span><strong>{name}</strong><span>{detail}</span>
            {id === "subscription" && chatGpt.status?.signedIn && <em>Connected</em>}</span>
        </label>)}
      </div>
      {kind === "subscription" && <ChatGptConnection api={api} chatGpt={chatGpt} />}
      {kind !== "subscription" && <ProviderPicker value={preset.id} pick={pick} only={kind} />}
      {kind !== "subscription" && <div className="settings-grid">
        {custom && <label>Server URL<input type="url" required maxLength={2048} placeholder="https://example.com/v1"
          value={choice.baseUrl ?? ""} onChange={(event) => { setKey(""); change({ baseUrl: event.target.value || undefined }); }} /></label>}
        {kind === "key" && <label>API key{custom ? " (if it needs one)" : ""}<input type="password" autoComplete="off" maxLength={4096} disabled={!credential?.available}
          placeholder={credential?.source === "stored" ? "Saved. Paste a new one to replace it" : credential?.source === "environment" ? "Using a key from the environment" : "Paste your key"}
          value={key} onChange={(event) => { setCheck(undefined); setKey(event.target.value); }} /></label>}
        {(kind === "local" || keyed || custom) && <label>Model{models.length
          ? <select value={choice.model} onChange={(event) => change({ model: event.target.value })}>
            {!models.some((model) => model.id === choice.model) && <option value={choice.model}>{choice.model || "Choose a model"}</option>}
            {models.map((model) => <option key={model.id} value={model.id}>{model.name ?? model.id}{model.isDefault ? " (default)" : ""}</option>)}
          </select>
          : <input maxLength={160} placeholder="Listed once connected" value={choice.model} onChange={(event) => change({ model: event.target.value })} />}</label>}
      </div>}
      {needsKey && preset.keys && !keyed && <p className="settings-note">Create a key at{" "}
        <button type="button" className="link-button" onClick={() => void api.openLink(preset.keys!).catch(() => {})}>{new URL(preset.keys).hostname}</button>.
        It is encrypted on this computer and sent only to {preset.name}.</p>}
      {kind === "key" && preset.hint && <p className="settings-note">{preset.hint}</p>}
      {kind === "local" && <p className="settings-note">Open {preset.name.replace(" (on this computer)", "")} and download a model in it first.</p>}
      {kind === "key" && credential && !credential.available && <p className="inline-error">Secure storage is unavailable on this device, so a key can't be saved.</p>}
    </fieldset>
    <p role="status" className={check && !check.ok ? "inline-error" : "key-state"}>{connecting ? "Connecting…" : check && <>{check.text}{check.next && <><br />{check.next}</>}</>}</p>
    <div className="setup-actions">
      <button type="button" className="quiet-button" disabled={busy} onClick={back}>Back</button>
      {/* Offline, or no key yet: setup must not trap anyone, and Settings is the way back. */}
      <button type="button" className="quiet-button setup-later" disabled={busy} onClick={later}>Do this later</button>
      <button type="submit" className="button button-primary" disabled={!ready || busy}>{kind === "subscription" || (choice.model.trim() && !key.trim()) ? "Continue" : "Connect"}</button>
    </div>
  </form>;
}
