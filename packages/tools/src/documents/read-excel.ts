// The sheets of an Excel file as rows of comma-separated values, with dates written as dates.
import { relations, xmlOf, type Zip } from "./office.ts";
import { readXml } from "./xml.ts";
import { openZip } from "./zip.ts";

/** More text than any reader of it uses. It is copied to the host's own memory, which must stay small whatever the file holds. */
export const MAX_TEXT = 8 * 1024 * 1024;
/** Rows a sheet shows at most. Spreadsheets can be formatted down to their last possible row. */
const MAX_ROWS = 20_000;
const MAX_COLUMNS = 200;

/** Column letters to a position: A is 0, AA is 26. */
const columnOf = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const quoted = (value: string) => /[",\n\r]/.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value;

/** Which cell styles show a number as a date or as a length of time, since the file stores only the number of days. */
function dateStyles(zip: Zip): ("date" | "length" | undefined)[] {
  const custom = new Map<string, string>();
  const styles: ReturnType<typeof dateStyles> = [];
  let inCells = false;
  for (const item of readXml(xmlOf(zip, "xl/styles.xml"))) {
    if ("close" in item) { if (item.close === "cellXfs") inCells = false; continue; }
    if (!("open" in item)) continue;
    if (item.open === "numFmt") custom.set(item.attributes.numFmtId ?? "", item.attributes.formatCode ?? "");
    else if (item.open === "cellXfs") inCells = !item.empty;
    else if (item.open === "xf" && inCells) {
      const id = item.attributes.numFmtId ?? "0";
      const shown = custom.get(id)?.replace(/"[^"]*"|\\./g, "");
      const date = shown === undefined ? /^(?:1[4-9]|2[0-2]|4[57])$/.test(id) : /[dmyhs]/i.test(shown.replace(/\[[^\]]*\]/g, ""));
      // Hours in brackets count on past 24, as in the total of a timesheet.
      styles.push(id === "46" || /\[(?:h+|m+|s+)\]/i.test(shown ?? "") ? "length" : date ? "date" : undefined);
    }
  }
  return styles;
}

/** A day count as a date. Only the part that was set: a whole day has no time, and less than one day has no date. */
function dateText(days: number, since1904: boolean): string {
  const at = new Date(Math.round((days + (since1904 ? 1_462 : 0) - 25_569) * 86_400) * 1_000);
  if (Number.isNaN(at.getTime())) return String(days);
  const [date, time] = at.toISOString().slice(0, 19).split("T") as [string, string];
  return days < 1 ? time : Number.isInteger(days) ? date : `${date} ${time}`;
}

/** A length of time in hours, minutes and seconds, such as 40:30:00. */
function lengthText(days: number): string {
  const seconds = Math.round(Math.abs(days) * 86_400);
  if (!Number.isFinite(seconds)) return String(days);
  return `${days < 0 ? "-" : ""}${Math.floor(seconds / 3_600)}:${[Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":")}`;
}

function sharedStrings(zip: Zip): string[] {
  const strings: string[] = [];
  let text = "";
  let inText = false;
  let phonetic = false;
  for (const item of readXml(xmlOf(zip, "xl/sharedStrings.xml"))) {
    if ("text" in item) { if (inText && !phonetic) text += item.text; } else if ("open" in item) {
      if (item.open === "si") text = "";
      else if (item.open === "t") inText = !item.empty;
      else if (item.open === "rPh") phonetic = !item.empty;
    } else if (item.close === "si") strings.push(text);
    else if (item.close === "t") inText = false;
    else if (item.close === "rPh") phonetic = false;
  }
  return strings;
}

export function excelText(bytes: Buffer): string {
  const zip = openZip(bytes);
  const strings = sharedStrings(zip);
  const dates = dateStyles(zip);
  const parts = relations(zip, "xl/workbook.xml");
  const sheets: { name: string; part: string; hidden: boolean }[] = [];
  let since1904 = false;
  for (const item of readXml(xmlOf(zip, "xl/workbook.xml"))) {
    if (!("open" in item)) continue;
    if (item.open === "workbookPr") since1904 = /^(?:1|true)$/.test(item.attributes.date1904 ?? "");
    if (item.open === "sheet") sheets.push({ name: item.attributes.name ?? "Sheet", part: parts.get(item.attributes["r:id"] ?? "") ?? "", hidden: (item.attributes.state ?? "visible") !== "visible" });
  }
  // A long text used by many cells makes a tiny file huge once it is written out.
  let room = MAX_TEXT;
  return sheets.map(({ name, part, hidden }) => {
    const rows: string[] = [];
    let row: string[] = [];
    let at = 0;
    let last = 0;
    let current = { column: 0, type: "", style: 0 };
    let value = "";
    /** Shown when a file made by another program has not been worked out yet. */
    let formula = "";
    let reading: "" | "value" | "formula" = "";
    let cut = false;
    for (const item of readXml(xmlOf(zip, part))) {
      if ("text" in item) { if (reading === "value") value += item.text; else if (reading) formula += item.text; continue; }
      if ("open" in item) {
        if (item.open === "row") { row = []; at = Number(item.attributes.r) || at + 1; }
        else if (item.open === "c") {
          current = { column: item.attributes.r ? columnOf(item.attributes.r) : row.length, type: item.attributes.t ?? "n", style: Number(item.attributes.s ?? 0) };
          value = formula = "";
        } else if (!item.empty && (item.open === "v" || item.open === "t")) reading = "value";
        else if (!item.empty && item.open === "f") reading = "formula";
        continue;
      }
      if (item.close === "v" || item.close === "t" || item.close === "f") reading = "";
      else if (item.close === "c" && (value || formula) && current.column < MAX_COLUMNS) {
        if (room <= 0) { cut = true; break; }
        while (row.length < current.column) { row.push(""); room--; }
        row[current.column] = quoted(value === "" ? `=${formula.replace(/_xlfn\.(?:_xlws\.)?/g, "")}` : current.type === "s" ? strings[Number(value)] ?? "" : current.type === "b" ? value === "1" ? "TRUE" : "FALSE"
          : current.type === "n" && dates[current.style] ? dates[current.style] === "length" ? lengthText(Number(value)) : dateText(Number(value), since1904) : value);
        room -= row[current.column]!.length + 1;
      } else if (item.close === "row") {
        if (rows.length >= MAX_ROWS) { cut = true; break; }
        if (!row.length) continue;
        // Empty rows stay, so a row is where the owner sees it. A long gap is one line.
        if (at - last > 100) rows.push(`[row ${at} is next]`);
        else for (let gap = last + 1; gap < at; gap++) rows.push("");
        rows.push(row.join(","));
        last = at;
      }
    }
    return `# Sheet: ${name}${hidden ? " (hidden)" : ""}\n${rows.join("\n") || "(empty)"}${cut ? `\n[the rows after this are left out: the sheet is too long]` : ""}`;
  }).join("\n\n");
}
