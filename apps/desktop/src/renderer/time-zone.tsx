import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { zones } from "../shared/model-setup.ts";

/** Cities the browser still lists under a former name. */
const renamed: Record<string, string> = {
  "Asia/Calcutta": "Kolkata", "Asia/Katmandu": "Kathmandu", "Asia/Rangoon": "Yangon", "Asia/Saigon": "Ho Chi Minh City", "Europe/Kiev": "Kyiv",
};
export const cityOf = (zone: string) => renamed[zone] ?? zone.split("/").at(-1)!.replaceAll("_", " ");
const named = (zone: string, style: "long" | "shortOffset", now: Date) =>
  new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: style }).formatToParts(now).find(({ type }) => type === "timeZoneName")?.value ?? "";

/** The country each zone belongs to, and its codes, so "UK" works too. The browser knows one country for each zone. */
let countries: Map<string, { name: string; codes: string[] }> | undefined;
function countryOf(zone: string): { name: string; codes: string[] } {
  if (!countries) {
    countries = new Map();
    const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
    for (let index = 0; index < 26 * 26; index++) {
      const code = String.fromCharCode(65 + Math.floor(index / 26), 65 + index % 26);
      const name = names.of(code);
      // TypeScript does not list getTimeZones for this target yet.
      const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?(): string[] | undefined };
      if (name) for (const id of locale.getTimeZones?.() ?? []) countries.set(id, { name, codes: [...(countries.get(id)?.codes ?? []), code, ...(spoken[code] ?? [])] });
    }
  }
  return countries.get(zone) ?? { name: "", codes: [] };
}
/** Names people type that are neither the country's listed name nor its code. */
const spoken: Record<string, string[]> = { US: ["USA", "America"], AE: ["UAE"], GB: ["Britain", "England"], TR: ["Turkey"], CZ: ["Czech Republic"], CI: ["Ivory Coast"] };
/** The name this browser lists a zone under: one saved as Asia/Kolkata is its Asia/Calcutta. */
export const listed = (zone: string) => new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;

export interface ZoneChoice { id: string; country: string; codes: string[]; city: string; name: string; offset: string; time: string }
/** Every time zone under its country, in order: "India", then the city and the zone's name, and the time there now. */
export const zoneChoices = (current: string, now = new Date()): ZoneChoice[] => zones(current).map((id) => {
  const { name: country, codes } = countryOf(id);
  return {
    id, country: country || cityOf(id), codes, city: cityOf(id), name: named(id, "long", now), offset: named(id, "shortOffset", now),
    time: now.toLocaleTimeString([], { timeZone: id, hour: "numeric", minute: "2-digit" }),
  };
}).sort((left, right) => left.country.localeCompare(right.country) || left.city.localeCompare(right.city));

/**
 * A country's name shows that country's zones and nothing else ("India" is not Indianapolis). Anything else matches
 * every word typed in a country, city, zone name or offset: countries that start with it first, then cities.
 */
export function findZones(all: ZoneChoice[], query: string): ZoneChoice[] {
  const typed = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!typed) return all;
  const named = all.filter(({ country, codes }) => [country, ...codes].some((name) => name.toLowerCase() === typed));
  if (named.length) return named;
  const rank = ({ country, city }: ZoneChoice) => country.toLowerCase().startsWith(typed) ? 0 : city.toLowerCase().startsWith(typed) ? 1 : 2;
  return all.filter(({ id, country, city, name, offset }) => {
    const text = `${country} ${city} ${id.replaceAll("_", " ")} ${name} ${offset}`.toLowerCase();
    return typed.split(" ").every((word) => text.includes(word));
  }).sort((left, right) => rank(left) - rank(right));
}
/** A zone in one line: "India, Kolkata (GMT+5:30)". */
export function zoneLabel(saved: string): string {
  const zone = listed(saved);
  const { name } = countryOf(zone);
  return `${name && name !== cityOf(zone) ? `${name}, ` : ""}${cityOf(zone)} (${named(zone, "shortOffset", new Date())})`;
}

/** A time zone to search for by country or city, instead of a list of four hundred. */
export function TimeZoneField({ value: saved, change, className = "", disabled }: { value: string; change: (zone: string) => void; className?: string; disabled?: boolean }) {
  const id = useId();
  const value = listed(saved);
  const list = useRef<HTMLUListElement>(null);
  const [all, setAll] = useState<ZoneChoice[]>();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const open = all !== undefined;
  const found = all ? findZones(all, query) : [];
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active, open, query]);

  function show() {
    if (open || disabled) return;
    const choices = zoneChoices(value);
    setAll(choices);
    setQuery("");
    setActive(Math.max(0, choices.findIndex((zone) => zone.id === value)));
  }
  const close = () => setAll(undefined);
  function pick(zone: ZoneChoice | undefined) {
    if (zone) change(zone.id);
    close();
  }
  function key(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      setActive((at) => Math.max(0, Math.min(found.length - 1, at + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (open && event.key === "Enter") {
      event.preventDefault(); // chooses, instead of sending the form it sits in
      pick(found[active]);
    } else if (open && event.key === "Escape") {
      event.preventDefault(); // closes the list, not the window it sits in
      event.stopPropagation();
      close();
    }
  }
  return <div className={`zone-field ${className}`}>
    <label htmlFor={id}>Time zone</label>
    <div className="zone-box">
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" spellCheck={false} disabled={disabled}
        aria-activedescendant={open && found[active] ? `${id}-${active}` : undefined}
        placeholder="Search your country" value={open ? query : zoneLabel(value)}
        onClick={show} onKeyDown={key} onBlur={close}
        onChange={(event) => {
          // While closed the box shows the chosen zone, so only what was just typed is the search.
          const typed = open ? event.target.value : (event.nativeEvent as InputEvent).data ?? "";
          if (!open) show();
          setQuery(typed);
          setActive(0);
        }} />
      {open && <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Time zones" onMouseDown={(event) => event.preventDefault()}>
        {found.map((zone, index) => <li key={zone.id} id={`${id}-${index}`} role="option" aria-selected={zone.id === value} data-active={index === active || undefined} onClick={() => pick(zone)}>
          <span><strong>{zone.country}</strong><small>{zone.city === zone.country ? zone.name : `${zone.city}, ${zone.name}`}</small></span><time>{zone.time}</time>
        </li>)}
        {!found.length && <li className="zone-none" role="presentation">No match. Try your country, or a large city.</li>}
      </ul>}
    </div>
  </div>;
}
