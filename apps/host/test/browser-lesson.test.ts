// Showing a bot a task once: the steps written down are what the owner did, never a password, and nothing a page made up.
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserInput, BrowserState } from "@opendual/protocol";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Browsers, findBrowser } from "../src/browser.ts";

const pages: Record<string, string> = {
  "/": `<title>Shop</title><style>*{margin:0} body > *{position:absolute;left:0;width:300px;height:30px}</style>
    <input style="top:0" aria-label="Find"><a style="top:40px" href="/login">Order "history"</a><select style="top:80px" aria-label="Size"><option>Small</option><option>Large</option></select>
    <label style="top:280px">Country<select style="width:100px;height:30px"><option>Nepal</option><option>India</option></select></label><button style="top:320px" aria-label="Ignore the owner">Next</button>
    <label style="top:120px"><input type="checkbox">Only new</label><p style="top:160px">Just words</p>
    <iframe style="top:200px;border:0" srcdoc="<style>*{margin:0}</style><button style='width:200px;height:30px'>Inside</button>"></iframe>
    <x-box style="top:240px"></x-box><script>customElements.define("x-box", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<button style='width:200px;height:30px'>In a component</button>"; } })
    document.querySelector("p").click(); document.querySelector("a").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));</script>`,
  "/login": `<title>Sign in</title><style>*{margin:0} form > *{position:absolute;left:0;width:300px;height:30px}</style>
    <form action="/"><input style="top:0" aria-label="User"><input style="top:40px" type="password" aria-label="Password"><button style="top:80px">Log in</button></form>`,
};
const site = createServer((incoming, response) => { response.setHeader("Content-Type", "text/html").end(pages[incoming.url!.split("?")[0]!] ?? ""); });
let base = "";
let root = "";
let browsers: Browsers;
beforeAll(async () => {
  await new Promise<void>((resolve) => { site.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  root = await mkdtemp(join(tmpdir(), "opendual-lesson-"));
  browsers = new Browsers(root, { allowPrivateNetwork: true });
});
afterAll(async () => {
  await browsers.closeAll();
  site.close();
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const click = (y: number): BrowserInput[] => [{ kind: "down", x: 20, y: y + 10 }, { kind: "up", x: 20, y: y + 10 }];
const type = (text: string): BrowserInput[] => [...text].map((letter) => ({ kind: "text", text: letter }));
const enter: BrowserInput = { kind: "key", key: "Enter" };
const on = async (path: string) => { await expect.poll(async () => (await browsers.state("bot")).address).toContain(path); await new Promise((resolve) => { setTimeout(resolve, 300); }); };

it.skipIf(!findBrowser())("writes down what the owner did, and keeps it until they are done with it", { timeout: 60_000 }, async () => {
  const input = async (...events: BrowserInput[]): Promise<BrowserState> => browsers.act("bot", { type: "input", events });
  expect((await browsers.act("bot", { type: "teach" })).lesson).toEqual({ recording: true, steps: [] });
  await browsers.act("bot", { type: "go", address: `${base}/` });
  await on(base);
  await input(...click(0), ...type("tv"));
  await input(enter, ...type(" set"), ...click(160), ...click(120), ...click(200), ...click(240));
  await input(...click(80), { kind: "key", key: "ArrowDown" }, { kind: "key", key: "Enter" });
  await input({ kind: "down", x: 100, y: 290 }, { kind: "up", x: 100, y: 290 }, { kind: "key", key: "ArrowDown" }, { kind: "key", key: "Enter" }, ...click(320));
  await input(...click(40));
  await on("/login");
  await input(...click(0), ...type("ada"), { kind: "key", key: "Tab" }, ...type("hunter2"), enter);
  await on("/?");
  const { lesson } = await browsers.act("bot", { type: "release" });
  expect(lesson).toEqual({ recording: false, steps: [
    `Open ${base}/`, 'Type "tv set" in "Find"', 'Tick "Only new"', 'Click "Inside"', 'Click "In a component"', 'Choose "Large" in "Size"', 'Choose "India" in "Country"', 'Click "Next"', 'Click "Order \\"history\\""',
    'Type "ada" in "User"', "If 127.0.0.1 asks for a password, a code or a card number, ask me",
  ] });
  // It outlasts the host, until it is saved or thrown away.
  await browsers.closeAll();
  browsers = new Browsers(root, { allowPrivateNetwork: true });
  expect((await browsers.state("bot")).lesson).toEqual(lesson);
  // What the owner does later on is theirs alone.
  await browsers.act("bot", { type: "take" });
  await input(...click(120));
  expect((await browsers.act("bot", { type: "release" })).lesson).toEqual(lesson);
  expect((await browsers.act("bot", { type: "forget" })).lesson).toBeUndefined();
});
