// The text of a PowerPoint file, slide by slide in the order they are shown, with the speaker's notes.
import { cell, relations, xmlOf } from "./office.ts";
import { readXml } from "./xml.ts";
import { openZip } from "./zip.ts";

/** The paragraphs of a slide or its notes. A table's row is one line. */
function slideText(xml: string): string[] {
  const lines: string[] = [];
  let row: string[] | undefined;
  let paragraph = "";
  let inText = false;
  let field = "";
  for (const item of readXml(xml)) {
    if ("text" in item) { if (inText) paragraph += item.text; } else if ("open" in item) {
      if (item.open === "t") inText = !item.empty && field !== "slidenum";
      else if (item.open === "p") paragraph = "";
      else if (item.open === "br") paragraph += "\n";
      else if (item.open === "fld") field = item.attributes.type ?? "";
      else if (item.open === "tr") row = [];
      else if (item.open === "tc") row?.push("");
    } else if (item.close === "t") inText = false;
    else if (item.close === "fld") field = "";
    else if (item.close === "p") {
      if (row?.length) row[row.length - 1] += `${paragraph}\n`;
      else if (paragraph.trim()) lines.push(paragraph.trim());
    } else if (item.close === "tr" && row) { lines.push(`| ${row.map(cell).join(" | ")} |`); row = undefined; }
  }
  return lines;
}

export function slidesText(bytes: Buffer): string {
  const zip = openZip(bytes);
  const parts = relations(zip, "ppt/presentation.xml");
  const slides: string[] = [];
  for (const item of readXml(xmlOf(zip, "ppt/presentation.xml"))) {
    if ("open" in item && item.open === "sldId") slides.push(parts.get(item.attributes["r:id"] ?? "") ?? "");
  }
  return slides.map((part, index) => {
    const notes = [...relations(zip, part).values()].find((target) => target.startsWith("ppt/notesSlides/"));
    const said = notes ? slideText(xmlOf(zip, notes)) : [];
    return [`# Slide ${index + 1}`, ...slideText(xmlOf(zip, part)), ...(said.length ? [`Notes: ${said.join(" ")}`] : [])].join("\n");
  }).join("\n\n");
}
