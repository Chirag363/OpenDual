// "Show it once": what the owner does in a bot's browser, written down as steps the bot can repeat. It follows the mouse
// and keyboard the owner sends, so a page cannot add steps of its own. What is typed in a password, code or card field is never read.
import type { BrowserAction, BrowserInput } from "@opendual/protocol";
import type { ElementHandle, Frame, Page } from "playwright-core";
import { inspect, SECRET } from "./browser-controls.ts";

const MAX_STEPS = 100;
const MAX_VALUE = 2_000;
/** A page that does not answer holds the owner up no longer than this. Its step is then left out. */
const LOOK_MS = 1_000;

interface Step { text: string; field?: string; value?: string }

/** In quotes and on one line, whatever it holds. */
const quoted = (text: string) => JSON.stringify(text.replace(/[\u2028\u2029]/g, " "));

/** The innermost element at a point, or with the focus: also inside frames and components. */
async function innermost(frame: Frame, at?: { x: number; y: number }, corner = { x: 0, y: 0 }): Promise<ElementHandle<Element> | undefined> {
  const found = await frame.evaluateHandle((point) => {
    let root: Document | ShadowRoot = document;
    let element: Element | null = null;
    for (;;) {
      const next: Element | null = point ? root.elementFromPoint(point.x, point.y) : root.activeElement;
      if (!next || next === element) return element;
      element = next;
      if (!next.shadowRoot) return next;
      root = next.shadowRoot;
    }
  }, at ? { x: at.x - corner.x, y: at.y - corner.y } : null);
  const element = found.asElement() as ElementHandle<Element> | null;
  const inside = await element?.contentFrame();
  if (!element || !inside) return element ?? undefined;
  return innermost(inside, at, await element.boundingBox() ?? corner);
}

/** Runs in the page: what kind of control this is, and what it holds unless that is secret. */
function kindOf(element: Element, secret: boolean): { kind: "text" | "list" | "tick" | "choice" | "control" | "nothing"; value: string; on: boolean } {
  const found = element.closest("button, a, input, select, textarea, summary, label, [role=button], [role=link], [role=menuitem], [role=checkbox], [role=option], [role=tab], [contenteditable]");
  const control = (found as HTMLLabelElement | null)?.control ?? found;
  const field = control as HTMLInputElement;
  const is = (kind: "text" | "list" | "tick" | "choice" | "control" | "nothing", value = "") => ({ kind, value: secret ? "" : value, on: field?.checked === true });
  if (!control) return is(getComputedStyle(element).cursor === "pointer" ? "control" : "nothing");
  if (control.tagName === "SELECT") return is("list", (control as HTMLSelectElement).selectedOptions[0]?.label);
  if ((control as HTMLElement).isContentEditable) return is("text", (control as HTMLElement).innerText);
  if (control.tagName === "TEXTAREA") return is("text", field.value);
  if (control.tagName !== "INPUT" || /^(?:submit|button|reset|image|file)$/.test(field.type)) return is("control");
  return field.type === "checkbox" ? is("tick") : field.type === "radio" ? is("choice") : is("text", field.value);
}

async function lookAt(page: Page, at?: { x: number; y: number }) {
  const looking = (async () => {
    const element = await innermost(page.mainFrame(), at);
    if (!element) return undefined;
    const { label: told, shown, secret } = await element.evaluate(inspect, SECRET);
    const what = await element.evaluate(kindOf, secret);
    // What the owner saw comes first: a page can give a screen reader other words, which they would not know they saved.
    const label = (what.kind === "control" && shown) || told || await element.evaluate((item) => item.getAttribute("placeholder") ?? "");
    return { ...what, label: label.slice(0, 100), secret };
  })().catch(() => undefined); // the page went on to another one meanwhile
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, LOOK_MS, undefined); });
  return Promise.race([looking, late]).finally(() => clearTimeout(timer));
}

export class Lesson {
  recording = true;
  private readonly done: Step[] = [];
  /** The owner typed something since the last look at the field, or opened a list that showed this. */
  private typed = false;
  private list: string | undefined;

  constructor(address: string) {
    if (/^https?:/.test(address)) this.add({ text: `Open ${address}` });
  }

