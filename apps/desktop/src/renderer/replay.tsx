// Proof of work: the pictures of what a bot did in its browser during one task, played one after another.
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, Pause, Play } from "lucide-react";
import type { Replay as Steps } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { Frame } from "./manage.tsx";
import { SkeletonRows } from "./skeleton.tsx";

/** How long each picture stays while it plays. */
const SHOW_MS = 1_800;
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function ReplayView({ steps, index, jpeg, playing, go, play }: {
  steps: Steps; index: number;
  /** The picture, null when it is gone, undefined while it loads. */
  jpeg: string | null | undefined; playing: boolean; go: (index: number) => void; play: (on: boolean) => void;
}) {
  const step = steps[index]!;
  const last = steps.length - 1;
  return <div className="replay">
    {step.picture && jpeg !== null ? <div className="screen">{jpeg && <img src={`data:image/jpeg;base64,${jpeg}`} alt={`${step.site || "The page"} after this step`} />}</div>
      : <div className="screen screen-empty"><ImageOff aria-hidden="true" /><p>{step.missing === "private" ? "No picture: the page showed a password, a code or a card number" : "There is no picture of this step"}</p></div>}
    <p className="replay-step" aria-live={playing ? "off" : "polite"}><strong>{step.did}</strong><span>{step.site && `${step.site} · `}{time.format(step.at)}</span></p>
    <div className="replay-bar">
      <button type="button" className="icon-button" aria-label="Step before" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label={playing ? "Pause" : "Play"} onClick={() => { if (!playing && index === last) go(0); play(!playing); }}>{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
      <button type="button" className="icon-button" aria-label="Next step" disabled={index === last} onClick={() => go(index + 1)}><ChevronRight aria-hidden="true" /></button>
      <input type="range" aria-label="Step" min={0} max={last} value={index} aria-valuetext={`${index + 1} of ${steps.length}: ${step.did}`} onChange={(event) => go(Number(event.target.value))} />
      <span>{index + 1} of {steps.length}</span>
    </div>
  </div>;
}

export function Replay({ api, runId, name, dismiss }: { api: DesktopApi; runId: string; name: string; dismiss: () => void }) {
  const [steps, setSteps] = useState<Steps>();
  const [index, setIndex] = useState(0);
  const [pictures, setPictures] = useState<Record<number, string | null>>({});
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void api.replay(runId).then((found) => { if (current) setSteps(found); }).catch((cause: unknown) => { if (current) setError(errorText(cause, "Could not load the replay.")); });
    return () => { current = false; };
  }, [api, runId]);
  const jpeg = pictures[index];
  const waiting = steps?.[index]?.picture !== undefined && jpeg === undefined;
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    void api.replayPicture(runId, index).catch(() => null).then((found) => { if (current) setPictures((all) => ({ ...all, [index]: found })); });
    return () => { current = false; };
  }, [api, runId, index, waiting]);
  useEffect(() => {
    if (!playing || !steps || waiting) return;
    if (index >= steps.length - 1) { setPlaying(false); return; }
    const timer = setTimeout(() => setIndex(index + 1), SHOW_MS);
    return () => clearTimeout(timer);
  }, [playing, steps, waiting, index]);
  return <Frame wide title={`What ${name} did in its browser`} dismiss={dismiss} footer={<button type="button" className="button button-primary" onClick={dismiss}>Close</button>}>
    {error ? <p role="alert" className="inline-error">{error}</p> : !steps ? <SkeletonRows rows={4} label="Loading the replay" />
      : !steps.length ? <p>There are no pictures of this task. Either nothing changed on a page, or it is older than the last 20 tasks of this bot.</p>
        : <ReplayView steps={steps} index={index} jpeg={jpeg} playing={playing} play={setPlaying} go={(next) => { setPlaying(false); setIndex(next); }} />}
  </Frame>;
}
