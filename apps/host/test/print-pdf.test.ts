import { documentText } from "@opendual/tools/documents";
import { expect, it } from "vitest";
import { findBrowser } from "../src/browser.ts";
import { pdfPrinter } from "../src/print-pdf.ts";

it("offers no PDF without a browser", () => { expect(pdfPrinter("")).toBeUndefined(); });

it.skipIf(!findBrowser())("prints a page as a PDF, without running what is in it", async () => {
  const bytes = await pdfPrinter()!("<h1>Offer</h1><p id='a'>For Priya</p><script>a.textContent = 'changed'</script>", AbortSignal.timeout(30_000));
  expect(await documentText(bytes, ".pdf")).toBe("# Page 1\nOffer\nFor Priya");
  await expect(pdfPrinter()!("<p>x", AbortSignal.abort())).rejects.toThrow();
}, 40_000);
