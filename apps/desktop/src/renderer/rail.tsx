import { Archive, CalendarClock, Inbox, MessageSquare, Monitor, Pencil, Plus, Server, Settings as SettingsIcon, SquarePen } from "lucide-react";
import { DEFAULT_COUNTERPART_ID, type Activity, type Conversation, type CounterpartProfile, type Inbox as InboxFeed } from "@opendual/protocol";
import type { FeedState, RemoteState } from "../shared/bridge.ts";
import { statusOf } from "@opendual/conversation";
import { OpenDualMark } from "./brand-mark.tsx";
import { Avatar } from "./identity.tsx";

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** Whether a counterpart finished work the owner has not looked at since `seenAt`. */
export function unread(id: string, recent: InboxFeed["recent"], seenAt: number): boolean {
  return recent.some((item) => item.counterpartId === id && item.finishedAt > seenAt);
}

export function Rail({ profiles, who, activity, recent, seen, conversations, selected, connection, inboxOpen, inbox, routines, switchTo, openChat, newChat, create, edit, archive, settings, computers, switchComputer, addComputer }: {
  profiles: CounterpartProfile[];
  who: string;
  activity: Activity[];
  recent: InboxFeed["recent"];
  /** When the owner last looked at each counterpart. */
  seen: (id: string) => number;
  conversations: Conversation[];
  selected: string | null;
  connection: FeedState;
  inboxOpen: boolean;
  inbox: () => void;
  routines: () => void;
  switchTo: (id: string) => void;
  openChat: (counterpartId: string, conversationId: string | null) => void;
  newChat: () => void;
  create: () => void;
  edit: (id: string) => void;
  archive: (id: string) => void;
  settings: () => void;
  /** This computer and the servers saved here; absent until loaded. */
  computers?: RemoteState;
  switchComputer: (id: string | null) => void;
  addComputer: () => void;
}) {
  const using = computers?.servers.find(({ id }) => id === computers.active);
  const archived = profiles.filter((profile) => profile.status === "archived");
  const waiting = activity.filter((item) => item.state === "waiting");
  const current = profiles.find(({ id }) => id === who);
  return (
    <aside className="sidebar" aria-label="Counterparts and conversations">
      <div className="brand"><OpenDualMark /><span>OpenDual</span></div>

      <button type="button" className={`inbox-link ${waiting.length ? "inbox-link-on" : ""}`} aria-pressed={inboxOpen} aria-controls={inboxOpen ? "inbox-panel" : undefined} onClick={inbox}>
        <Inbox aria-hidden="true" /><span>Inbox</span><span className="needs-count">{waiting.length ? `${waiting.length} waiting` : "All clear"}</span>
      </button>

      <div className="sidebar-label sidebar-label-row">Counterparts
        <button type="button" className="icon-button small-icon" aria-label="Create counterpart" title="Create counterpart" onClick={create}><Plus aria-hidden="true" /></button>
      </div>
      <nav className="counterpart-list" aria-label="Counterparts">
        {profiles.filter((profile) => profile.status === "active").map((profile) => {
          const status = profile.paused ? { text: "Paused", tone: "idle" as const } : statusOf(profile.id, activity);
          const showStatus = Boolean(profile.paused) || status.tone !== "idle";
          const fresh = profile.id !== who && unread(profile.id, recent, seen(profile.id));
          return (
            <div className="counterpart-row" key={profile.id}>
              <button type="button" className="counterpart-link" aria-current={profile.id === who ? "true" : undefined} onClick={() => switchTo(profile.id)}>
                <span className="avatar-wrap"><Avatar profile={profile} size={28} state={status.tone} />{status.tone !== "idle" && <span className={`presence presence-${status.tone}`} aria-hidden="true" />}</span>
                <span className="counterpart-text">
                  <span className="counterpart-name"><strong title={profile.name}>{profile.name}</strong>
                    {fresh && <span className="unread-dot" title="Finished new work"><span className="sr-only">, finished new work</span></span>}</span>
                  {showStatus && <span className={`counterpart-status status-${status.tone}`}>{status.text}</span>}
                </span>
              </button>
              <span className="row-actions">
                <button type="button" className="icon-button small-icon" aria-label={`Edit ${profile.name}`} title="Edit" onClick={() => edit(profile.id)}><Pencil aria-hidden="true" /></button>
                {profile.id !== DEFAULT_COUNTERPART_ID && <button type="button" className="icon-button small-icon" aria-label={`Archive ${profile.name}`} title="Archive"
                  onClick={() => archive(profile.id)}><Archive aria-hidden="true" /></button>}
              </span>
            </div>
          );
        })}
      </nav>
      {archived.length > 0 && <details className="archived-group" open={archived.some(({ id }) => id === who) || undefined}>
        <summary>Archived <span>{archived.length}</span></summary>
        {archived.map((profile) => <button type="button" key={profile.id} className="counterpart-link" aria-current={profile.id === who ? "true" : undefined}
          onClick={() => switchTo(profile.id)}>
          <Avatar profile={profile} size={24} />
          <span className="counterpart-name"><strong title={profile.name}>{profile.name}</strong></span>
        </button>)}
      </details>}

      <div className="sidebar-label">Chats with {current?.name ?? "OpenDual"}</div>
      <button type="button" className="new-chat" onClick={newChat}><SquarePen aria-hidden="true" />New chat</button>
      <nav className="conversation-list" aria-label="Conversation history">
        {conversations.map((conversation) => (
          <button type="button" key={conversation.id} className="conversation-link" aria-current={selected === conversation.id ? "page" : undefined} onClick={() => openChat(who, conversation.id)}>
            <MessageSquare className="conversation-icon" aria-hidden="true" /><span title={conversation.title}>{conversation.title}</span><time dateTime={new Date(conversation.createdAt).toISOString()}>{dateFormat.format(conversation.createdAt)}</time>
          </button>
        ))}
        {!conversations.length && <p className="sidebar-empty">No chats yet</p>}
      </nav>

      <div className="sidebar-label">Tools</div>
      <button type="button" className="inbox-link" onClick={routines}><CalendarClock aria-hidden="true" /><span>Automations</span></button>
      <footer className="sidebar-footer">
        <div className="computer-switch" role="group" aria-label="Computer">
          <button type="button" title="This computer" aria-label="This computer" aria-pressed={!using} onClick={() => switchComputer(null)}><Monitor aria-hidden="true" /></button>
          {computers?.servers.map(({ id, name, target }) => <button type="button" key={id} title={`${name} (${target})`} aria-label={name}
            aria-pressed={using?.id === id} onClick={() => switchComputer(id)}><Server aria-hidden="true" /></button>)}
          <button type="button" className="computer-add" title="Add a server" aria-label="Add a server" onClick={addComputer}><Plus aria-hidden="true" /></button>
        </div>
        <button type="button" className="settings-button" onClick={settings}><SettingsIcon aria-hidden="true" />Settings</button>
        <span className="host-status" role="status"><span className={`dot ${connection === "live" ? "dot-green" : ""}`} />
          {connection === "live" ? (using ? `Connected to ${using.name}` : "Running on this computer")
            : connection === "connecting" ? (using ? `Connecting to ${using.name}` : "Starting the local host") : (using ? `Reconnecting to ${using.name}` : "Reconnecting to the local host")}
        </span>
      </footer>
    </aside>
  );
}
