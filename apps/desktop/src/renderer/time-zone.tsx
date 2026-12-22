import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { zones } from "../shared/model-setup.ts";

/** Cities the browser still lists under a former name. */
const renamed: Record<string, string> = {
  "Asia/Calcutta": "Kolkata", "Asia/Katmandu": "Kathmandu", "Asia/Rangoon": "Yangon", "Asia/Saigon": "Ho Chi Minh City", "Europe/Kiev": "Kyiv",
};
export const cityOf = (zone: string) => renamed[zone] ?? zone.split("/").at(-1)!.replaceAll("_", " ");
const named = (zone: string, style: "long" | "shortOffset", now: Date) =>
  new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: style }).formatToParts(now).find(({ type }) => type === "timeZoneName")?.value ?? "";

export interface ZoneChoice { id: string; city: string; name: string; offset: string; time: string }
/** Every time zone as people know it: a city, the zone's name ("India Standard Time") and the time there now. */
export const zoneChoices = (current: string, now = new Date()): ZoneChoice[] => zones(current).map((id) => ({
  id, city: cityOf(id), name: named(id, "long", now), offset: named(id, "shortOffset", now),
  time: now.toLocaleTimeString([], { timeZone: id, hour: "numeric", minute: "2-digit" }),
}));
/** Zones that match every word typed, in a city, region, zone name or offset. A whole word comes first ("India" is not Indianapolis), then cities that start with it. */
export function findZones(all: ZoneChoice[], query: string): ZoneChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  const typed = words.join(" ");
  const rank = ({ city, name }: ZoneChoice) => ` ${city} ${name} `.toLowerCase().includes(` ${typed} `) ? 0 : city.toLowerCase().startsWith(typed) ? 1 : 2;
  return all.filter(({ id, city, name, offset }) => {
    const text = `${id.replaceAll("_", " ")} ${city} ${name} ${offset}`.toLowerCase();
    return words.every((word) => text.includes(word));
  }).sort((left, right) => rank(left) - rank(right));
}

/** A time zone to search for by city or country, instead of a list of four hundred. */
export function TimeZoneField({ value, change, className = "", disabled }: { value: string; change: (zone: string) => void; className?: string; disabled?: boolean }) {
  const id = useId();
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
        placeholder="Search a city or country" value={open ? query : `${cityOf(value)} (${named(value, "shortOffset", new Date())})`}
        onClick={show} onKeyDown={key} onBlur={close}
        onChange={(event) => { if (!open) show(); setQuery(event.target.value); setActive(0); }} />
      {open && <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Time zones" onMouseDown={(event) => event.preventDefault()}>
        {found.map((zone, index) => <li key={zone.id} id={`${id}-${index}`} role="option" aria-selected={zone.id === value} data-active={index === active || undefined} onClick={() => pick(zone)}>
          <span><strong>{zone.city}</strong><small>{zone.name}</small></span><time>{zone.time}</time>
        </li>)}
        {!found.length && <li className="zone-none" role="presentation">No match. Try a large city nearby.</li>}
      </ul>}
    </div>
  </div>;
}
