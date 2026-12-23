// The look every PowerPoint file made here starts from: one master slide, a cover, and a slide with a title and text.
import { HEAD, relationships } from "./office.ts";

const NAMESPACES = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
export const TITLE_LAYOUT = 1;
export const TEXT_LAYOUT = 2;

const tree = (shapes: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;
const place = (id: number, name: string, kind: string, [left, top, width, height]: readonly number[], anchor: string, look = "") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${kind}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${left}" y="${top}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle>${look}</a:lstStyle><a:p><a:r><a:rPr lang="en-US"/><a:t>${name}</a:t></a:r></a:p></p:txBody></p:sp>`;
const TITLE = [762_000, 480_000, 10_668_000, 960_000];
const TEXT = [762_000, 1_600_000, 10_668_000, 4_700_000];

const color = (name: string, value: string) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
const fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
const font = "<a:latin typeface=\"Calibri\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/>";
const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="OpenDual"><a:themeElements><a:clrScheme name="OpenDual">`
  + [["dk1", "111827"], ["lt1", "FFFFFF"], ["dk2", "1F2937"], ["lt2", "F3F4F6"], ["accent1", "1D4ED8"], ["accent2", "0F766E"], ["accent3", "B45309"], ["accent4", "BE123C"], ["accent5", "4B5563"], ["accent6", "0369A1"], ["hlink", "1D4ED8"], ["folHlink", "4B5563"]].map(([name, value]) => color(name!, value!)).join("")
  + `</a:clrScheme><a:fontScheme name="OpenDual"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="OpenDual"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="6350">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const level = (number: number) => `<a:lvl${number}pPr marL="${(number - 1) * 342_900}" indent="0" algn="l"><a:spcBef><a:spcPts val="800"/></a:spcBef><a:buNone/><a:defRPr sz="${number === 1 ? 2000 : 1800}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${number}pPr>`;
const MASTER = `${HEAD}<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${tree(place(2, "Title", "type=\"title\"", TITLE, "b") + place(3, "Text", "type=\"body\" idx=\"1\"", TEXT, "t"))}</p:cSld>`
  + "<p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"/>"
  + "<p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"cover\"/><p:sldLayoutId id=\"2147483650\" r:id=\"text\"/></p:sldLayoutIdLst>"
  + `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="3200" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[1, 2, 3, 4, 5].map(level).join("")}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layout = (type: string, name: string, shapes: string) => `${HEAD}<p:sldLayout ${NAMESPACES} type="${type}" preserve="1"><p:cSld name="${name}">${tree(shapes)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

/** The parts of the file that hold the look. */
export const slideFrame = (): Record<string, string> => ({
  "ppt/theme/theme1.xml": THEME,
  "ppt/slideMasters/slideMaster1.xml": MASTER,
  "ppt/slideMasters/_rels/slideMaster1.xml.rels": relationships({ cover: ["slideLayout", "../slideLayouts/slideLayout1.xml"], text: ["slideLayout", "../slideLayouts/slideLayout2.xml"], theme: ["theme", "../theme/theme1.xml"] }),
  [`ppt/slideLayouts/slideLayout${TITLE_LAYOUT}.xml`]: layout("title", "Cover", place(2, "Title", "type=\"ctrTitle\"", [762_000, 1_900_000, 10_668_000, 1_600_000], "b", "<a:lvl1pPr><a:defRPr sz=\"4400\" b=\"1\"/></a:lvl1pPr>")
    + place(3, "Subtitle", "type=\"subTitle\" idx=\"1\"", [762_000, 3_650_000, 10_668_000, 1_300_000], "t", "<a:lvl1pPr marL=\"0\" indent=\"0\"><a:buNone/><a:defRPr sz=\"2200\"><a:solidFill><a:schemeClr val=\"accent5\"/></a:solidFill></a:defRPr></a:lvl1pPr>")),
  [`ppt/slideLayouts/slideLayout${TEXT_LAYOUT}.xml`]: layout("obj", "Title and text", place(2, "Title", "type=\"title\"", TITLE, "b") + place(3, "Text", "type=\"body\" idx=\"1\"", TEXT, "t")),
  "ppt/slideLayouts/_rels/slideLayout1.xml.rels": relationships({ master: ["slideMaster", "../slideMasters/slideMaster1.xml"] }),
  "ppt/slideLayouts/_rels/slideLayout2.xml.rels": relationships({ master: ["slideMaster", "../slideMasters/slideMaster1.xml"] }),
});
