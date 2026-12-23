import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { appGroups, catalogApps, findApps, popularApps } from "../src/renderer/app-catalog.ts";
import { appName } from "../src/renderer/app-name.ts";
import { AppsSection } from "../src/renderer/apps.tsx";
import { logoOf } from "../src/renderer/logo.tsx";
import { McpSection } from "../src/renderer/mcp.tsx";
import { findServers, mcpPresets, presetLogo, presetOf } from "../src/renderer/mcp-catalog.ts";

it("has every app once, each with a logo", () => {
  expect(appGroups.flatMap(({ apps }) => apps)).toHaveLength(catalogApps.size);
  expect([...catalogApps.keys()].filter((slug) => !logoOf(slug))).toEqual([]);
  expect(popularApps.filter((slug) => !catalogApps.has(slug))).toEqual([]);
});

it("finds apps by name first, then by what they do", () => {
  expect(findApps("drop")[0]).toMatchObject({ slug: "dropbox" });
  expect(findApps("google cal").map(({ slug }) => slug)).toContain("googlecalendar");
  expect(findApps("invoices").map(({ slug }) => slug)).toContain("freshbooks");
  expect(findApps("no such app")).toEqual([]);
  expect(appName("microsoft_teams")).toBe("Microsoft Teams");
  expect(appName("brand_new")).toBe("Brand New");
});

it("has a logo and a safe address for every MCP server", () => {
  expect(mcpPresets.filter((preset) => !logoOf(presetLogo(preset)))).toEqual([]);
  for (const { name, url, token, tokenUrl } of mcpPresets) {
    expect(name).toMatch(/^[A-Za-z0-9-]{1,32}$/); // what the host accepts
    if (url) expect(new URL(url).protocol).toBe("https:");
    if (token !== "none") expect(tokenUrl, name).toMatch(/^https:/);
  }
  expect(findServers("payments").map(({ name }) => name)).toEqual(["stripe"]);
  expect(presetOf("https://mcp.stripe.com")?.name).toBe("stripe");
  expect(presetOf("https://example.com/stripe", "stripe")).toBeUndefined();
  // OpenMeet runs wherever its owner put it, so it is known by its name.
  expect(presetOf("https://meet.example.com/mcp", "openmeet")?.title).toBe("OpenMeet");
});

it("puts the search above the lists on both screens", () => {
  for (const [html, first] of [[renderToStaticMarkup(<AppsSection api={{} as DesktopApi} />), "Gmail"], [renderToStaticMarkup(<McpSection api={{} as DesktopApi} />), "Exa"]] as const) {
    expect(html.indexOf('type="search"')).toBeGreaterThan(0);
    if (first === "Gmail") expect(html).toMatch(/<button[^>]*aria-label="Connect Gmail"[^>]*disabled/); // the accounts are not read yet
    expect(html.indexOf('type="search"')).toBeLessThan(html.indexOf(`>${first}<`));
  }
});
