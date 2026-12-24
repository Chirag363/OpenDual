// What the readers of Office files share: a part's text, and where its links lead.
import { escapeXml, readXml } from "./xml.ts";
import { openZip } from "./zip.ts";

export type Zip = ReturnType<typeof openZip>;

export const xmlOf = (zip: Zip, name: string): string => zip.read(name)?.toString("utf8") ?? "";
/** One cell of a Markdown table. */
export const cell = (text: string): string => text.replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|").trim();

/** Where a part's relationship ids lead, inside the archive. */
export function relations(zip: Zip, part: string): Map<string, string> {
  const folder = part.slice(0, part.lastIndexOf("/") + 1);
  const found = new Map<string, string>();
  for (const item of readXml(xmlOf(zip, `${folder}_rels/${part.slice(folder.length)}.rels`))) {
    if (!("open" in item) || item.open !== "Relationship" || !item.attributes.Target) continue;
    const { Id: id = "", Target: target } = item.attributes;
    if (item.attributes.TargetMode === "External" || !URL.canParse(target, `file:///${folder}`)) continue; // a web link, which may be anything
    found.set(id, new URL(target, `file:///${folder}`).pathname.slice(1));
  }
  return found;
}

export const HEAD = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const OFFICE = "http://schemas.openxmlformats.org";

/** The list of an archive's parts and their types. */
export const types = (parts: Record<string, string>): string => `${HEAD}<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
  + Object.entries({ ...parts, "/docProps/app.xml": "application/vnd.openxmlformats-officedocument.extended-properties+xml", "/docProps/core.xml": "application/vnd.openxmlformats-package.core-properties+xml" })
    .map(([name, type]) => `<Override PartName="${name}" ContentType="${type}"/>`).join("") + "</Types>";

/** What a part refers to, by id: the kind of thing, and where it is. */
export const relationships = (items: Record<string, readonly [kind: string, target: string]>): string => `${HEAD}<Relationships xmlns="${OFFICE}/package/2006/relationships">`
  + Object.entries(items).map(([id, [kind, target]]) => `<Relationship Id="${id}" Type="${OFFICE}/officeDocument/2006/relationships/${kind}" Target="${escapeXml(target)}"${kind === "hyperlink" ? " TargetMode=\"External\"" : ""}/>`).join("") + "</Relationships>";

const MAKER = "<Application>OpenDual</Application>";

/** The parts every Office file starts from: where its main part is, what it is called and what made it. */
export const start = (kind: string, title: string): Record<string, string> => ({
  "_rels/.rels": `${HEAD}<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="main" Type="${OFFICE}/officeDocument/2006/relationships/officeDocument" Target="${kind}"/>`
    + `<Relationship Id="app" Type="${OFFICE}/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/><Relationship Id="core" Type="${OFFICE}/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  "docProps/app.xml": `${HEAD}<Properties xmlns="${OFFICE}/officeDocument/2006/extended-properties">${MAKER}</Properties>`,
  "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="${OFFICE}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
});

/** Whether OpenDual made this file and nobody has saved it since: Office puts its own name here when it saves. */
export function untouched(bytes: Buffer): boolean {
  try {
    return xmlOf(openZip(bytes), "docProps/app.xml").includes(MAKER);
  } catch {
    return false;
  }
}
