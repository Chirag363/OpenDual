// The Computer tab: a bot's own browser, live. The owner can watch it, take over, and choose when the bot may use it.
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { ArrowLeft, ArrowRight, File, Globe, Hand, Maximize2, MonitorOff, Plus, RotateCw, X } from "lucide-react";
import { BROWSER_HEIGHT, BROWSER_WIDTH, computerOf, type BrowserAction, type BrowserInput, type BrowserState, type CounterpartProfile } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { SkeletonRows } from "./skeleton.tsx";

const MODES = [
  { id: "auto", label: "Auto", detail: "Connected apps come first, then its browser for sites that need clicking or a sign-in" },
  { id: "browser", label: "Browser", detail: "Its browser for any website, even when a connected app could do it" },
  { id: "off", label: "Off", detail: "No browser. It can still use its other abilities" },
] as const;

/** What a key press means for the page, or undefined for keys that stay with this window. */
export function keyOf(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; altGraph: boolean }): BrowserInput | undefined {
  const { key } = event;
  const shortcut = event.ctrlKey || event.metaKey;
  // Escape leaves this view, so nobody gets stuck in it. Paste arrives as text of its own.
  if (key === "Escape" || key === "Dead" || key === "Process" || key === "Unidentified" || /^(?:Control|Shift|Alt|AltGraph|Meta|CapsLock)$/.test(key) || (shortcut && key.toLowerCase() === "v")) return undefined;
  if ([...key].length === 1 && ((!shortcut && !event.altKey) || event.altGraph)) return { kind: "text", text: key };
  const named = key === " " ? "Space" : key;
  if (!/^(?:[A-Za-z][A-Za-z0-9]{0,19}|[\x21-\x7e])$/.test(named)) return undefined;
  return { kind: "key", key: `${shortcut ? "Control+" : ""}${event.altKey ? "Alt+" : ""}${event.shiftKey ? "Shift+" : ""}${named}` };
}

/** Sends what the owner does in order, one request at a time. Only the last of several moves counts. */
function useInput(send: (events: BrowserInput[]) => Promise<unknown>) {
  const waiting = useRef<BrowserInput[]>([]);
  const busy = useRef(false);
  return useCallback((event: BrowserInput) => {
    const last = waiting.current.at(-1);
    if (event.kind === "move" && last?.kind === "move") waiting.current.pop();
    waiting.current.push(event);
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      try {
        while (waiting.current.length) await send(waiting.current.splice(0, 200));
      } catch {
        waiting.current = []; // control ended meanwhile; the view shows that
      } finally {
        busy.current = false;
      }
    })();
  }, [send]);
}

