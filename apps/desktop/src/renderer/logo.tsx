// The logo of an app or model provider, always shown next to its name.
import type { LucideIcon } from "lucide-react";

const files = import.meta.glob<string>("./logos/*.svg", { eager: true, query: "?url", import: "default" });
export const logoOf = (id: string): string | undefined => files[`./logos/${id}.svg`];

/** Without a logo we may use, an icon or the name's first letter stands in. */
export function Logo({ id, name, icon: Icon }: { id: string; name: string; icon?: LucideIcon }) {
  const file = logoOf(id);
  if (file) return <span className="app-icon app-logo"><img src={file} alt="" /></span>;
  return <span className="app-icon" aria-hidden="true">{Icon ? <Icon /> : name.charAt(0).toUpperCase()}</span>;
}
