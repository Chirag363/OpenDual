// Reading from the computer for one screen, and changing something there.
import { CompanionError } from "@opendual/companion-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** Why a call failed. One that may have worked is never called a plain failure. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof CompanionError && error.outcomeUnknown) return "OpenDual did not answer in time, so this may have worked. Check before trying again.";
  return error instanceof Error ? error.message : fallback;
}

/**
 * What `read` answers, read again when the app comes back and every `every` milliseconds while it is in front. The last
 * answer stays on screen when a later one fails. `read` must keep its identity while it asks for the same thing.
 */
export function useRemote<T>(read: () => Promise<T>, fallback: string, every?: number) {
  const [value, setValue] = useState<T>();
  const [problem, setProblem] = useState("");
  /** Kept apart from `problem`, so the next successful read does not wipe it before the owner has read it. */
  const [refused, setRefused] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current; // a slow, older answer must not replace a newer one
    setLoading(true);
    try {
      const next = await read();
      if (mine !== asked.current) return;
      setValue(next);
      setProblem("");
    } catch (error) {
      if (mine === asked.current) setProblem(errorText(error, fallback));
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [read, fallback]);

  useEffect(() => {
    setValue(undefined);
    void load();
    const timer = every === undefined ? undefined : setInterval(() => { if (AppState.currentState === "active") void load(); }, every);
    const state = AppState.addEventListener("change", (now) => { if (now === "active") void load(); });
    return () => { asked.current++; clearInterval(timer); state.remove(); };
  }, [load, every]);

  /** Changes something, then reads again either way: a refused change may mean what is on screen is old. */
  async function act(change: () => Promise<unknown>, failure: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setRefused("");
    let done = true;
    try {
      await change();
    } catch (error) {
      done = false;
      setRefused(errorText(error, failure));
    }
    await load();
    setBusy(false);
    return done;
  }

  return { value, problem: refused || problem, loading, busy, load, act };
}
