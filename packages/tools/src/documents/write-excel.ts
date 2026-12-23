// An Excel file from comma-separated rows, with numbers, dates and formulas Excel can work with.
import { HEAD, relationships, start, types } from "./office.ts";
import { escapeXml as x } from "./xml.ts";
import { writeZip } from "./zip.ts";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const SHEET = /^# Sheet: *(.+)$/;

/** The rows of comma-separated text. A quoted value can hold commas, quotes and new lines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  const part = /("(?:[^"]|"")*"|[^,\r\n]*)(,|\r?\n|\r|$)/y;
  while (part.lastIndex < text.length) {
    const at = part.lastIndex;
    const match = part.exec(text);
    if (!match) { // a quote in the middle of a value, which is taken as it is
      const end = text.slice(at).search(/[,\n]/);
      rows.at(-1)!.push(end < 0 ? text.slice(at) : text.slice(at, at + end));
      if (end < 0) break;
      if (text[at + end] === "\n") rows.push([]);
      part.lastIndex = at + end + 1;
      continue;
    }
    const [, value = "", then] = match;
    rows.at(-1)!.push(value.startsWith("\"") ? value.slice(1, -1).replaceAll("\"\"", "\"") : value.trim());
    if (then !== ",") { if (part.lastIndex >= text.length) break; rows.push([]); }
  }
  return rows.filter((row) => row.some(Boolean) || rows.length > 1).map((row) => row.length === 1 && !row[0] ? [] : row);
}

const letters = (column: number): string => (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + column % 26);

/** A formula that only calculates. One that reaches a web address, another file or another program stays text, as a page could have written it. */
const calculates = (formula: string) => !/\b(?:WEBSERVICE|HYPERLINK|IMAGE|RTD|CALL|REGISTER|EXEC|FILTERXML|SQL\.REQUEST)\b|[|[\]]|:\/\/|\\\\/i.test(formula);

/** What a value is to Excel, and how it is shown. */
function typed(value: string): { number: number; format: string } | undefined {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) {
    const at = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    if (new Date(at).toISOString().startsWith(value) && Number(date[1]) > 1900) return { number: at / 86_400_000 + 25_569, format: "yyyy-mm-dd" };
  }
  // Long numbers and ones that start with 0 are ids, phone numbers and postal codes.
  const match = /^(-?)([₹$€£]?) ?((?:0|[1-9]\d{0,14})|[1-9]\d{0,2}(?:,\d{2,3})+)(\.\d{1,10})?(%?)$/.exec(value);
  if (!match) return undefined;
  const [, minus, sign = "", whole = "", rest = "", percent] = match;
  const number = Number(`${minus}${whole.replaceAll(",", "")}${rest}`);
  const decimals = rest && `.${"0".repeat(rest.length - 1)}`;
  if (percent) return { number: number / 100, format: `0${decimals}%` };
  // India groups by lakh, which Excel shows only with a format for each size.
  const lakh = sign === "₹" || /,\d{2},/.test(whole);
  const grouped = lakh ? `[>=10000000]${sign && `"${sign}"`}##\\,##\\,##\\,##0${decimals};[>=100000]${sign && `"${sign}"`}##\\,##\\,##0${decimals};${sign && `"${sign}"`}##,##0${decimals}` : `${sign && `"${sign}"`}#,##0${decimals}`;
  return { number, format: sign || whole.includes(",") ? grouped : "General" };
}

