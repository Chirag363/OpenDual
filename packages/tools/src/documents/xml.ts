// The XML inside Office files: a reader that walks its tags in order, and escaping for what is written.

export type XmlPart = { open: string; attributes: Record<string, string>; empty: boolean } | { close: string } | { text: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (text: string) => text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex: string, decimal: string, name: string) => {
  const code = hex ? parseInt(hex, 16) : decimal ? Number(decimal) : undefined;
  return code === undefined ? ENTITIES[name] ?? all : code <= 0x10ffff ? String.fromCodePoint(code) : "";
});
/** An element's name without its prefix, which a file may choose freely. */
const local = (name: string) => name.slice(name.indexOf(":") + 1);

export function* readXml(xml: string): Generator<XmlPart> {
  const tag = /<(?:[!?][^>]*|(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*))>/g;
  let at = 0;
  for (let match = tag.exec(xml); match; match = tag.exec(xml)) {
    if (match.index > at) yield { text: decode(xml.slice(at, match.index)) };
    at = tag.lastIndex;
    const [, slash, name, rest = ""] = match;
    if (!name) continue;
    if (slash) { yield { close: local(name) }; continue; }
    const attributes: Record<string, string> = {};
    for (const [, key, double, single] of rest.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[key!] = decode(double ?? single ?? "");
    const empty = rest.endsWith("/");
    yield { open: local(name), attributes, empty };
    if (empty) yield { close: local(name) };
  }
}

/** Text for an element or an attribute. XML has no way to write most control characters, so they are left out. */
export const escapeXml = (text: string): string => text.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;");
