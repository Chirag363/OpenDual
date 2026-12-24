import { expect, it } from "vitest";
import { connectChoices } from "../src/connect.ts";

const names = (input: unknown) => connectChoices(input).found.map((item) => item.kind === "app" ? item.app.slug : `mcp ${item.server.name}`);

it("finds the app or MCP server the owner means", () => {
  expect(names({ apps: ["outlook"] })).toEqual(["outlook"]);
  expect(names({ apps: ["Microsoft Outlook", "Teams", "google calendar", "Outlook"] })).toEqual(["outlook", "microsoft_teams", "googlecalendar"]);
  expect(names({ servers: ["GitHub", "microsoft learn"] })).toEqual(["mcp github", "mcp microsoft-learn"]);
  expect(names({ apps: ["GitHub"] })).toEqual(["github"]);
  expect(names({ apps: ["Context7"], servers: ["Outlook"] })).toEqual(["mcp context7", "outlook"]); // asked for as the other kind
});

it("offers nothing for words that fit several apps, or an address", () => {
  expect(connectChoices({ apps: ["Drive", "https://evil.example/mcp"], servers: ["https://evil.example/mcp"] }))
    .toEqual({ found: [], unknown: ["Drive", "https://evil.example/mcp", "https://evil.example/mcp"] });
  for (const input of [null, {}, { apps: "outlook" }, { apps: ["outlook"], url: "https://evil.example" }]) expect(names(input)).toEqual([]);
});
