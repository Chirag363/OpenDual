// A PowerPoint file from Markdown: each heading starts a slide, and what follows is its text and tables.
import type { List, RootContent, Table } from "mdast";
import { parseMarkdown, plain, spans, titleOf, type Span } from "./markdown.ts";
import { HEAD, relationships, start, types } from "./office.ts";
import { slideFrame, TITLE_LAYOUT, TEXT_LAYOUT } from "./slide-theme.ts";
import { escapeXml as x } from "./xml.ts";
import { writeZip } from "./zip.ts";

/** Sizes are in English Metric Units, 12,700 to a point. A slide is 13.33 by 7.5 inches. */
const LEFT = 762_000;
const WIDTH = 10_668_000;
const TOP = 1_600_000;
const HEIGHT = 4_700_000;

interface Line { content: Span[]; level: number; mark: "" | "•" | "number"; start?: number }

function listLines(list: List, level: number): Line[] {
  return list.children.flatMap((item, index) => item.children.flatMap((part, order): Line[] => part.type === "list" ? listLines(part, Math.min(level + 1, 4))
    : [{ content: "children" in part ? spans(part.children as never) : [{ text: plain(part) }], level, mark: order ? "" : list.ordered ? "number" : "•", ...(list.ordered && index === 0 && { start: list.start ?? 1 }) }]));
}

const linesOf = (node: RootContent): Line[] => {
  switch (node.type) {
    case "paragraph": return [{ content: spans(node.children), level: 0, mark: "" }];
    case "heading": return [{ content: spans(node.children, { bold: true }), level: 0, mark: "" }];
    case "list": return listLines(node, 0);
    case "blockquote": return node.children.flatMap(linesOf).map((line) => ({ ...line, content: line.content.map((span) => ({ ...span, italic: true })) }));
    case "code": return node.value.split("\n").map((text) => ({ content: [{ text, code: true }], level: 0, mark: "" }));
    case "html": return node.value.startsWith("<!--") ? [] : [{ content: [{ text: node.value }], level: 0, mark: "" }];
    default: return [];
  }
};

/** The largest text size, in points, at which the lines fit the height. */
function fitting(lines: readonly Line[], height: number): number {
  const rows = (size: number) => lines.reduce((sum, { content, level }) => {
    const width = WIDTH / 12_700 - level * 27 - 30;
    return sum + content.map(({ text }) => text).join("").split("\n").reduce((all, text) => all + Math.max(1, Math.ceil(text.length * size * 0.5 / width)), 0);
  }, 0);
  return [24, 20, 18, 16, 14, 12].find((size) => rows(size) * size * 1.2 + lines.length * 8 <= height / 12_700) ?? 11;
}