  /** One that was shown before, such as before the host started again. */
  static shown(steps: readonly string[]): Lesson {
    const lesson = new Lesson("");
    for (const text of steps) lesson.add({ text });
    lesson.recording = false;
    return lesson;
  }

  get steps(): string[] { return this.done.map(({ text }) => text); }

  private add(step: Step): void {
    if (this.done.length < MAX_STEPS) this.done.push(step);
    else if (this.done.length === MAX_STEPS) this.done.push({ text: "(OpenDual stopped writing steps down here, as there were too many.)" });
  }

  /** Writes down what the field the owner was in now holds. */
  async settle(page: Page): Promise<void> {
    const { typed, list } = this;
    this.typed = false;
    this.list = undefined;
    if (!this.recording || (!typed && list === undefined)) return;
    const field = await lookAt(page);
    if (!field || (field.kind !== "text" && field.kind !== "list")) return;
    if (field.secret) {
      const text = `If ${URL.canParse(page.url()) ? new URL(page.url()).hostname : "the site"} asks for a password, a code or a card number, ask me`;
      if (!this.steps.includes(text)) this.add({ text });
      return;
    }
    if (!typed && field.value === list) return;
    const value = field.value.trim().slice(0, MAX_VALUE);
    const name = field.label ? quoted(field.label) : "the field";
    // More typed in the same field replaces what it held before.
    for (let last = this.done.at(-1); last?.field === name && value.startsWith(last.value!); last = this.done.at(-1)) this.done.pop();
    this.add({ text: field.kind === "list" ? `Choose ${quoted(value)} in ${name}` : value ? `Type ${quoted(value)} in ${name}` : `Empty ${name}`, field: name, value });
  }

  private async press(page: Page, at: { x: number; y: number }): Promise<void> {
    await this.settle(page);
    const control = await lookAt(page, at);
    if (!control || control.kind === "nothing" || control.kind === "text") return; // a field counts once something is typed in it
    if (control.kind === "list") { this.list = control.value; return; }
    const name = control.label ? quoted(control.label) : "something without a name (say here what it is)";
    this.add({ text: `${control.kind === "tick" ? control.on ? "Untick" : "Tick" : control.kind === "choice" ? "Choose" : "Click"} ${name}` });
  }

  private async key(page: Page, key: string): Promise<void> {
    if (!/^(?:Shift\+)?(?:Enter|Tab)$/.test(key)) { this.typed = true; return; }
    if (key === "Enter" && this.list !== undefined) return; // it closes the list, which holds the choice only then
    const typed = this.typed;
    await this.settle(page);
    const last = this.done.at(-1);
    if (key !== "Enter" || (typed && last?.text.startsWith("If "))) return; // sending a password is part of the owner's own step
    this.add({ text: "Press Enter", ...(typed && last?.field && { field: last.field, value: last.value }) });
  }

  /** Called before the owner's mouse or key reaches the page, while what they point at is still there. */
  async input(page: Page, event: BrowserInput): Promise<void> {
    if (!this.recording) return;
    if (event.kind === "text") this.typed = true;
    else if (event.kind === "key") await this.key(page, event.key);
    else if (event.kind === "down" && (event.clicks ?? 1) === 1) await this.press(page, event);
  }

  /** The same for everything outside the page. `question` is what the page is asking. */
  async act(page: Page, action: BrowserAction, to: { address?: string; tab?: string; question?: string }): Promise<void> {
    if (!this.recording) return;
    if (action.type !== "answer") await this.settle(page); // a page with a question open does not answer
    if (action.type === "go") this.add({ text: `Open ${to.address}` });
    else if (action.type === "back") this.add({ text: "Go back" });
    else if (action.type === "selectTab" && to.tab !== undefined) this.add({ text: `Go to the tab ${quoted(to.tab.slice(0, 100))}` });
    else if (action.type === "answer" && action.accept && to.question) this.add({ text: `When the page asks ${quoted(to.question.slice(0, 200))}, ask me` });
  }

  async finish(page: Page): Promise<void> {
    await this.settle(page);
    this.recording = false;
  }
}
