import { useEffect, useState } from "react";
import { DEFAULT_COUNTERPART_ID, type Conversation, type CounterpartProfile, type RoutineOverview } from "@opendual/protocol";
import type { DesktopApi } from "../shared/bridge.ts";
import { errorText, zones } from "../shared/model-setup.ts";
import { Frame } from "./manage.tsx";

type Entry = RoutineOverview[number];
const owner = ({ conversation }: Entry) => conversation.counterpartId ?? DEFAULT_COUNTERPART_ID;
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const date = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function scheduleFor(clock: string, repeat: string) {
  const [hour, minute] = clock.split(":").map(Number);
  return `${minute} ${hour} * * ${repeat}`;
}

export function suggestion(template?: string) {
  if (template === "senior-developer") return { repeat: "5", prompt: "Draft a weekly project summary from our chat. Include progress, blockers and next steps." };
  if (template === "researcher") return { repeat: "1", prompt: "Summarize this week's research from our chat and list open questions." };
  return { repeat: "*", prompt: "Prepare my daily briefing from our chat. Highlight priorities and anything waiting for me." };
}

export function weekOf(items: RoutineOverview, today: Date) {
  const events = items.flatMap((item) => item.upcoming.map((at) => ({ item, at }))).sort((a, b) => a.at - b.at);
  return Array.from({ length: 7 }, (_, index) => {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, events: events.filter(({ at }) => at >= start.getTime() && at < end.getTime()) };
  });
}

export const skipped = {
  archived: "Skipped while archived",
  "previous-active": "Skipped because the previous request was still in progress",
  "counterpart-limit": "This counterpart reached its daily limit",
  "host-limit": "This computer reached its daily limit",
};

export function RoutineRow({ item, name, archived, busy, toggle, open }: {
  item: Entry; name: string; archived: boolean; busy: boolean; toggle: () => void; open: () => void;
}) {
  const { routine, last, conversation } = item;
  const enabled = routine.enabled !== false;
  const status = archived ? "Archived" : !enabled ? "Paused" : `Next · ${date.format(routine.dueAt)} ${time.format(routine.dueAt)}`;
  const drafts = routine.draftOnly || owner(item) !== DEFAULT_COUNTERPART_ID;
  return <article className="routine-row">
    <div>
      <button type="button" className="link-button" onClick={open}>{name} · {conversation.title}</button>
      <p>{routine.prompt}</p>
      <small>{status} · Last · {last?.replaceAll("_", " ") ?? "No results yet"} · {drafts ? "Drafts only" : "Tools allowed"}</small>
      {routine.skipReason && <small>{skipped[routine.skipReason]}</small>}
    </div>
    <input className="switch" type="checkbox" role="switch" aria-label={`Enable ${routine.prompt}`} checked={enabled && !archived}
      disabled={busy || archived} onChange={toggle} />
  </article>;
}