/** The page as a picture. With control, clicks and keys on it go to the page. */
function Screen({ name, frame, control, act }: { name: string; frame: string; control: boolean; act: (action: BrowserAction) => Promise<unknown> }) {
  const view = useRef<HTMLDivElement>(null);
  const input = useInput(useCallback((events: BrowserInput[]) => act({ type: "input", events }), [act]));
  useEffect(() => { if (control) view.current?.focus(); }, [control]);
  const press = useRef({ at: 0, x: 0, y: 0, clicks: 0 });
  /** Counts quick presses in one place, as a double click is two of them. */
  const clicks = (event: { timeStamp: number; clientX: number; clientY: number }) => {
    const { at: before, x, y, clicks: count } = press.current;
    const again = event.timeStamp - before < 500 && Math.hypot(event.clientX - x, event.clientY - y) < 5;
    press.current = { at: event.timeStamp, x: event.clientX, y: event.clientY, clicks: again ? count % 3 + 1 : 1 };
    return press.current.clicks;
  };
  const at = (event: { clientX: number; clientY: number }) => {
    const box = view.current!.getBoundingClientRect();
    const within = (value: number, size: number) => Math.min(size, Math.max(0, value * size));
    return { x: within((event.clientX - box.left) / box.width, BROWSER_WIDTH), y: within((event.clientY - box.top) / box.height, BROWSER_HEIGHT) };
  };
  const image = <img src={`data:image/jpeg;base64,${frame}`} alt={control ? "" : `What ${name}'s browser shows now`} draggable={false} />;
  if (!control) return <div className="screen">{image}</div>;
  return <div className="screen screen-live" ref={view} tabIndex={0} role="application" aria-label={`${name}'s browser. Press Escape to leave it.`}
    onPointerDown={(event: PointerEvent) => { if (event.button) return; event.currentTarget.setPointerCapture(event.pointerId); input({ kind: "down", ...at(event), clicks: clicks(event) }); }}
    onPointerMove={(event: PointerEvent) => input({ kind: "move", ...at(event) })}
    onPointerUp={(event: PointerEvent) => { if (!event.button) input({ kind: "up", ...at(event), clicks: press.current.clicks || 1 }); }}
    onPointerCancel={(event: PointerEvent) => input({ kind: "up", ...at(event) })}
    onWheel={(event: WheelEvent) => input({ kind: "wheel", ...at(event), dx: Math.max(-5_000, Math.min(5_000, event.deltaX)), dy: Math.max(-5_000, Math.min(5_000, event.deltaY)) })}
    onPaste={(event: ClipboardEvent) => { const text = event.clipboardData.getData("text/plain").slice(0, 10_000); if (text) input({ kind: "text", text }); }}
    onKeyDown={(event: KeyboardEvent) => {
      const key = keyOf({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey, altGraph: event.getModifierState("AltGraph") });
      if (!key) return;
      event.preventDefault();
      input(key);
    }}>{image}</div>;
}

const size = (bytes: number) => bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
const siteName = (address: string) => URL.canParse(address) ? new URL(address).hostname.replace(/^www\./, "") : "";

