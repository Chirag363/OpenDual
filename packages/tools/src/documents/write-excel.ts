// An Excel file from comma-separated rows, with numbers, dates and formulas Excel can work with.
import { HEAD, relationships, start, types } from "./office.ts";
import { escapeXml as x } from "./xml.ts";
import { writeZip } from "./zip.ts";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const SHEET = /^# Sheet: *(.+)$/;

/** Where an unquoted formula ends: at the first comma outside its brackets and quotes. Undefined when they do not match up. */
function formulaEnd(text: string, at: number): number | undefined {
  let depth = 0;
  let quote = "";
  for (let index = at; index - at <= 8_192; index++) { // the longest Excel takes
    const letter = text[index];
    if (letter === undefined || letter === "\n" || letter === "\r" || (letter === "," && !depth && !quote)) return depth || quote ? undefined : index;
    if (quote) { if (letter === quote) quote = ""; } else if (letter === "\"" || letter === "'") quote = letter;
    else if (letter === "(") depth++;
    else if (letter === ")" && --depth < 0) return undefined;
  }
  return undefined;
}

/** The rows of comma-separated text. A quoted value can hold commas, quotes and new lines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  const part = /([ \t]*"(?:[^"]|"")*"[ \t]*|[^,\r\n]*)(,|\r?\n|\r|$)/y;
  /** After a formula that never closes, the rest of its line is split at every comma. Looking again each time takes too long. */
  let broken = 0;
  while (part.lastIndex < text.length) {
    const at = part.lastIndex;
    const formula = /=/y;
    formula.lastIndex = at + /^[ \t]*/.exec(text.slice(at, at + 20))![0].length;
    const starts = at >= broken && formula.test(text);
    const end = starts ? formulaEnd(text, at) : undefined;
    if (starts && end === undefined) broken = text.indexOf("\n", at) < 0 ? text.length : text.indexOf("\n", at);
    if (end !== undefined) {
      rows.at(-1)!.push(text.slice(at, end).trim());
      const line = /\r?\n|\r|,/y;
      line.lastIndex = end;
      const then = line.exec(text)?.[0];
      if (then === undefined) break;
      part.lastIndex = end + then.length;
      if (then !== ",") { if (part.lastIndex >= text.length) break; rows.push([]); }
      continue;
    }
    const match = part.exec(text);
    if (!match) { // a quote in the middle of a value, which is taken as it is
      const end = text.slice(at).search(/[,\n]/);
      rows.at(-1)!.push(end < 0 ? text.slice(at) : text.slice(at, at + end));
      if (end < 0) break;
      if (text[at + end] === "\n") rows.push([]);
      part.lastIndex = at + end + 1;
      continue;
    }
    const [, written = "", then] = match;
    const value = written.trim();
    rows.at(-1)!.push(/^"(?:[^"]|"")*"$/.test(value) ? value.slice(1, -1).replaceAll("\"\"", "\"") : value);
    if (then !== ",") { if (part.lastIndex >= text.length) break; rows.push([]); }
  }
  return rows.filter((row) => row.some(Boolean) || rows.length > 1).map((row) => row.length === 1 && !row[0] ? [] : row);
}

const letters = (column: number): string => (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + column % 26);

/** Functions that only calculate one value from the cells and values given to them. */
const CALCULATES = new Set(("ABS AND AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS CEILING CHAR CHOOSE CLEAN CODE COLUMN COLUMNS CONCATENATE CORREL COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS "
  + "DATE DATEDIF DATEVALUE DAY EDATE EOMONTH EVEN EXACT EXP FIND FIXED FLOOR FORECAST FV GEOMEAN HLOOKUP HOUR IF IFERROR INDEX INT INTERCEPT IPMT IRR ISBLANK ISERROR ISEVEN ISNA ISNUMBER ISODD ISTEXT "
  + "LARGE LEFT LEN LN LOG LOG10 LOOKUP LOWER MATCH MAX MEDIAN MID MIN MINUTE MOD MODE MONTH MROUND NA NETWORKDAYS NETWORKDAYS.INTL NOT NOW NPER NPV ODD OR PERCENTILE PERCENTRANK PI PMT POWER PPMT PRODUCT PROPER PV "
  + "QUARTILE QUOTIENT RAND RANDBETWEEN RANK RATE REPLACE REPT RIGHT ROUND ROUNDDOWN ROUNDUP ROW ROWS SEARCH SECOND SIGN SLOPE SMALL SQRT STDEV SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ "
  + "TEXT TIME TIMEVALUE TODAY TRIM TRUNC UPPER VALUE VAR VLOOKUP WEEKDAY WEEKNUM WORKDAY WORKDAY.INTL XIRR XNPV YEAR YEARFRAC").split(" "));
/** The same, from later versions of Excel, which a file names in a way of its own. */
const LATER = new Set("AGGREGATE CEILING.MATH CONCAT DAYS FLOOR.MATH IFNA IFS MAXIFS MINIFS RANK.EQ STDEV.P STDEV.S SWITCH TEXTJOIN VAR.P VAR.S XLOOKUP XMATCH XOR".split(" "));

