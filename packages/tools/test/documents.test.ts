import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { documentText, type DocumentKind } from "../src/documents/read.ts";
import { parseCsv, writeExcel } from "../src/documents/write-excel.ts";
import { printPage } from "../src/documents/write-html.ts";
import { writeSlides } from "../src/documents/write-slides.ts";
import { writeWord } from "../src/documents/write-word.ts";
import { readXml } from "../src/documents/xml.ts";
import { openZip, writeZip } from "../src/documents/zip.ts";
import { workspaceTools } from "../src/workspace.ts";

const read = (bytes: Buffer, kind: DocumentKind) => documentText(bytes, kind);

/** The smallest PDF that shows some text. */
function pdf(text: string): Buffer {
  const drawing = `BT /F 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>",
    `<</Length ${drawing.length}>>stream\n${drawing}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  return Buffer.from(`%PDF-1.4\n${objects.map((body, index) => `${index + 1} 0 obj${body}endobj\n`).join("")}trailer<</Root 1 0 R/Size 6>>`);
}

describe("reading documents", () => {
  it("reads a Word file with headings, nested lists and tables", async () => {
    expect(await read(writeWord("# Rent\n\nDue on the **5th** & ₹25,000.\n\n- One\n  - Inner\n\n| Item | Amount |\n|---|--:|\n| A \\| B | 1 |"), ".docx"))
      .toBe("# Rent\nDue on the 5th & ₹25,000.\n- One\n  - Inner\n| Item | Amount |\n| --- | --- |\n| A \\| B | 1 |");
  });

  it("reads an Excel file another program saved: shared text, dates and formulas", async () => {
    const book = writeZip({
      "xl/workbook.xml": "<x:workbook xmlns:x='a' xmlns:r='b'><x:sheets><x:sheet name='Q&amp;A' sheetId='1' r:id='r1'/></x:sheets></x:workbook>",
      "xl/_rels/workbook.xml.rels": "<Relationships><Relationship Id='r1' Target='worksheets/a.xml'/></Relationships>",
      "xl/sharedStrings.xml": "<sst><si><r><t>Ye</t></r><r><t>s, \"ok\"</t></r></si></sst>",
      "xl/styles.xml": "<styleSheet><cellXfs><xf numFmtId='0'/><xf numFmtId='14'/></cellXfs></styleSheet>",
      "xl/worksheets/a.xml": "<worksheet><sheetData><row r='1'><c r='A1' t='s'><v>0</v></c><c r='C1' s='1'><v>46379</v></c></row><row r='3'><c r='B3'><f>SUM(A1:A2)</f><v>7</v></c></row></sheetData></worksheet>",
    });
    expect(await read(book, ".xlsx")).toBe("# Sheet: Q&A\n\"Yes, \"\"ok\"\"\",,2026-12-23\n\n,7");
  });

  it("reads lengths of time past a day, and stops before a tiny file fills the memory", async () => {
    const book = (styles: string, cells: string, text = "") => writeZip({
      "xl/workbook.xml": "<workbook><sheets><sheet name='A' r:id='r1'/></sheets></workbook>", "xl/styles.xml": styles, "xl/sharedStrings.xml": `<sst><si><t>${text}</t></si></sst>`,
      "xl/_rels/workbook.xml.rels": "<Relationships><Relationship Id='r1' Target='worksheets/a.xml'/></Relationships>", "xl/worksheets/a.xml": `<worksheet><sheetData>${cells}</sheetData></worksheet>`,
    });
    const styles = "<styleSheet><numFmts><numFmt numFmtId='170' formatCode='[h]:mm'/></numFmts><cellXfs><xf numFmtId='170'/><xf numFmtId='46'/></cellXfs></styleSheet>";
    expect(await read(book(styles, "<row r='1'><c r='A1' s='0'><v>1.6875</v></c><c r='B1' s='1'><v>2</v></c></row>"), ".xlsx")).toContain("40:30:00,48:00:00");
    const long = await read(book("", Array.from({ length: 400 }, (_, row) => `<row r='${row + 1}'><c t='s'><v>0</v></c></row>`).join(""), "x".repeat(200_000)), ".xlsx");
    expect(long.length).toBeLessThan(10 * 1024 * 1024);
    expect(long).toContain("the sheet is too long");
  });

  it("keeps the words around a text box in Word, and reads slides with a broken link", async () => {
    const box = "<w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent>";
    const word = writeZip({ "word/document.xml": `<w:document><w:body><w:p><w:r><w:t>Total due: 500</w:t><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r><w:r><w:t> by Friday</w:t></w:r></w:p></w:body></w:document>` });
    expect(await read(word, ".docx")).toBe("Box\nTotal due: 500 by Friday");
    const slides = openZip(writeSlides("# Plan"));
    const names = ["ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "ppt/slides/slide1.xml"];
    const parts = Object.fromEntries(names.map((name) => [name, slides.read(name)!.toString("utf8")]));
    expect(await read(writeZip({ ...parts, "ppt/slides/_rels/slide1.xml.rels": "<Relationships><Relationship Id='x' Target='http://my site.com/a' TargetMode='External'/></Relationships>" }), ".pptx")).toContain("Plan");
  });

  it("reads slides in order, and a PDF by page", async () => {
    expect(await read(writeSlides("# Plan\n\nFor the board\n\n# Next\n\n- One\n- Two"), ".pptx")).toBe("# Slide 1\nPlan\nFor the board\n\n# Slide 2\nNext\nOne\nTwo");
    expect(await read(pdf("Hello there"), ".pdf")).toBe("# Page 1\nHello there");
    expect(await read(pdf(""), ".pdf")).toContain("probably a scan");
  });

  it("says plainly why a file cannot be read", async () => {
    await expect(read(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), ".docx")).rejects.toThrow("locked with a password");
    await expect(read(Buffer.from("just text"), ".xlsx")).rejects.toThrow("The file is damaged");
    await expect(read(Buffer.from("just text"), ".pdf")).rejects.toThrow("The file is damaged");
    // 80 MB of one letter packs into a small file.
    await expect(read(writeZip({ "word/document.xml": "a".repeat(80 * 1024 * 1024) }), ".docx")).rejects.toThrow("The file");
    await expect(documentText(pdf("x"), ".pdf", AbortSignal.abort())).rejects.toThrow();
  });
});