/** Names a sheet the way Excel allows, and no two the same. */
function sheetName(wanted: string, taken: Set<string>): string {
  const base = wanted.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Sheet";
  let name = base;
  for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${base.slice(0, 27)} ${copy}`;
  taken.add(name.toLowerCase());
  return name;
}

export function writeExcel(text: string): Buffer {
  const sheets: { name: string; csv: string[] }[] = [];
  const taken = new Set<string>();
  for (const line of text.replace(/^\ufeff/, "").split("\n")) {
    const named = SHEET.exec(line.trim());
    if (named) sheets.push({ name: sheetName(named[1]!, taken), csv: [] });
    else if (sheets.length || line.trim()) {
      if (!sheets.length) sheets.push({ name: sheetName("Sheet1", taken), csv: [] });
      sheets.at(-1)!.csv.push(line);
    }
  }
  if (!sheets.length) throw new Error("There are no rows to save.");
  const formats = ["General"];
  /** Each format has two styles: as it is, and bold for the first row. */
  const style = (format: string, bold: boolean) => {
    if (!formats.includes(format)) formats.push(format);
    return formats.indexOf(format) * 2 + (bold ? 1 : 0);
  };
  const pages = sheets.map(({ csv }) => {
    const rows = parseCsv(csv.join("\n").trimEnd());
    const widths: number[] = [];
    const lines = rows.map((row, line) => `<row r="${line + 1}">${row.map((value, column) => {
      if (value === "") return "";
      widths[column] = Math.max(widths[column] ?? 0, value.startsWith("=") ? 10 : Math.max(...value.split("\n").map(({ length }) => length)));
      const place = `r="${letters(column)}${line + 1}"`;
      const made = typed(value);
      if (made) return `<c ${place} s="${style(made.format, line === 0)}"><v>${made.number}</v></c>`;
      if (/^=./.test(value) && calculates(value)) return `<c ${place} s="${style("General", line === 0)}"><f>${x(value.slice(1))}</f></c>`;
      return `<c ${place} s="${style("General", line === 0)}" t="inlineStr"><is><t xml:space="preserve">${x(value.slice(0, 32_767))}</t></is></c>`;
    }).join("")}</row>`);
    const columns = Array.from(widths, (width = 0, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.min(60, Math.max(9, width + 3))}" customWidth="1"/>`).join("");
    return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${rows.length > 1 ? "<pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/>" : ""}</sheetView></sheetViews>${columns && `<cols>${columns}</cols>`}<sheetData>${lines.join("")}</sheetData></worksheet>`;
  });
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const look = (index: number, bold: boolean) => `<xf numFmtId="${index ? 163 + index : 0}" fontId="${bold ? 1 : 0}" fillId="${bold ? 2 : 0}" borderId="0" xfId="0" applyNumberFormat="1"${bold ? " applyFont=\"1\" applyFill=\"1\"" : ""}/>`;
  return writeZip({
    "[Content_Types].xml": types({
      "/xl/workbook.xml": `${type}.sheet.main+xml`, "/xl/styles.xml": `${type}.styles+xml`,
      ...Object.fromEntries(sheets.map((_, index) => [`/xl/worksheets/sheet${index + 1}.xml`, `${type}.worksheet+xml`])),
    }),
    ...start("xl/workbook.xml", sheets[0]!.name),
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(({ name }, index) => `<sheet name="${x(name)}" sheetId="${index + 1}" r:id="sheet${index + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": relationships({ styles: ["styles", "styles.xml"], ...Object.fromEntries(sheets.map((_, index) => [`sheet${index + 1}`, ["worksheet", `worksheets/sheet${index + 1}.xml`]])) }),
    "xl/styles.xml": `${HEAD}<styleSheet xmlns="${MAIN}">${formats.length > 1 ? `<numFmts count="${formats.length - 1}">${formats.slice(1).map((format, index) => `<numFmt numFmtId="${164 + index}" formatCode="${x(format)}"/>`).join("")}</numFmts>` : ""}`
      + "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>"
      + "<fills count=\"3\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFF3F4F6\"/></patternFill></fill></fills>"
      + "<borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>"
      + `<cellXfs count="${formats.length * 2}">${formats.map((_, index) => look(index, false) + look(index, true)).join("")}</cellXfs></styleSheet>`,
    ...Object.fromEntries(pages.map((page, index) => [`xl/worksheets/sheet${index + 1}.xml`, page])),
  });
}
