// The text of a Word file: headings, lists and tables as Markdown.
import { cell, xmlOf } from "./office.ts";
import { readXml } from "./xml.ts";
import { openZip } from "./zip.ts";

export function wordText(bytes: Buffer): string {
  const zip = openZip(bytes);
  const lines: string[] = [];
  /** Tables can hold tables. Each has the cells of its row so far, and whether the line under its header is there. */
  const tables: { row: string[]; headed: boolean }[] = [];
  let paragraph = "";
  let mark = "";
  /** What was read of the paragraphs around this one: a text box sits inside a paragraph and has its own. */
  const around: { paragraph: string; mark: string }[] = [];
  let inText = false;
  /** Older copies of a text box, for programs that cannot show it. They would repeat its text. */
  let copies = 0;
  for (const item of readXml(xmlOf(zip, "word/document.xml"))) {
    if ("open" in item && item.open === "Fallback") copies++;
    if (copies) { if ("close" in item && item.close === "Fallback") copies--; continue; }
    if ("text" in item) { if (inText) paragraph += item.text; continue; }
    if ("open" in item) {
      const { open, attributes } = item;
      if (open === "t") inText = !item.empty;
      else if (open === "tab") paragraph += "\t";
      else if (open === "br" || open === "cr") paragraph += "\n";
      else if (open === "p") { around.push({ paragraph, mark }); paragraph = ""; mark = ""; }
      else if (open === "pStyle") mark = /^Title$/i.test(attributes["w:val"] ?? "") ? "# " : /^Heading([1-6])/i.exec(attributes["w:val"] ?? "")?.[1]?.replace(/./, (level) => `${"#".repeat(Number(level))} `) ?? mark;
      else if (open === "numPr") mark ||= "- ";
      else if (open === "ilvl" && mark === "- ") mark = `${"  ".repeat(Math.min(8, Number(attributes["w:val"]) || 0))}- `;
      else if (open === "tbl") tables.push({ row: [], headed: false });
      else if (open === "tr") { if (tables.length) tables.at(-1)!.row = []; }
      else if (open === "tc") tables.at(-1)?.row.push("");
      continue;
    }
    const table = tables.at(-1);
    if (item.close === "t") inText = false;
    else if (item.close === "p") {
      if (table?.row.length) table.row[table.row.length - 1] += `${paragraph}\n`;
      else lines.push(paragraph.trim() ? mark + paragraph : "");
      ({ paragraph, mark } = around.pop() ?? { paragraph: "", mark: "" });
    } else if (item.close === "tr" && table) {
      const line = `| ${table.row.map(cell).join(" | ")} |`;
      const outer = tables.at(-2);
      if (outer?.row.length) outer.row[outer.row.length - 1] += `${table.row.map(cell).join(", ")}\n`;
      else lines.push(line, ...(table.headed ? [] : [`|${" --- |".repeat(table.row.length)}`]));
      table.headed = true;
    } else if (item.close === "tbl") { tables.pop(); if (!tables.length) lines.push(""); }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