describe("making documents", () => {
  const part = (bytes: Buffer, name: string) => openZip(bytes).read(name)!.toString("utf8");

  it("gives Excel real numbers, dates and formulas, and leaves ids and formulas that reach out as text", () => {
    const book = writeExcel("# Sheet: Sales\nDate,Price,Share,Phone,Sum\n2026-12-23,\"₹1,25,000.50\",12.5%,09876543210,=B2*2\n2026-02-31,-1200,x,,\"=WEBSERVICE(\"\"http://a\"\")\"\n# Sheet: sales\na");
    const sheet = part(book, "xl/worksheets/sheet1.xml");
    for (const made of ["<v>46379</v>", "<v>125000.5</v>", "<v>0.125</v>", ">09876543210</t>", "<f>B2*2</f>", ">2026-02-31</t>", "<v>-1200</v>", ">=WEBSERVICE(&quot;http://a&quot;)</t>"]) expect(sheet).toContain(made);
    expect(part(book, "xl/workbook.xml")).toMatch(/name="Sales".*name="sales 2"/);
    expect(parseCsv("a,\"b\nc\",\n\"d\"\"e\"")).toEqual([["a", "b\nc", ""], ["d\"e"]]);
  });

  it("writes only formulas that calculate, and leaves the rest as they are", () => {
    const cells = (csv: string) => part(writeExcel(csv), "xl/worksheets/sheet1.xml");
    for (const formula of ["=ROUND(B2*1.18,2)", "=SUM(A1:A9)", "=-B2+1", "=COUNTIF(A:A,1)", "=IF(A1>2,TRUE,FALSE)", "=1E5*2", "=IF(A1>0,,1)", "=NA()", "=SUM( A1 , $B$2:C3 )*10%", "=(A1+B1)/2", "=PI()*A1^2", "=SUM(1:3)", "=XFD1048576"]) expect(cells(formula), formula).toContain(`<f>${formula.slice(1).replaceAll("&", "&amp;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;")}</f>`);
    expect(cells("=xlookup(A1,A:A,B:B)")).toContain("<f>_xlfn.XLOOKUP(A1,A:A,B:B)</f>");
    // Only this workbook's own sheets: any other name could be an address.
    const more = (formula: string) => cells(`${formula}\n# Sheet: Bob's\n1\n# Sheet: Q1\n2`);
    expect(more("='BOB''S'!A1*Q1!A1")).toContain("<f>'BOB''S'!A1*'Q1'!A1</f>");
    for (const text of ["='\\\\host\\a.xlsx'!A1", "='https://evil.example/b.xlsx'!A1", "='C:\\b.xls'!A1", "='cmd|/c calc'!A1", "=Book.xlsx!A1", "=Missing!A1", "=ZIP2024*2", "=XFE1", "=A1048577", "=\u017f1+1"]) expect(more(text), text).not.toContain("<f>");
    const slow = performance.now();
    parseCsv("=(,".repeat(20_000));
    expect(performance.now() - slow).toBeLessThan(1_000);
    expect(cells('"=IF(A1>0,""Yes, paid"",""No"")"')).toContain("<f>IF(A1&gt;0,&quot;Yes, paid&quot;,&quot;No&quot;)</f>");
    for (const text of ["=== Total ===", "= see the note", "=ROUND(B2", "=SUM(A1)+", "=IMPORTTEXT(\"https:\"&A1)", "=IMPORTDATA(A1)", "=DDE(\"a\",\"b\")", "=INDIRECT(A1)", "=A1*/2", "='a\"b'!A1+WEBSERVICE(A2&B2)+'a\"b'!A1",
      "=5 5", "=()", "=1.2.3", "=SUM(₹)", "=SUM(A1))", "=A1 B1", "=[other.xlsx]A!A1", "='C:\\[x.xls]A'!A1", "=cmd|x!A1", "=SUM(A1", "=Sheet!", "=(A1,B1)", "=name", "={1}", "=FILTER(A1:A9,1)"]) expect(cells(text), text).not.toContain("<f>");
    for (const text of ["12,50", "€1,23"]) expect(cells(`"${text}"`)).toContain(`>${text}</t>`);
    expect(parseCsv('y, "Pune, India",1\n=ROUND(B2,2),x\n"a" b,c')).toEqual([["y", "Pune, India", "1"], ["=ROUND(B2,2)", "x"], ['"a" b', "c"]]);
  });

  it("keeps markup in the text as text, in every kind", () => {
    const risky = "# A <b>\n\n</w:t><script>x</script> [go](javascript:alert) \u0001";
    for (const xml of [part(writeWord(risky), "word/document.xml"), part(writeSlides(risky), "ppt/slides/slide1.xml"), printPage(risky)]) {
      expect(xml).not.toMatch(/<script>|<\/w:t><script|javascript:/);
      expect(xml).not.toContain("\u0001");
      expect(xml).toContain("&lt;script&gt;");
    }
    expect([...readXml(part(writeWord(risky), "word/document.xml"))].filter((item) => "open" in item && item.open === "document")).toHaveLength(1);
  });
});

