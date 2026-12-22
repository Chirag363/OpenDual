import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_COUNTERPART_ID, type CounterpartProfile } from "@opendual/protocol";
import type { AppConnection, DesktopApi } from "../src/shared/bridge.ts";
import { botsFor } from "../src/renderer/app-bots.tsx";
import { signInOutcome } from "../src/renderer/app-sign-in.ts";
import { AppCard } from "../src/renderer/apps.tsx";

const account = (id: string, status = "ACTIVE", app = "gmail"): AppConnection => ({ id, app, status, alias: null });

it("waits for the new sign-in, not for an account that was already there", () => {
  const before = [account("first"), account("old", "EXPIRED")];
  expect(signInOutcome("gmail", before, before)).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("next", "INITIATED")])).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("other", "ACTIVE", "slack")])).toBeUndefined();
  expect(signInOutcome("gmail", before, [...before, account("next")])).toMatchObject({ id: "next" });
  expect(signInOutcome("gmail", before, [account("first"), account("old")])).toMatchObject({ id: "old" });
  expect(signInOutcome("gmail", before, [...before, account("next", "FAILED")])).toBe("failed");
  // Signing in to "old" again: a tab left open for another account must not become its replacement.
  const open = [...before, account("personal", "INITIATED")];
  expect(signInOutcome("gmail", open, [...before, account("personal")], "old")).toBeUndefined();
  expect(signInOutcome("gmail", open, [...before, account("personal"), account("next")], "old")).toMatchObject({ id: "next" });
  expect(signInOutcome("gmail", open, [account("first"), account("old")], "old")).toMatchObject({ id: "old" });
});

it("offers to sign in again when an app stopped working, instead of looking never connected", () => {
  const card = (connections: AppConnection[]) => renderToStaticMarkup(<AppCard api={{} as DesktopApi} app={{ slug: "gmail", name: "Gmail", about: "Read and send email" }}
    connections={connections} busy={false} waiting={false} connect={() => {}} again={() => {}} move={() => {}} remove={() => {}} />);
  expect(card([])).toContain(">Connect<");
  expect(card([])).toContain('aria-label="Connect Gmail"');
  expect(card([account("old", "EXPIRED")])).toContain("Sign in again");
  expect(card([account("old", "EXPIRED")])).not.toContain(">Connect<");
  expect(card([account("old", "EXPIRED"), account("next")])).toContain("Use the connected account instead"); // a sign-in that was interrupted
  expect(card([account("one"), account("two")])).toContain("2 accounts connected");
});

it("lists the bots an app suits first, and leaves out the Dual and archived ones", () => {
  const bot = (id: string, templateId: string, status: "active" | "archived" = "active") => ({ id, name: id, templateId, status }) as CounterpartProfile;
  const listed = botsFor("googlecalendar", [bot(DEFAULT_COUNTERPART_ID, "personal"), bot("coder", "code-reviewer"), bot("gone", "weekly-planner", "archived"), bot("planner", "weekly-planner")],
    new Map([["weekly-planner", ["Google Calendar", "Gmail"]], ["code-reviewer", ["GitHub"]]]));
  expect(listed.map(({ bot: { id }, suited }) => [id, suited])).toEqual([["planner", true], ["coder", false]]);
});
