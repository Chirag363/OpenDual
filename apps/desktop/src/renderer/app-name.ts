import type { AppConnection } from "../shared/bridge.ts";
import { catalogApps } from "@opendual/protocol/app-catalog";

/** An app's name from its slug. One that is not in the catalog reads by rule: "some_app" is "Some App". */
export const appName = (slug: string) => catalogApps.get(slug)?.name ?? slug.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** What tells one account of an app from another: the owner's name for it, else who the app says it is. */
export const accountName = ({ id, alias, identity }: Pick<AppConnection, "id" | "alias" | "identity">) => alias || identity || `Account ${id.slice(-4)}`;

/** The app's name, with the account's only when there is another account to mix it up with. */
export const appAccountName = (item: AppConnection, all: readonly AppConnection[]) =>
  all.some((other) => other.id !== item.id && other.app === item.app && /^(ACTIVE|EXPIRED|INACTIVE|REVOKED)$/.test(other.status)) ? `${appName(item.app)} · ${accountName(item)}` : appName(item.app);
