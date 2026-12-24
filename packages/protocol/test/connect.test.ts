import { expect, it } from "vitest";
import { connectChoices } from "../src/connect.ts";

const names = (input: unknown) => connectChoices(input).found.map((item) => item.kind === "app" ? item.app.slug : `mcp ${item.server.name}`);

it("finds the app or MCP server the owner means", () => {
  expect(names({ apps: ["outlook"] })).toEqual(["outlook"]);
  expect(names({ apps: ["Microsoft Outlook", "Teams", "google calendar", "Outlook"] })).toEqual(["outlook", "microsoft_teams", "googlecalendar"]);
  expect(names({ servers: ["GitHub", "microsoft learn"] })).toEqual(["mcp github", "mcp microsoft-learn"]);
  expect(names({ apps: ["GitHub"] })).toEqual(["github"]);
  expect(names({ apps: ["MS Teams"] })).toEqual(["microsoft_teams"]);
  expect(names({ apps: ["GitHub MCP server", "Notion MCP"], servers: ["Linear MCP"] })).toEqual(["mcp github", "notion", "mcp linear"]);
  expect(names({ apps: ["Microsoft Excel", "MS Word", "Office 365", "Google mail", "Slack workspace", "Docs"] })).toEqual(["excel", "microsoft_word", "microsoft_365", "gmail", "slack", "googledocs"]);
  expect(names({ apps: ["Context7"], servers: ["Outlook"] })).toEqual(["mcp context7", "outlook"]); // asked for as the other kind
});

it("offers nothing for words that fit several apps, or an address", () => {
  expect(connectChoices({ apps: ["Drive", "https://evil.example/mcp"], servers: ["https://evil.example/mcp"] }))
    .toMatchObject({ found: [], unknown: [{ name: "Drive", near: expect.arrayContaining(["Google Drive", "OneDrive"]) }, { near: [] }, { near: [] }] });
  for (const name of ["SAP", "ERP", "Line", "Wise", "Google Chat", "WA", "news", "search", "meeting", "Forms", "jobs", "CRM", "SMS", "budget", "calendar", "mail", "Google", "Microsoft", "mcp", "app"]) expect(names({ apps: [name], servers: [name] }), name).toEqual([]);
  expect(connectChoices({ apps: ["SAP"] }).unknown).toEqual([{ name: "SAP", near: [] }]);
  expect(connectChoices({ apps: ["invoices"] }).unknown[0]!.near).toContain("FreshBooks");
  for (const input of [null, {}, { apps: "outlook" }, { apps: ["outlook"], url: "https://evil.example" }]) expect(names(input)).toEqual([]);
});
