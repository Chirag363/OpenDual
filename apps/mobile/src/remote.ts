// Reading from the computer for one screen, and changing something there.
import { CompanionError } from "@opendual/companion-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** Why a call failed. A change that may have worked is never called a plain failure; `reading` changes nothing, so it just failed. */
export function errorText(error: unknown, fallback: string, reading = false): string {
  // Only a missing answer: an answer that was refused or unreadable says itself what to do.
  if (error instanceof CompanionError && error.outcomeUnknown && error.status === 0) {
    return reading ? "OpenDual did not answer in time. Check that it is open on your computer, then try again."
      : "OpenDual did not answer in time, so this may have worked. Check before trying again.";
  }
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
  /** The owner asked for it, so it shows. Reading by itself does not. */
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const waiting = useRef(false);

  const readNow = useCallback(async () => {
    const mine = ++asked.current; // a slow, older answer must not replace a newer one
    waiting.current = true;
    try {
      const next = await read();
      if (mine !== asked.current) return;
      setValue(next);
      setProblem("");
    } catch (error) {
      if (mine === asked.current) setProblem(errorText(error, fallback, true));
    } finally {
      if (mine === asked.current) { waiting.current = false; setRefreshing(false); }
    }
  }, [read, fallback]);

  useEffect(() => {
    setValue(undefined);
    void readNow();
    // One still waiting for its answer is left to finish: a slow computer would otherwise never get to say anything.
    const timer = every === undefined ? undefined : setInterval(() => { if (AppState.currentState === "active" && !waiting.current) void readNow(); }, every);
    const state = AppState.addEventListener("change", (now) => { if (now === "active") void readNow(); });
    return () => { asked.current++; clearInterval(timer); state.remove(); };
  }, [readNow, every]);

  /** Reads again because the owner asked, which also puts away what went wrong before. */
  function load() {
    setRefused("");
    setRefreshing(true);
    return readNow();
  }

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
    await readNow();
    setBusy(false);
    return done;
  }

  return { value, problem: refused || problem, refreshing, busy, load, act };
}