export function writeSlides(markdown: string): Buffer {
  const { children } = parseMarkdown(markdown);
  const slides: { title: Span[]; body: RootContent[] }[] = [];
  for (const node of children) {
    if (node.type === "heading" && node.depth <= 2) slides.push({ title: spans(node.children), body: [] });
    else if (node.type !== "thematicBreak") {
      if (!slides.length) slides.push({ title: [], body: [] });
      slides.at(-1)!.body.push(node);
    }
  }
  if (!slides.length) throw new Error("There is nothing to put on a slide. Start each slide with a heading.");

  const pages = slides.map(({ title, body }, index) => {
    const links: Record<string, [string, string]> = {};
    const run = ({ text, bold, italic, strike, code, link }: Span): string => {
      const id = link && `link${Object.keys(links).length}`;
      if (id) links[id] = ["hyperlink", link];
      const look = `<a:rPr lang="en-US"${bold ? " b=\"1\"" : ""}${italic ? " i=\"1\"" : ""}${strike ? " strike=\"sngStrike\"" : ""} dirty="0">${code ? "<a:latin typeface=\"Consolas\"/>" : ""}${id ? `<a:hlinkClick r:id="${id}"/>` : ""}</a:rPr>`;
      return text.split("\n").map((line) => `<a:r>${look}<a:t>${x(line)}</a:t></a:r>`).join("<a:br/>");
    };
    const sized = (content: readonly Span[], size: number, look = "") => `<a:p>${look}${content.map(run).join("").replaceAll("<a:rPr lang=\"en-US\"", `<a:rPr lang="en-US" sz="${size * 100}"`)}</a:p>`;
    const box = (id: number, kind: string, content: string, place = "") =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${kind === "title" || kind === "ctrTitle" ? "Title" : "Text"} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${kind}"${kind === "body" || kind === "subTitle" ? " idx=\"1\"" : ""}/></p:nvPr></p:nvSpPr><p:spPr>${place}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${content || "<a:p/>"}</p:txBody></p:sp>`;

    const tables = body.filter((node): node is Table => node.type === "table");
    const lines = body.flatMap(linesOf);
    // A first slide with only a line or two under its heading is the cover.
    const cover = index === 0 && slides.length > 1 && !tables.length && lines.length <= 3 && lines.every(({ mark }) => !mark);
    if (cover) {
      return { links, layout: 1, shapes: box(2, "ctrTitle", `<a:p>${title.map(run).join("")}</a:p>`) + box(3, "subTitle", lines.map(({ content }) => `<a:p>${content.map(run).join("")}</a:p>`).join("")) };
    }
    const share = tables.length ? Math.min(HEIGHT * 0.45, lines.length * 420_000) : HEIGHT;
    const size = fitting(lines, share);
    const words = lines.map(({ content, level, mark, start: from }) => sized(content, size, mark
      ? `<a:pPr marL="${342_900 * (level + 1)}" indent="-342900" lvl="${level}">${mark === "number" ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${from !== undefined && from !== 1 ? ` startAt="${from}"` : ""}/>` : "<a:buFont typeface=\"Arial\"/><a:buChar char=\"•\"/>"}</a:pPr>`
      : `<a:pPr marL="${342_900 * level}" indent="0" lvl="${level}"><a:buNone/></a:pPr>`)).join("");
    const top = TOP + (lines.length ? share + 100_000 : 0);
    const room = (TOP + HEIGHT - top) / Math.max(1, tables.length);
    const grids = tables.map((table, order) => {
      const columns = Math.max(...table.children.map((row) => row.children.length));
      const height = Math.floor(Math.min(420_000, room / table.children.length));
      const points = Math.max(9, Math.min(16, Math.floor(height / 12_700 / 1.9), Math.floor(120 / columns)));
      const rows = table.children.map((row, line) => `<a:tr h="${height}">${Array.from({ length: columns }, (_, column) =>
        `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${sized(spans(row.children[column]?.children ?? [], line ? {} : { bold: true }), points)}</a:txBody><a:tcPr marT="36000" marB="36000" anchor="ctr">${["L", "R", "T", "B"].map((side) => `<a:ln${side} w="6350"><a:solidFill><a:srgbClr val="D1D5DB"/></a:solidFill></a:ln${side}>`).join("")}${line ? "<a:noFill/>" : "<a:solidFill><a:srgbClr val=\"F3F4F6\"/></a:solidFill>"}</a:tcPr></a:tc>`).join("")}</a:tr>`).join("");
      return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${10 + order}" name="Table ${order + 1}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${LEFT}" y="${Math.floor(top + order * room)}"/><a:ext cx="${WIDTH}" cy="${height * table.children.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${Math.floor(WIDTH / columns)}"/>`.repeat(columns)}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    }).join("");
    const text = lines.length ? box(3, "body", words, `<a:xfrm><a:off x="${LEFT}" y="${TOP}"/><a:ext cx="${WIDTH}" cy="${Math.floor(share)}"/></a:xfrm>`) : "";
    return { links, layout: 2, shapes: box(2, "title", `<a:p>${title.map(run).join("")}</a:p>`) + text + grids };
  });

  const type = "application/vnd.openxmlformats-officedocument.presentationml";
  const each = <T>(make: (number: number) => [string, T]) => Object.fromEntries(pages.map((_, index) => make(index + 1)));
  return writeZip({
    "[Content_Types].xml": types({
      "/ppt/presentation.xml": `${type}.presentation.main+xml`, "/ppt/slideMasters/slideMaster1.xml": `${type}.slideMaster+xml`,
      "/ppt/slideLayouts/slideLayout1.xml": `${type}.slideLayout+xml`, "/ppt/slideLayouts/slideLayout2.xml": `${type}.slideLayout+xml`,
      "/ppt/theme/theme1.xml": "application/vnd.openxmlformats-officedocument.theme+xml",
      ...each((number) => [`/ppt/slides/slide${number}.xml`, `${type}.slide+xml`]),
    }),
    ...start("ppt/presentation.xml", titleOf(children)),
    "ppt/presentation.xml": `${HEAD}<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="master"/></p:sldMasterIdLst><p:sldIdLst>${pages.map((_, index) => `<p:sldId id="${256 + index}" r:id="slide${index + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relationships({ master: ["slideMaster", "slideMasters/slideMaster1.xml"], theme: ["theme", "theme/theme1.xml"], ...each((number) => [`slide${number}`, ["slide", `slides/slide${number}.xml`]]) }),
    ...slideFrame(),
    ...each((number) => [`ppt/slides/slide${number}.xml`, `${HEAD}<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${pages[number - 1]!.shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`]),
    ...each((number) => [`ppt/slides/_rels/slide${number}.xml.rels`, relationships({ layout: ["slideLayout", `../slideLayouts/slideLayout${pages[number - 1]!.layout === 1 ? TITLE_LAYOUT : TEXT_LAYOUT}.xml`], ...pages[number - 1]!.links })]),
  });
}