function ScheduleForm({ api, profiles, who, selected, zone, saved, cancel }: {
  api: DesktopApi; profiles: CounterpartProfile[]; who: string; selected: string | null; zone?: string;
  saved: (id: string) => void; cancel: () => void;
}) {
  const active = profiles.filter((profile) => profile.status === "active");
  const [id, setId] = useState(active.find((profile) => profile.id === who)?.id ?? DEFAULT_COUNTERPART_ID);
  const [chats, setChats] = useState<Conversation[]>();
  const [chat, setChat] = useState("");
  const [clock, setClock] = useState("08:00");
  const [tz, setTz] = useState(zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [draft, setDraft] = useState(suggestion(active.find((profile) => profile.id === id)?.templateId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void api.list(id).then((list) => {
      if (!live) return;
      setChats(list);
      setChat(list.find((entry) => entry.id === selected)?.id ?? list[0]?.id ?? "");
    }).catch((reason) => { if (live) setError(errorText(reason, "Could not load chats.")); });
    return () => { live = false; };
  }, [api, id, selected]);

  async function save() {
    if (!chat || busy || !draft.prompt.trim()) return;
    setBusy(true);
    try {
      await api.schedule(chat, { prompt: draft.prompt.trim(), cron: scheduleFor(clock, draft.repeat), timeZone: tz });
      saved(id);
    } catch (reason) {
      setError(errorText(reason, "Could not save the routine."));
      setBusy(false);
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <fieldset disabled={busy}>
      <div className="settings-grid">
        <label>Who should do it?
          <select value={id} onChange={(event) => {
            const next = event.target.value;
            setId(next); setChats(undefined); setChat(""); setError("");
            setDraft(suggestion(active.find((profile) => profile.id === next)?.templateId));
          }}>{active.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select>
        </label>
        <label>Deliver to
          <select required value={chat} onChange={(event) => setChat(event.target.value)}>
            {!chats?.length && <option value="">{chats ? "Start a chat first" : "Loading chats…"}</option>}
            {chats?.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
          </select>
        </label>
        <label className="routine-wide">What should happen?
          <textarea rows={3} required value={draft.prompt} onChange={(event) => setDraft({ ...draft, prompt: event.target.value })} />
        </label>
        <label>Repeat<select value={draft.repeat} onChange={(event) => setDraft({ ...draft, repeat: event.target.value })}>
          <option value="*">Every day</option><option value="1-5">Weekdays</option>
          {days.map((day, index) => <option key={day} value={index}>Every {day}</option>)}
        </select></label>
        <label>Time<input type="time" required value={clock} onChange={(event) => setClock(event.target.value)} /></label>
        <label className="routine-wide">Time zone<select value={tz} onChange={(event) => setTz(event.target.value)}>
          {zones(tz).map((value) => <option key={value}>{value}</option>)}
        </select></label>
      </div>
      <p className="routine-note">Drafts use this chat without opening apps or files. If this computer is off, missed times become one draft when it comes back online.</p>
      {error && <p role="alert" className="inline-error">{error}</p>}
      <div className="routine-bar"><button type="button" className="quiet-button" onClick={cancel}>Cancel</button>
        <button className="button button-green" disabled={!chat || !draft.prompt.trim()}>Save routine</button></div>
    </fieldset>
  </form>;
}

export function Routines({ api, profiles, who, selected, zone, dismiss, open, suggest }: {
  api: DesktopApi; profiles: CounterpartProfile[]; who: string; selected: string | null; zone?: string;
  dismiss: () => void; open: (id: string, chat: string) => void; suggest?: boolean;
}) {
  const [creating, setCreating] = useState(!!suggest);
  const [filter, setFilter] = useState("");
  const [week, setWeek] = useState(false);
  const [items, setItems] = useState<RoutineOverview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (busy || creating) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const rows = await api.routines();
        if (live) { setItems(rows); setError(""); }
      } catch (reason) {
        if (live) setError(errorText(reason, "Could not load routines."));
      }
      if (live) timer = setTimeout(refresh, 30_000);
    }
    void refresh();
    return () => { live = false; clearTimeout(timer); };
  }, [api, busy, creating]);
  const [saveError, setSaveError] = useState("");
  async function toggle({ routine }: Entry) {
    setBusy(true); setSaveError("");
    try {
      await api.enableRoutine(routine.id, routine.enabled === false);
    } catch (reason) {
      setSaveError(errorText(reason, "Could not change this routine."));
    } finally {
      setBusy(false);
    }
  }
  const rows = items?.filter((item) => !filter || owner(item) === filter) ?? [];
  const profile = (item: Entry) => profiles.find((entry) => entry.id === owner(item));
  const show = (item: Entry) => open(owner(item), item.conversation.id);
  return <Frame wide title={creating ? "New routine" : "Routines"} dismiss={dismiss}
    footer={<p>Upcoming times are shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>}>
    {creating ? <ScheduleForm api={api} profiles={profiles} who={filter || who} selected={selected} zone={zone}
      cancel={() => setCreating(false)} saved={(id) => { setFilter(id); setItems(undefined); setCreating(false); setWeek(false); }} /> : <>
      <div className="routine-bar">
        <select aria-label="Filter by counterpart" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">All counterparts</option>
          {profiles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
        <button className="quiet-button" aria-pressed={!week} onClick={() => setWeek(false)}>List</button>
        <button className="quiet-button" aria-pressed={week} onClick={() => setWeek(true)}>Week</button>
        <button className="button button-green" onClick={() => setCreating(true)}>New routine</button>
      </div>
      <p className="routine-note">Scheduled drafts and app events share a rolling 24-hour limit of 24 requests per counterpart and 100 across this computer.</p>
      {(saveError || error) && <p className="inline-error" role="alert">{saveError || error}</p>}
      {!items && !error && <p className="routine-note" role="status">Loading routines…</p>}
      {items && !rows.length && <p className="routine-note">No routines yet. Try a daily briefing or a weekly summary.</p>}
      {!week && rows.map((item) => <RoutineRow key={item.routine.id} item={item} name={profile(item)?.name ?? "Counterpart"}
        archived={profile(item)?.status === "archived"} busy={busy} toggle={() => void toggle(item)} open={() => show(item)} />)}
      {week && !!rows.length && <>
        {weekOf(rows.filter((item) => profile(item)?.status === "active"), new Date()).map(({ start, events }) =>
          <section className="routine-day" key={start.getTime()}>
            <h3>{date.format(start)}</h3>
            <div>{events.length === 0 ? "Free" : events.map(({ item, at }) =>
              <button key={item.routine.id + at} onClick={() => show(item)}>
                <time>{time.format(at)}</time> {profile(item)?.name} · {item.routine.prompt}
              </button>)}</div>
          </section>)}
        {rows.some((item) => item.upcoming.length === 100) && <p className="routine-note">Showing up to 100 times per routine.</p>}
      </>}
    </>}
  </Frame>;
}