export function Computer({ api, profile, enlarged, enlarge, paused, server, stops, disabled, problem, change }: {
  api: DesktopApi;
  profile: CounterpartProfile;
  enlarged: boolean;
  enlarge: (open: boolean) => void;
  /** Settings covers the panel, so there is nobody to show the page to. */
  paused: boolean;
  server: boolean;
  /** Changing the choice stops its current work. */
  stops: boolean;
  disabled: boolean;
  problem: string;
  change: (mode: "auto" | "browser" | "off") => void;
}) {
  const { id, name } = profile;
  const [state, setState] = useState<BrowserState>();
  const [frame, setFrame] = useState("");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState("");
  const [busy, setBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    if (paused) return;
    let current = true;
    let seen = 0;
    void (async () => {
      while (current) {
        let wait = 0;
        try {
          const { frame: next, ...now } = await api.browser(id, seen);
          if (!current) return;
          setState(now);
          setOffline("");
          if (next) { seen = next.seq; setFrame(next.jpeg); }
          if (!now.open) { seen = 0; setFrame(""); wait = 2_000; }
        } catch (cause) {
          if (!current) return;
          setOffline(errorText(cause, "Could not reach the browser."));
          wait = 3_000;
        }
        if (wait) await new Promise((resolve) => { setTimeout(resolve, wait); });
      }
    })();
    return () => { current = false; };
  }, [api, id, paused]);

  const send = useCallback(async (action: BrowserAction) => { setState(await api.browserAct(id, action)); }, [api, id]);
  const act = async (action: BrowserAction): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      await send(action);
      return true;
    } catch (cause) {
      setError(errorText(cause, "That did not work."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const mode = computerOf(profile);
  const owner = state?.control === "owner";
  const take = async () => { if (owner || await act({ type: "take" })) enlarge(true); };
  const release = async () => { if (await act({ type: "release" })) enlarge(false); };
  const status = !state?.open ? "Closed" : owner ? "You have control" : `${name} has control`;

  if (!state) return <div className="panel-body">{offline ? <p role="alert" className="inline-error">{offline}</p> : <SkeletonRows rows={3} label="Loading its browser" />}</div>;
  return <div className="panel-body">
    {!state.available ? <div className="screen screen-empty"><MonitorOff aria-hidden="true" />
      <p>{server ? "This server has no browser" : "Install Chrome or Edge to give your bots a browser"}</p></div>
      : <section>
        {state.open && frame && !enlarged ? <button type="button" className="screen-open" aria-label={`Enlarge ${name}'s browser`} onClick={() => enlarge(true)}>
          <Screen name={name} frame={frame} control={false} act={send} /><Maximize2 aria-hidden="true" /></button>
          : <div className="screen screen-empty"><Globe aria-hidden="true" /><p>{enlarged ? "Shown in the large view" : state.open ? "Opening" : mode === "off" ? "Its browser is off" : `Opens when ${name} needs a website`}</p></div>}
        <div className="screen-bar">
          <span className="screen-status"><strong>{status}</strong>{state.open && siteName(state.address) && <span>{siteName(state.address)}</span>}</span>
          {owner ? <button type="button" className="button button-line" disabled={busy} onClick={() => void release()}>Hand back</button>
            : mode !== "off" && <button type="button" className="button button-line" disabled={busy || disabled} onClick={() => void take()}><Hand aria-hidden="true" />Take control</button>}
        </div>
      </section>}
    {(error || problem || offline) && <p role="alert" className="inline-error">{error || problem || offline}</p>}

    {state.available && <section>
      <h3>When to use it</h3>
      <div className="segmented computer-modes" role="group" aria-label="When to use its browser">
        {MODES.map(({ id: value, label }) => <button type="button" key={value} aria-pressed={mode === value} disabled={disabled} onClick={() => { if (mode !== value) change(value); }}>{label}</button>)}
      </div>
      <p className="panel-note">{MODES.find(({ id: value }) => value === mode)!.detail}.{stops && ` Changing this stops what ${name} is working on now.`}</p>
      {mode !== "off" && <p className="panel-note">It asks you before it buys, sends, deletes or agrees to anything.</p>}
    </section>}

    {state.sites.length > 0 && <section>
      <h3>Signed-in sites</h3>
      <div>{state.sites.map((site) => <div className="grant" key={site}><span className="grant-text"><strong>{site.replace(/^www\./, "")}</strong></span>
        <button type="button" className="quiet-button" aria-label={`Sign out of ${site}`} disabled={busy} onClick={() => void act({ type: "signOut", site })}>Sign out</button></div>)}</div>
    </section>}

    {state.files.length > 0 && <section>
      <h3>Downloads</h3>
      <div>{state.files.map((file) => <div className="grant" key={file.name}><span className="grant-icon"><File aria-hidden="true" /></span>
        <span className="grant-text"><strong title={file.name}>{file.name}</strong></span><em>{size(file.bytes)}</em></div>)}</div>
      {!server && <button type="button" className="quiet-button panel-more" onClick={() => { setError(""); void api.openDownloads(id).catch((cause: unknown) => setError(errorText(cause, "The folder could not be opened."))); }}>Show in folder</button>}
    </section>}

    {(state.open || state.sites.length > 0) && <section>
      {clearing ? <div className="screen-bar"><span className="screen-status">Sign out everywhere and delete its history?</span>
        <button type="button" className="button button-line" onClick={() => setClearing(false)}>Cancel</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void act({ type: "clear" }).then(() => setClearing(false))}>Clear</button></div>
        : <button type="button" className="quiet-button panel-more" onClick={() => setClearing(true)}>Clear browser data</button>}
    </section>}

    {enlarged && <Large name={name} state={state} frame={frame} busy={busy} error={error || offline} canTake={mode !== "off" && !disabled} act={act} send={send} take={take} release={release} close={() => enlarge(false)} />}
  </div>;
}

/** What the page asks in a box of its own, which the picture does not show. */
function Question({ name, question, answer }: { name: string; question: NonNullable<BrowserState["question"]>; answer: (accept: boolean, text?: string) => void }) {
  const [text, setText] = useState(question.value);
  const prompt = question.kind === "prompt";
  return <form className="browser-question" role="alertdialog" aria-label={`${name || "The page"} asks`} onSubmit={(event) => { event.preventDefault(); answer(true, prompt ? text : undefined); }}>
    <p><strong>{name || "The page"} {question.kind === "alert" ? "says" : "asks"}</strong>{question.message}</p>
    {prompt && <input autoFocus aria-label="Your answer" value={text} maxLength={4_000} onChange={(event) => setText(event.target.value)} />}
    {question.kind !== "alert" && <button type="button" className="button button-line" onClick={() => answer(false)}>Cancel</button>}
    <button className="button button-primary" autoFocus={!prompt}>OK</button>
  </form>;
}

/** The browser across the window, with its tabs and address. */
function Large({ name, state, frame, busy, error, canTake, act, send, take, release, close }: {
  name: string; state: BrowserState; frame: string; busy: boolean; error: string; canTake: boolean;
  act: (action: BrowserAction) => Promise<boolean>; send: (action: BrowserAction) => Promise<unknown>; take: () => Promise<void>; release: () => Promise<void>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [address, setAddress] = useState<string>();
  const owner = state.control === "owner";
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="browser-window" aria-label={`${name}'s browser`} onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="browser-tabs">
      {state.tabs.map((tab, index) => <span className="browser-tab" key={index} data-active={tab.active || undefined}>
        <button type="button" aria-pressed={tab.active} title={tab.title} disabled={!owner} onClick={() => void act({ type: "selectTab", tab: index })}>{tab.title}</button>
        {owner && state.tabs.length > 1 && <button type="button" aria-label={`Close ${tab.title}`} onClick={() => void act({ type: "closeTab", tab: index })}><X aria-hidden="true" /></button>}
      </span>)}
      {owner && <button type="button" className="icon-button" aria-label="New tab" onClick={() => void act({ type: "newTab" })}><Plus aria-hidden="true" /></button>}
      <button type="button" className="icon-button browser-close" aria-label="Close large view" onClick={close}><X aria-hidden="true" /></button>
    </div>
    <form className="browser-address" onSubmit={(event) => { event.preventDefault(); if (address?.trim()) void act({ type: "go", address: address.trim() }).then(() => setAddress(undefined)); }}>
      <button type="button" className="icon-button" aria-label="Back" disabled={!owner} onClick={() => void act({ type: "back" })}><ArrowLeft aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label="Forward" disabled={!owner} onClick={() => void act({ type: "forward" })}><ArrowRight aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label="Reload" disabled={!owner} onClick={() => void act({ type: "reload" })}><RotateCw aria-hidden="true" /></button>
      <input aria-label="Address" spellCheck={false} placeholder="Search or enter an address" readOnly={!owner} value={address ?? state.address}
        onFocus={(event) => event.target.select()} onChange={(event) => setAddress(event.target.value)} onBlur={() => setAddress(undefined)} />
      <span className="browser-control">{!state.open ? "Closed" : owner ? "You have control" : `${name} has control`}</span>
      {owner ? <button type="button" className="button button-primary" disabled={busy} onClick={() => void release()}>Hand back</button>
        : canTake && <button type="button" className="button button-primary" disabled={busy} onClick={() => void take()}>Take control</button>}
    </form>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {state.question && <Question key={state.question.message} name={state.question.site.replace(/^www\./, "")} question={state.question} answer={(accept, text) => void act({ type: "answer", accept, ...(text !== undefined && { text }) })} />}
    <div className="browser-page">{state.open && frame ? <Screen name={name} frame={frame} control={owner} act={send} /> : <p className="panel-note">{state.open ? "Opening" : "The browser is closed"}</p>}</div>
  </dialog>;
}
