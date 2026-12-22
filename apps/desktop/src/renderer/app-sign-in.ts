import { useEffect, useRef, useState } from "react";
import { sameLogin } from "@opendual/protocol";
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

/** Signs in to an app in the browser and watches for it to finish. Signing in again gives what used the old account the new one. */
export function useAppSignIn(api: DesktopApi, changed: (state: AppsState) => void) {
  const [waiting, setWaiting] = useState<{ app: string; before: AppConnection[]; replaces?: string; name?: string }>();
  const [starting, setStarting] = useState("");
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<{ account: AppConnection; again: boolean; text: string }>();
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

  /** Composio names an account only once it exists, so a sign-in that was given up never keeps a name taken. */
  async function giveName(account: AppConnection, name: string) {
    try {
      report.current(await api.nameAppAccount({ account: account.id, name }));
    } catch (error) {
      setProblem(`${appName(account.app)} is connected, but not named ${name}. ${errorText(error, "Name it under Apps.")}`);
    }
  }

  /** Gives the bots and automations of an account that stopped working a working one, then drops the old one. Answers whether it is gone. */
  async function move(account: AppConnection, from: string, joined?: string): Promise<boolean> {
    let gone = true;
    try {
      if (account.id !== from) {
        const { bots, automations } = await api.moveAppAccess({ from, to: account.id });
        const used = [bots.length && count(bots.length, "bot"), automations && count(automations, "automation")].filter(Boolean).join(" and ");
        setDone({ account, again: true, text: joined ?? `${appName(account.app)} works again${used ? `, also for the ${used} that used it` : ""}.` });
        report.current(await api.disconnectApp(from).catch(() => { gone = false; return api.apps(); }));
      } else setDone({ account, again: true, text: `${appName(account.app)} works again.` });
    } catch (error) {
      setProblem(`You are signed in, but your bots still use the old sign-in. ${errorText(error, "Try again.")}`);
      return false;
    }
    return gone;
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
      if (replaces) {
        const gone = await move(outcome, replaces);
        const kept = before.find((item) => item.id === replaces)?.alias;
        if (gone && kept && outcome.id !== replaces && !outcome.alias) await giveName(outcome, kept);
        return;
      }
      // The browser may sign in to the account that is already here. Then the new sign-in takes its place, so it is not listed twice.
      const twins = before.filter((item) => (item.status === "ACTIVE" || needsSignIn(item)) && sameLogin(item, outcome));
      if (twins.length) {
        let gone = true;
        for (const twin of twins) gone = await move(outcome, twin.id, `${outcome.identity} was already connected, so it stays one account. To add another, choose a different Google account when you sign in.`) && gone;
        const kept = twins.find((item) => item.alias)?.alias ?? name;
        if (gone && kept) await giveName(outcome, kept);
        return;
      }
      if (name) await giveName(outcome, name);
      setDone({ account: outcome, again: false, text: `${appName(app)} is connected.` });
    };
    timer = setTimeout(() => void check(), POLL_MS);
    return () => { live = false; clearTimeout(timer); };
    // Only a new sign-in starts a new watch.
  }, [api, waiting]);

  return { start, move, waiting: waiting?.app ?? "", again: Boolean(waiting?.replaces), naming: waiting?.name, starting, problem, done };
}
