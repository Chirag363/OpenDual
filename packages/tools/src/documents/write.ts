// Makes the documents a bot saves: Word, PDF and PowerPoint from Markdown, Excel from comma-separated rows.
import { untouched } from "./office.ts";
import type { DocumentKind } from "./read.ts";
import { writeExcel } from "./write-excel.ts";
import { printPage } from "./write-html.ts";
import { writeSlides } from "./write-slides.ts";
import { writeWord } from "./write-word.ts";

/** Prints a page of HTML as a PDF. Only the host can, with a browser of this computer. */
export type PrintPdf = (html: string, signal: AbortSignal) => Promise<Uint8Array>;

/** The last line of a PDF made here. A program that saves the file again writes after it or drops it. */
const PDF_MARK = "\n%Made by OpenDual\n";

export async function writeDocument(kind: DocumentKind, content: string, printPdf: PrintPdf | undefined, signal: AbortSignal): Promise<Buffer> {
  if (!content.trim()) throw new Error("The document would be empty.");
  if (kind === ".docx") return writeWord(content);
  if (kind === ".xlsx") return writeExcel(content);
  if (kind === ".pptx") return writeSlides(content);
  if (!printPdf) throw new Error("A PDF needs Brave, Google Chrome or Microsoft Edge on this computer, and there is none. Save a Word file (.docx) instead.");
  return Buffer.concat([await printPdf(printPage(content), signal), Buffer.from(PDF_MARK)]);
}

/** Whether OpenDual made this document and nobody has saved it since. */
export const madeHere = (bytes: Buffer, kind: DocumentKind): boolean => kind === ".pdf" ? bytes.subarray(-PDF_MARK.length).toString("latin1") === PDF_MARK : untouched(bytes);
