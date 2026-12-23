// A page to print as a PDF, from Markdown. Nothing in it can load or run.
import type { ListItem, Nodes, RootContent } from "mdast";
import { parseMarkdown, spans, titleOf, type Span } from "./markdown.ts";
import { escapeXml as x } from "./xml.ts";

const STYLE = `@page{size:A4;margin:22mm 20mm}*{box-sizing:border-box}body{margin:0;color:#111827;font:11pt/1.5 "Segoe UI","Noto Sans","Nirmala UI",system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{color:#1f2937;line-height:1.25;margin:1.4em 0 .45em;break-after:avoid}h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}h4,h5,h6{font-size:11pt}body>:first-child{margin-top:0}
p{margin:0 0 .7em}ul,ol{margin:0 0 .7em;padding-left:1.6em}li{margin:.2em 0}li>p,li>ul,li>ol{margin:0}.box>p:first-of-type{display:inline}a{color:#1d4ed8}
table{border-collapse:collapse;width:100%;margin:.4em 0 1em;overflow-wrap:break-word}th,td{border:1px solid #d1d5db;padding:5px 8px;text-align:left;vertical-align:top}th{background:#f3f4f6}thead{display:table-header-group}tr{break-inside:avoid}
blockquote{margin:0 0 .7em;padding-left:12px;border-left:3px solid #d1d5db;color:#4b5563}code{font:.9em Consolas,"Noto Sans Mono",monospace}pre{background:#f3f4f6;padding:10px;white-space:pre-wrap}hr{border:0;border-top:1px solid #d1d5db;margin:1.4em 0}`;

const run = ({ text, bold, italic, strike, code, link }: Span): string => {
  let made = x(text).replaceAll("\n", "<br>");
  for (const [on, tag] of [[code, "code"], [strike, "s"], [italic, "em"], [bold, "strong"]] as const) if (on) made = `<${tag}>${made}</${tag}>`;
  return link ? `<a href="${x(link)}">${made}</a>` : made;
};

function item({ children, checked }: ListItem): string {
  return `<li${typeof checked === "boolean" ? " class=\"box\"" : ""}>${typeof checked === "boolean" ? checked ? "☑ " : "☐ " : ""}${children.map(block).join("")}</li>`;
}

function block(node: RootContent): string {
  const inside = (nodes: Nodes[]) => (nodes as RootContent[]).map(block).join("");
  switch (node.type) {
    case "heading": return `<h${node.depth}>${spans(node.children).map(run).join("")}</h${node.depth}>`;
    case "paragraph": return `<p>${spans(node.children).map(run).join("")}</p>`;
    case "list": return node.ordered ? `<ol start="${node.start ?? 1}">${node.children.map(item).join("")}</ol>` : `<ul>${node.children.map(item).join("")}</ul>`;
    case "table": {
      const rows = node.children.map((row, line) => `<tr>${row.children.map((cell, index) => {
        const side = node.align?.[index];
        return `<${line ? "td" : "th"}${side ? ` style="text-align:${side}"` : ""}>${spans(cell.children).map(run).join("")}</${line ? "td" : "th"}>`;
      }).join("")}</tr>`);
      return `<table><thead>${rows[0] ?? ""}</thead><tbody>${rows.slice(1).join("")}</tbody></table>`;
    }
    case "blockquote": return `<blockquote>${inside(node.children)}</blockquote>`;
    case "code": return `<pre><code>${x(node.value)}</code></pre>`;
    case "thematicBreak": return "<hr>";
    case "html": return node.value.startsWith("<!--") ? "" : `<p>${x(node.value)}</p>`;
    default: return "";
  }
}

export function printPage(markdown: string): string {
  const { children } = parseMarkdown(markdown);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${x(titleOf(children))}</title><style>${STYLE}</style></head><body>${children.map(block).join("")}</body></html>`;
}