const CELL = "\\$?[A-Z]{1,3}\\$?[1-9]\\d{0,6}";
const PIECE = new RegExp([
  "(?<space>[ \\t\\r\\n]+)", "(?<text>\"(?:[^\"]|\"\")*\")", "(?<sheet>(?:'(?:[^'\\[\\]]|'')+'|[\\p{L}_][\\p{L}\\p{N}_.]*)!)", "(?<call>[A-Z][A-Z0-9.]*)\\(",
  `(?<cells>${CELL}(?::${CELL})?(?![\\p{L}\\p{N}_.(!])|\\$?[A-Z]{1,3}:\\$?[A-Z]{1,3}(?![\\p{L}\\p{N}_.(!])|\\$?\\d{1,7}:\\$?\\d{1,7}(?![\\p{L}\\p{N}_.]))`,
  "(?<number>(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:E[+-]?\\d{1,3})?(?![\\p{L}\\p{N}_.])|(?:TRUE|FALSE)(?![\\p{L}\\p{N}_.(!]))", "(?<sign><=|>=|<>|[-+*/^&=<>])", "(?<mark>[%(),])",
].join("|"), "iuy");

/** Whether these cells exist. The last ones are in column XFD and row 1048576, so ZIP2024 is a word. */
const onSheet = (cells: string) => /^[A-Z\d$:]+$/i.test(cells) && cells.toUpperCase().match(/[A-Z]+|\d+/g)!
  .every((part) => /\d/.test(part) ? Number(part) >= 1 && Number(part) <= 1_048_576 : part.length < 3 || part <= "XFD");

/**
 * A formula as the file stores it, when Excel can work it out from the sheets alone. Anything else stays text: Excel calls a
 * file with a broken formula damaged, and a page could have written one that reaches a web address, another file or another
 * program. So it is read piece by piece, and one piece that is not known here is enough to refuse it. `sheets` are the names
 * in this workbook, in lower case: any other name could be an address.
 */
function formulaOf(value: string, sheets: ReadonlySet<string>): string | undefined {
  const open: ("call" | "group")[] = [];
  let made = "";
  let last = "start";
  /** Whether a value comes next, rather than what joins it to another. */
  let wants = true;
  PIECE.lastIndex = 1;
  while (PIECE.lastIndex < value.length) {
    const match = PIECE.exec(value);
    if (!match) return undefined;
    const [piece] = match;
    const [kind] = Object.entries(match.groups!).find(([, found]) => found !== undefined)!;
    if (kind === "space") { made += " "; continue; }
    if (last === "sheet" && kind !== "cells") return undefined;
    if (kind === "cells" && !onSheet(piece)) return undefined;
    if (kind === "sheet") {
      const name = piece.slice(0, -1).replace(/^'|'$/g, "").replaceAll("''", "'");
      if (!wants || !sheets.has(name.toLowerCase())) return undefined;
      made += `'${name.replaceAll("'", "''")}'!`; // a name such as Q1 is a cell without the quotes
      last = kind;
      continue;
    }
    if (kind === "call") {
      const name = match.groups!.call!.toUpperCase();
      if (!wants || !(CALCULATES.has(name) || LATER.has(name))) return undefined;
      open.push("call");
      made += `${LATER.has(name) ? "_xlfn." : ""}${name}(`;
      last = "call";
      continue;
    }
    if (kind === "sign") { if (wants && !/^[-+]$/.test(piece)) return undefined; wants = true; }
    else if (piece === "(") { if (!wants) return undefined; open.push("group"); }
    else if (piece === ",") { if (open.at(-1) !== "call") return undefined; wants = true; }
    else if (piece === ")") {
      if (!open.length || (wants && !(open.at(-1) === "call" && (last === "call" || last === ",")))) return undefined;
      open.pop();
      wants = false;
    } else if (piece === "%") { if (wants) return undefined; }
    else { if (!wants) return undefined; wants = false; }
    made += piece;
    last = kind === "mark" ? piece : kind;
  }
  return wants || open.length ? undefined : made;
}

/** What a value is to Excel, and how it is shown. */
function typed(value: string): { number: number; format: string } | undefined {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) {
    const at = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    if (new Date(at).toISOString().startsWith(value) && Number(date[1]) > 1900) return { number: at / 86_400_000 + 25_569, format: "yyyy-mm-dd" };
  }
  // Long numbers and ones that start with 0 are ids, phone numbers and postal codes.
  const match = /^(-?)([₹$€£]?) ?((?:0|[1-9]\d{0,14})|[1-9]\d{0,2}(?:,\d{2,3})*,\d{3})(\.\d{1,10})?(%?)$/.exec(value);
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
      const formula = value.startsWith("=") && value.length <= 8_192 ? formulaOf(value, taken) : undefined;
      if (formula) return `<c ${place} s="${style("General", line === 0)}"><f>${x(formula)}</f></c>`;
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
