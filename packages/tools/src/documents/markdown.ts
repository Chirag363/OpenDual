// Bots write documents as Markdown. This is the one parser behind the Word, PDF and PowerPoint files made from it.
import type { Nodes, PhrasingContent, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export const parseMarkdown = (text: string): Root => fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

/** One stretch of text that looks the same all through. */
export interface Span { text: string; bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean; link?: string }

export function spans(nodes: readonly PhrasingContent[], look: Omit<Span, "text"> = {}): Span[] {
  return nodes.flatMap((node): Span[] => {
    switch (node.type) {
      case "text": return [{ ...look, text: node.value.replace(/\s*\n\s*/g, " ") }];
      case "break": return [{ ...look, text: "\n" }];
      case "inlineCode": return [{ ...look, text: node.value, code: true }];
      // Written as it is, except the one tag models use for a new line inside a table.
      case "html": return [{ ...look, text: /^<br\s*\/?>$/i.test(node.value) ? "\n" : node.value }];
      case "strong": return spans(node.children, { ...look, bold: true });
      case "emphasis": return spans(node.children, { ...look, italic: true });
      case "delete": return spans(node.children, { ...look, strike: true });
      case "link": return spans(node.children, /^(?:https?|mailto):/i.test(node.url) ? { ...look, link: node.url } : look);
      case "image": return [{ ...look, text: node.alt ?? "" }];
      default: return "children" in node ? spans(node.children, look) : [];
    }
  });
}

export const plain = (node: Nodes): string => "value" in node ? node.value : "children" in node ? (node.children as Nodes[]).map(plain).join("") : "";

/** What the document is called: its first heading. */
export const titleOf = (blocks: readonly RootContent[]): string => {
  const heading = blocks.find((block) => block.type === "heading");
  return heading ? plain(heading).trim() : "";
};
