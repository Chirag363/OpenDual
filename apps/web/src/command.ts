import type { Web } from "./server.ts";

/** What the owner types in a terminal on the server. */
export function command(web: Pick<Web, "link" | "browsers" | "signOut">, verb?: string, id?: string): string {
  if (verb === "link" && id === undefined) {
    const { link, code } = web.link();
    return `Open this in your browser:\n\n  ${link}\n\nIf you open OpenDual at another address, enter the code ${code} there.\nIt works once, for 10 minutes. Anyone who has it can sign in as you.\n`;
  }
  if (verb === "browsers" && id === undefined) {
    return web.browsers().map((browser) => `${browser.id}  ${browser.name}, last used ${new Date(browser.usedAt).toISOString().slice(0, 10)}\n`).join("") || "No browser is signed in.\n";
  }
  if (verb === "sign-out" && id) {
    const count = web.signOut(id === "all" ? undefined : id);
    return count ? `Signed out ${count === 1 ? "one browser" : `${count} browsers`}.\n` : "No such browser is signed in.\n";
  }
  throw new Error("Use link, browsers, or sign-out <id or all>.");
}
