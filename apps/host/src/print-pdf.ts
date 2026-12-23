// Prints a page OpenDual wrote as a PDF, with a browser already on this computer. A fresh one each time, with nothing of
// the owner's or a bot's in it, no scripts and no way out to the network.
import { findBrowser, launchSettings } from "./browser.ts";

const TIMEOUT_MS = 30_000;

export function pdfPrinter(path = findBrowser()): ((html: string, signal: AbortSignal) => Promise<Uint8Array>) | undefined {
  if (!path) return undefined;
  return async (html, signal) => {
    const { chromium } = await import("playwright-core");
    signal.throwIfAborted();
    const browser = await chromium.launch({ ...launchSettings(path), timeout: TIMEOUT_MS }).catch((cause: unknown) => {
      throw new Error("The PDF could not be made, because the browser did not start. Save a Word file (.docx) instead.", { cause });
    });
    const stop = () => { void browser.close().catch(() => {}); };
    const limit = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
    limit.addEventListener("abort", stop, { once: true });
    try {
      const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: "load", timeout: TIMEOUT_MS });
      return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error("The PDF could not be made. Save a Word file (.docx) instead.", { cause });
    } finally {
      limit.removeEventListener("abort", stop);
      await browser.close().catch(() => {});
    }
  };
}
