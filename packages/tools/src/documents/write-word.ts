// A Word file from Markdown, with real headings, lists and tables, so it can be edited like any other.
import type { ListItem, RootContent, Table } from "mdast";
import { parseMarkdown, plain, spans, titleOf, type Span } from "./markdown.ts";
import { HEAD, relationships, start, types } from "./office.ts";
import { escapeXml as x } from "./xml.ts";
import { writeZip } from "./zip.ts";

const NAMESPACES = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
/** The room between A4's margins, in twentieths of a point. */
const WIDTH = 9_026;
const LEVELS = [0, 1, 2, 3, 4, 5];

const heading = (level: number, size: number, before: number) =>
  `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="1F2937"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
const STYLES = `${HEAD}<w:styles ${NAMESPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style>"
  + [[40, 0], [30, 320], [25, 260], [22, 220], [22, 200], [22, 200]].map(([size, before], index) => heading(index + 1, size!, before!)).join("")
  + "<w:style w:type=\"paragraph\" w:styleId=\"ListParagraph\"><w:name w:val=\"List Paragraph\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"60\"/></w:pPr></w:style>"
  + "<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"10\" w:color=\"D1D5DB\"/></w:pBdr><w:ind w:left=\"360\"/></w:pPr><w:rPr><w:color w:val=\"4B5563\"/></w:rPr></w:style>"
  + "<w:style w:type=\"paragraph\" w:styleId=\"Code\"><w:name w:val=\"Code\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F4F6\"/><w:spacing w:after=\"140\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:sz w:val=\"19\"/></w:rPr></w:style>"
  + "</w:styles>";

const listLevels = (format: string, text: (level: number) => string) => LEVELS.map((level) =>
  `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text(level)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(level + 1) * 400}" w:hanging="300"/></w:pPr></w:lvl>`).join("");

export function writeWord(markdown: string): Buffer {
  const { children } = parseMarkdown(markdown);
  const links: string[] = [];
  /** The first number of each numbered list, which has a numbering of its own so it starts afresh. */
  const numbered: number[] = [];

  const run = ({ text, bold, italic, strike, code, link }: Span): string => {
    const look = `${code ? "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/>" : ""}${bold ? "<w:b/>" : ""}${italic ? "<w:i/>" : ""}${strike ? "<w:strike/>" : ""}${link ? "<w:color w:val=\"1D4ED8\"/><w:u w:val=\"single\"/>" : ""}`;
    const words = text.split("\n").map((line) => `<w:t xml:space="preserve">${x(line)}</w:t>`).join("<w:br/>");
    const made = `<w:r>${look && `<w:rPr>${look}</w:rPr>`}${words}</w:r>`;
    if (!link) return made;
    if (!links.includes(link)) links.push(link);
    return `<w:hyperlink r:id="link${links.indexOf(link)}">${made}</w:hyperlink>`;
  };
  const paragraph = (content: readonly Span[], look = "") => `<w:p>${look && `<w:pPr>${look}</w:pPr>`}${content.map(run).join("")}</w:p>`;

  const table = ({ children: rows, align }: Table): string => {
    const columns = Math.max(...rows.map((row) => row.children.length));
    // A column gets room for its longest text, within reason, so numbers stay narrow and descriptions wide.
    const sizes = Array.from({ length: columns }, (_, index) => Math.min(40, Math.max(6, ...rows.map((row) => row.children[index] ? plain(row.children[index]).length : 0))));
    const widths = sizes.map((size) => Math.floor(WIDTH * size / sizes.reduce((sum, item) => sum + item, 0)));
    const edges = ["top", "left", "bottom", "right", "insideH", "insideV"].map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>`).join("");
    const body = rows.map((row, line) => `<w:tr>${line ? "" : "<w:trPr><w:tblHeader/></w:trPr>"}${widths.map((width, index) => {
      const side = align?.[index];
      const content = spans(row.children[index]?.children ?? []).map((span) => line ? span : { ...span, bold: true });
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${line ? "" : "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F4F6\"/>"}</w:tcPr>${paragraph(content, `<w:spacing w:before="50" w:after="50"/>${side ? `<w:jc w:val="${side}"/>` : ""}`)}</w:tc>`;
    }).join("")}</w:tr>`).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="${WIDTH}" w:type="dxa"/><w:tblBorders>${edges}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${body}</w:tbl><w:p/>`;
  };

  const item = ({ children: parts, checked }: ListItem, level: number, list: number): string => parts.map((part, index) => {
    if (part.type !== "paragraph") return block(part, level + 1);
    const box = index === 0 && typeof checked === "boolean" ? [{ text: checked ? "☑ " : "☐ " }] : [];
    const place = index === 0 ? `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>` : `<w:ind w:left="${(level + 1) * 400}"/>`;
    return paragraph([...box, ...spans(part.children)], `<w:pStyle w:val="ListParagraph"/>${place}`);
  }).join("");

  /** `level` is how deep in lists this is. */
  const block = (node: RootContent, level = 0): string => {
    switch (node.type) {
      case "heading": return paragraph(spans(node.children), `<w:pStyle w:val="Heading${node.depth}"/>`);
      case "paragraph": return paragraph(spans(node.children));
      case "list": {
        const list = node.ordered ? numbered.push(node.start ?? 1) + 1 : 1;
        return node.children.map((entry) => item(entry, Math.min(level, LEVELS.length - 1), list)).join("");
      }
      case "table": return table(node);
      case "blockquote": return node.children.map((part) => part.type === "paragraph" ? paragraph(spans(part.children), "<w:pStyle w:val=\"Quote\"/>") : block(part, level)).join("");
      case "code": return paragraph([{ text: node.value }], "<w:pStyle w:val=\"Code\"/>");
      case "thematicBreak": return "<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"D1D5DB\"/></w:pBdr></w:pPr></w:p>";
      case "html": return node.value.startsWith("<!--") ? "" : paragraph([{ text: node.value }]);
      default: return "";
    }
  };

  const body = children.map((node) => block(node)).join("");
  const numbering = `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${listLevels("bullet", (level) => "•◦▪"[level % 3]!)}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${listLevels("decimal", (level) => `%${level + 1}.`)}</w:abstractNum>`
    + "<w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num>"
    + numbered.map((start, index) => `<w:num w:numId="${index + 2}"><w:abstractNumId w:val="1"/>${LEVELS.map((level) => `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/></w:lvlOverride>`).join("")}</w:num>`).join("");
  const main = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  return writeZip({
    "[Content_Types].xml": types({ "/word/document.xml": `${main}.document.main+xml`, "/word/styles.xml": `${main}.styles+xml`, "/word/numbering.xml": `${main}.numbering+xml` }),
    ...start("word/document.xml", titleOf(children)),
    "word/document.xml": `${HEAD}<w:document ${NAMESPACES}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": STYLES,
    "word/numbering.xml": `${HEAD}<w:numbering ${NAMESPACES}>${numbering}</w:numbering>`,
    "word/_rels/document.xml.rels": relationships({
      styles: ["styles", "styles.xml"], numbering: ["numbering", "numbering.xml"],
      ...Object.fromEntries(links.map((link, index) => [`link${index}`, ["hyperlink", link]])),
    }),
  });
}
