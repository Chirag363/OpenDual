import { useEffect, useRef, useState } from "react";
import { otherLogin, sameLogin } from "@opendual/protocol";
import type { AppConnection, AppsState, DesktopApi } from "../shared/bridge.ts";
import { errorText } from "../shared/model-setup.ts";
import { appName } from "./app-name.ts";

const POLL_MS = 2000;
/** Composio drops a sign-in that is not finished in ten minutes. */
const GIVE_UP_MS = 600_000;

/** An account that worked once and needs the owner to sign in again. A sign-in never finished is not one. */
export const needsSignIn = ({ status }: AppConnection) => status === "EXPIRED" || status === "INACTIVE" || status === "REVOKED";

/**
 * How a sign-in went, from the accounts before it and now. Every sign-in makes a new account, even for the same person.
 * When it replaces an account, another sign-in that was already open does not count: its access would go to the wrong account.
 * An account the owner is naming has to be new, or its name would go to one they already have.
 */
export function signInOutcome(app: string, before: readonly AppConnection[], now: readonly AppConnection[], replaces?: string, named = false): AppConnection | "failed" | undefined {
  const old = new Map(before.map((item) => [item.id, item.status]));
  const changed = now.filter((item) => item.app === app && old.get(item.id) !== item.status);
  return changed.find((item) => item.status === "ACTIVE" && (!old.has(item.id) || (!named && (!replaces || item.id === replaces))))
    ?? (changed.some((item) => !old.has(item.id) && (item.status === "FAILED" || item.status === "EXPIRED")) ? "failed" : undefined);
}

const count = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;

const pausedNote = (paused: number) => paused ? ` A chat already had an automation for this account, so ${count(paused, "automation")} ${paused === 1 ? "is" : "are"} off.` : "";

let last: Promise<unknown> = Promise.resolve();
/**
 * Runs changes to accounts one after another, whichever screen asked. Two at once could each move the bots to the copy
 * the other is about to delete; in turn, the host refuses the second because its account is gone.
 */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work);
  last = next.catch(() => {});
  return next;
}

