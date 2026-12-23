import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_COUNTERPART_ID, otherLogin, sameLogin, type CounterpartProfile } from "@opendual/protocol";
import type { AppConnection, DesktopApi } from "../src/shared/bridge.ts";
import { botsFor } from "../src/renderer/app-bots.tsx";
import { appAccountName } from "../src/renderer/app-name.ts";
import { accountChanges, inTurn, signInOutcome } from "../src/renderer/app-sign-in.ts";
import { AppCard, ConnectedApp } from "../src/renderer/apps.tsx";

const account = (id: string, status = "ACTIVE", app = "gmail"): AppConnection => ({ id, app, status, alias: null });

it("waits for the new sign-in, not for an account that was already there", () => {
  const before = [account("first"), account("old", "EXPIRED")];
  expect(signInOutcome("gmail", before, before)).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("next", "INITIATED")])).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("other", "ACTIVE", "slack")])).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("next")])).toMatchObject({ id: "next" });
  expect(signInOutcome("gmail", before, [account("first"), account("old")])).toMatchObject({ id: "old" });
  expect(signInOutcome("gmail", before, [...before, account("next", "FAILED")])).toBe("failed");
  // A name goes only to a new account, never to an old one that starts working meanwhile.
  expect(signInOutcome("gmail", before, [account("first"), account("old")], undefined, true)).toBeUndefined();
  expect(signInOutcome("gmail", before, [account("first"), account("old"), account("next")], undefined, true)).toMatchObject({ id: "next" });
  // Signing in to "old" again: a tab left open for another account must not become its replacement.
  const open = [...before, account("personal", "INITIATED")];
  expect(signInOutcome("gmail", open, [...before, account("personal")], "old")).toBeUndefined();
  expect(signInOutcome("gmail", open, [...before, account("personal"), account("next")], "old")).toMatchObject({ id: "next" });
  expect(signInOutcome("gmail", open, [account("first"), account("old")], "old")).toMatchObject({ id: "old" });
});

it("keeps a connected app to its name, and speaks up only when something is wrong", () => {
  const row = (connections: AppConnection[], fresh?: string) => renderToStaticMarkup(<ConnectedApp api={{} as DesktopApi} app={{ slug: "gmail", name: "Gmail", about: "Read and send email" }}
    connections={connections} busy={false} fresh={fresh} connect={() => {}} rename={async () => true} again={() => {}} move={() => {}} join={() => {}} remove={() => {}} />);
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const named = (id: string, alias: string, status?: string) => ({ ...account(id, status), alias });
  expect(text(row([account("one")]))).toBe("Gmail");
  expect(text(row([account("one"), account("two")]))).toBe("Gmail 2 accounts");
  expect(text(row([account("old", "EXPIRED")]))).toBe("Gmail Sign in again");
  expect(text(row([account("old", "EXPIRED"), account("next")]))).toBe("Gmail Sign-in expired");
  const open = text(row([named("old", "Home", "EXPIRED"), { ...named("next", "Work"), identity: "asha@example.com" }], "next")); // opens by itself once connected
  expect(open).toContain("Home Expired Sign in again Switch to Work");
  expect(open).toContain("Work asha@example.com");
  expect(open).toContain("without asking");
  expect(text(row([account("ca_1111"), account("ca_2222")], "ca_2222"))).toContain("Account 1111 Account 2222"); // no names, still told apart
});

it("names an account only when the app has another one", () => {
  const work = { ...account("ca_1111"), alias: "Work" }, home = { ...account("ca_2222"), identity: "asha@example.com" };
  expect(appAccountName(work, [work, account("ca_3", "ACTIVE", "slack"), account("ca_4", "INITIATED")])).toBe("Gmail");
  expect([work, home].map((item) => appAccountName(item, [work, home]))).toEqual(["Gmail · Work", "Gmail · asha@example.com"]);
});

it("offers to keep one when the same Google account is connected twice", () => {
  const login = (id: string, identity: string, app = "gmail") => ({ ...account(id, "ACTIVE", app), identity });
  expect(sameLogin(login("a", "asha@example.com"), login("b", "Asha@example.com"))).toBe(true);
  expect(sameLogin(login("a", "asha@example.com"), login("b", "work@example.com"))).toBe(false);
  expect(sameLogin(login("a", "asha@example.com", "slack"), login("b", "asha@example.com", "slack"))).toBe(false); // two workspaces
  expect(sameLogin(account("a"), account("b"))).toBe(false); // not known who they are
  expect(sameLogin(login("a", "Asha @ Acme"), login("b", "Asha @ Acme"))).toBe(false); // a name, not an address
  expect(otherLogin(login("a", "asha@example.com"), login("b", "work@example.com"))).toBe(true);
  expect(otherLogin(login("a", "asha@example.com"), account("b"))).toBe(false);
  const row = (connections: AppConnection[]) => renderToStaticMarkup(<ConnectedApp api={{} as DesktopApi} app={{ slug: "gmail", name: "Gmail", about: "" }} connections={connections} busy={false} fresh="a"
    connect={() => {}} rename={async () => true} again={() => {}} move={() => {}} join={() => {}} remove={() => {}} />);
  expect(row([login("a", "asha@example.com"), login("b", "asha@example.com")])).toContain("Keep one");
  expect(row([login("a", "asha@example.com"), login("b", "work@example.com")])).not.toContain("Keep one");
});

it("changes accounts one at a time, also after one failed", async () => {
  const { ended } = accountChanges();
  const steps: string[] = [];
  const work = (name: string, fails = false) => () => {
    steps.push(`${name} starts`);
    return Promise.resolve().then(() => { steps.push(`${name} ends`); if (fails) throw new Error(name); });
  };
  const first = inTurn("gmail", work("a", true));
  const second = inTurn("slack", work("b"));
  expect(accountChanges().apps).toEqual(["gmail", "slack"]); // every screen keeps both from being touched
  await Promise.all([expect(first).rejects.toThrow("a"), second]);
  expect(accountChanges()).toEqual({ apps: [], ended: ended + 2 });
  expect(steps).toEqual(["a starts", "a ends", "b starts", "b ends"]);
});

it("connects an app from its card", () => {
  const html = renderToStaticMarkup(<AppCard app={{ slug: "gmail", name: "Gmail", about: "Read and send email" }} busy={false} waiting={false} connect={() => {}} />);
  expect(html).toContain('aria-label="Connect Gmail"');
});

it("lists the bots an app suits first, and leaves out the Dual and archived ones", () => {
  const bot = (id: string, templateId: string, status: "active" | "archived" = "active") => ({ id, name: id, templateId, status }) as CounterpartProfile;
  const listed = botsFor("googlecalendar", [bot(DEFAULT_COUNTERPART_ID, "personal"), bot("coder", "code-reviewer"), bot("gone", "weekly-planner", "archived"), bot("planner", "weekly-planner")],
    new Map([["weekly-planner", ["Google Calendar", "Gmail"]], ["code-reviewer", ["GitHub"]]]));
  expect(listed.map(({ bot: { id }, suited }) => [id, suited])).toEqual([["planner", true], ["coder", false]]);
});