describe("documents in the project folder", () => {
  let root: string;
  beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "opendual-documents-")); });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });
  const signal = new AbortController().signal;
  const use = async (name: string, input: unknown, printPdf?: () => Promise<Uint8Array>) => {
    const tool = workspaceTools(root, { printPdf }).find((item) => item.name === name)!;
    return tool.run(tool.input.parse(input), { signal });
  };

  it("saves, reads and finds text in documents", async () => {
    await use("write_file", { path: "hr/offer.docx", content: "# Offer\n\nFor Priya" });
    await use("write_file", { path: "pay.xlsx", content: "Name,Pay\nPriya,100" });
    expect(await use("read_file", { path: "hr/offer.docx" })).toBe("# Offer\nFor Priya");
    expect(await use("read_file", { path: ".", search: "priya" })).toBe("hr/offer.docx:2: For Priya\npay.xlsx:3: Priya,100");
    await writeFile(join(root, "broken.pdf"), "nothing");
    expect(await use("read_file", { path: ".", search: "priya" })).toContain("[1 documents could not be read]");
  });

  it("replaces its own document, never the owner's", async () => {
    await use("write_file", { path: "plan.docx", content: "First" });
    await use("write_file", { path: "plan.docx", content: "Second" });
    expect(await use("read_file", { path: "plan.docx" })).toBe("Second");
    const theirs = writeZip({ "word/document.xml": "<w:document/>", "docProps/app.xml": "<Properties><Application>Microsoft Office Word</Application></Properties>" });
    await writeFile(join(root, "contract.docx"), theirs);
    await expect(use("write_file", { path: "contract.docx", content: "Mine" })).rejects.toThrow("under a new name");
    expect(await readFile(join(root, "contract.docx"))).toEqual(theirs);
    await expect(use("write_file", { path: "plan.docx", edits: [{ find: "Second", replace: "Third" }] })).rejects.toThrow("cannot be edited in place");
    await expect(use("write_file", { path: "old.doc", content: "x" })).rejects.toThrow("today's format");
    await expect(use("write_file", { path: "empty.docx", content: " " })).rejects.toThrow("empty");
  });

  it("makes a PDF only where one can be printed", async () => {
    await expect(use("write_file", { path: "a.pdf", content: "Hi" })).rejects.toThrow("Save a Word file");
    const print = async () => pdf("Printed");
    await use("write_file", { path: "a.pdf", content: "Hi" }, print);
    await use("write_file", { path: "a.pdf", content: "Hi again" }, print);
    expect(await use("read_file", { path: "a.pdf" })).toBe("# Page 1\nPrinted");
    await writeFile(join(root, "b.pdf"), pdf("Theirs"));
    await expect(use("write_file", { path: "b.pdf", content: "Hi" }, print)).rejects.toThrow("under a new name");
  });
});