/** Signs in to an app in the browser and watches for it to finish. Signing in again gives what used the old account the new one. */
export function useAppSignIn(api: DesktopApi, changed: (state: AppsState) => void) {
  const [waiting, setWaiting] = useState<{ app: string; before: AppConnection[]; replaces?: string; name?: string }>();
  const [starting, setStarting] = useState("");
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<{ account: AppConnection; again: boolean; text: string }>();
  /** The app whose accounts are being changed: nothing else may touch them until that is done. */
  const [joining, setJoining] = useState("");
  /** Goes up whenever bots were given another account, so lists of them load again. */
  const [moves, setMoves] = useState(0);
  const report = useRef(changed);
  report.current = changed;

  /** `name` is what the owner calls the new account. An account signed in to again keeps the name it had. */
  async function start(app: string, replaces?: string, name?: string) {
    setStarting(app);
    setProblem("");
    setDone(undefined);
    try {
      const { connections, error } = await api.apps();
      if (error) throw new Error(error);
      await api.connectApp(app);
      setWaiting({ app, before: connections, ...(replaces && { replaces }), ...(name && { name }) });
    } catch (error) {
      setProblem(errorText(error, `Could not connect ${appName(app)}.`));
    } finally {
      setStarting("");
    }
  }

  async function alone<T>(app: string, work: () => Promise<T>): Promise<T> {
    setJoining(app);
    try {
      return await inTurn(work);
    } finally {
      setJoining("");
    }
  }

  /** Composio names an account only once it exists, so a sign-in that was given up never keeps a name taken. */
  async function giveName(account: AppConnection, name: string): Promise<boolean> {
    try {
      report.current(await api.nameAppAccount({ account: account.id, name }));
      return true;
    } catch (error) {
      setProblem(`${appName(account.app)} is connected, but not named ${name}. ${errorText(error, "Name it under Apps.")}`);
      return false;
    }
  }

  /** Drops an account whose bots already use another one. */
  async function drop(account: AppConnection, from: string): Promise<boolean> {
    try {
      report.current(await api.disconnectApp(from));
      return true;
    } catch (error) {
      setProblem(`Your bots use the working ${appName(account.app)} account now, but the other one could not be removed. ${errorText(error, "Remove it under Apps.")}`);
      await api.apps().then((state) => report.current(state), () => {});
      return false;
    }
  }

  /** Gives the bots and automations of an account that stopped working a working one, then drops the old one. Answers whether it is gone. */
  async function move(account: AppConnection, from: string): Promise<boolean> {
    setProblem("");
    try {
      let used = "";
      let off = "";
      if (account.id !== from) {
        const { bots, automations, paused } = await api.moveAppAccess({ from, to: account.id });
        setMoves((value) => value + 1);
        used = [bots.length && count(bots.length, "bot"), automations && count(automations, "automation")].filter(Boolean).join(" and ");
        off = pausedNote(paused);
      }
      setDone({ account, again: true, text: `${appName(account.app)} works again${used ? `, also for the ${used} that used it` : ""}.${off}` });
    } catch (error) {
      setProblem(`You are signed in, but your bots still use the old sign-in. ${errorText(error, "Try again.")}`);
      return false;
    }
    return account.id === from || drop(account, from);
  }

  /** Makes one account of a login that was connected more than once. Says so only once every copy is gone. */
  async function merge(account: AppConnection, copies: readonly AppConnection[], text: string): Promise<boolean> {
    setProblem("");
    setDone(undefined);
    let paused = 0;
    for (const copy of copies) {
      try {
        paused += (await api.moveAppAccess({ from: copy.id, to: account.id })).paused;
        setMoves((value) => value + 1);
      } catch (error) {
        setProblem(`${account.identity} is still connected more than once. ${errorText(error, "Try again.")}`);
        return false;
      }
      if (!await drop(account, copy.id)) return false;
    }
    setDone({ account, again: true, text: `${text}${pausedNote(paused)}` });
    return true;
  }

  useEffect(() => {
    if (!waiting) return;
    const { app, before, replaces, name } = waiting;
    const started = Date.now();
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const state = await api.apps().catch(() => undefined);
      if (!live) return;
      const outcome = state && !state.error && signInOutcome(app, before, state.connections, replaces, Boolean(name));
      if (state && !state.error) report.current(state);
      if (!outcome && Date.now() - started < GIVE_UP_MS) {
        timer = setTimeout(() => void check(), POLL_MS);
        return;
      }
      setWaiting(undefined);
      if (!outcome || outcome === "failed") {
        setProblem(`Signing in to ${appName(app)} did not finish. Try again.`);
        return;
      }
      await alone(app, () => finish(outcome));
    };
    /** What a finished sign-in means for the accounts that were already here. */
    const finish = async (outcome: AppConnection) => {
      const old = before.find((item) => item.id === replaces);
      const other = old && otherLogin(old, outcome);
      if (replaces && !other) {
        const gone = await move(outcome, replaces);
        if (gone && old?.alias && outcome.id !== replaces && !outcome.alias) await giveName(outcome, old.alias);
        return;
      }
      // The browser may sign in to an account that is already here. Then the new sign-in takes its place, so it is not listed twice.
      // Working copies go first: what the owner chose for them counts over an expired one.
      const twins = before.filter((item) => (item.status === "ACTIVE" || needsSignIn(item)) && sameLogin(item, outcome))
        .sort((left, right) => Number(needsSignIn(left)) - Number(needsSignIn(right)));
      if (twins.length) {
        const kept = twins.find((item) => item.alias)?.alias;
        const text = `${outcome.identity} was already connected, so it stays one account.`;
        if (!await merge(outcome, twins, other ? text : `${text} To add another, choose a different Google account when you sign in.`)) return;
        const wanted = kept ?? name;
        if (wanted && !await giveName(outcome, wanted)) return;
        if (kept && name && kept !== name) setDone((value) => value && { ...value, text: `${value.text} It is still called ${kept}.` });
      }
      if (other) {
        setProblem(`You signed in as ${outcome.identity}, not ${old.identity}. Your bots still wait for ${old.identity}.`);
        return;
      }
      if (twins.length) return;
      if (name) await giveName(outcome, name);
      setDone({ account: outcome, again: false, text: `${appName(app)} is connected.` });
    };
    timer = setTimeout(() => void check(), POLL_MS);
    return () => { live = false; clearTimeout(timer); };
    // Only a new sign-in starts a new watch.
  }, [api, waiting]);

  return {
    start, joining, moves,
    move: (account: AppConnection, from: string) => alone(account.app, () => move(account, from)),
    merge: (account: AppConnection, copies: readonly AppConnection[], text: string) => alone(account.app, () => merge(account, copies, text)),
    waiting: waiting?.app ?? "", again: Boolean(waiting?.replaces), naming: waiting?.name, starting, problem, done };
}
