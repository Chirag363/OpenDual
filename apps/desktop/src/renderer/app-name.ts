import { catalogApps } from "./app-catalog.ts";

/** An app's name from its slug. One that is not in the catalog reads by rule: "some_app" is "Some App". */
export const appName = (slug: string) => catalogApps.get(slug)?.name ?? slug.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
