import { Plus, Settings as SettingsIcon, SquarePen } from "lucide-react";
import type { Activity, Conversation, CounterpartProfile } from "@opendual/protocol";
import type { FeedState } from "../shared/bridge.ts";
import { Avatar } from "./identity.tsx";

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** One line on what a counterpart is doing: waiting on the owner beats working beats idle. */
export function statusOf(id: string, activity: Activity[]): { text: string; tone: "waiting" | "working" | "idle" } {
  const mine = activity.filter((item) => item.counterpartId === id);
  const waiting = mine.find((item) => item.state === "waiting");
  if (waiting) return { text: "Waiting for your approval", tone: "waiting" };
  const working = mine.find((item) => item.state === "working");
  if (working) return { text: `Working on ${working.title}`, tone: "working" };
  return { text: "Ready", tone: "idle" };
}

export function Rail({ profiles, who, activity, conversations, selected, connection, switchTo, openChat, newChat, create, settings }: {
  profiles: CounterpartProfile[];
  who: string;
  activity: Activity[];
  conversations: Conversation[];
  selected: string | null;
  connection: FeedState;
  switchTo: (id: string) => void;
  openChat: (counterpartId: string, conversationId: string | null) => void;
  newChat: () => void;
  create: () => void;
  settings: () => void;
}) {
  const waiting = activity.filter((item) => item.state === "waiting");
  const current = profiles.find(({ id }) => id === who);
  const nameOf = (id: string) => profiles.find((profile) => profile.id === id)?.name ?? "OpenDual";
  return (
    <aside className="sidebar" aria-label="Counterparts and conversations">
      <div className="brand"><span className="brand-mark" aria-hidden="true" /><span>OpenDual</span></div>

      <section className={`needs-you ${waiting.length ? "needs-you-on" : ""}`} aria-label="Needs you">
        <h2><span className={`dot ${waiting.length ? "" : "dot-quiet"}`} aria-hidden="true" />Needs you<span className="needs-count">{waiting.length ? `${waiting.length} waiting` : "All clear"}</span></h2>
        {waiting.slice(0, 3).map((item) => (
          <button type="button" key={item.conversationId} onClick={() => openChat(item.counterpartId, item.conversationId)}>
            <strong>{nameOf(item.counterpartId)}</strong><span>{item.title}</span>
          </button>
        ))}
      </section>

      <div className="sidebar-label sidebar-label-row">Counterparts
        <button type="button" className="icon-button small-icon" aria-label="Create counterpart" title="Create counterpart" onClick={create}><Plus aria-hidden="true" /></button>
      </div>
      <nav className="counterpart-list" aria-label="Counterparts">
        {profiles.filter((profile) => profile.status === "active").map((profile) => {
          const status = statusOf(profile.id, activity);
          return (
            <button type="button" key={profile.id} className="counterpart-link" aria-current={profile.id === who ? "true" : undefined} onClick={() => switchTo(profile.id)}>
              <span className="avatar-wrap"><Avatar profile={profile} size={34} /><span className={`presence presence-${status.tone}`} aria-hidden="true" /></span>
              <span className="counterpart-text">
                <span className="counterpart-name"><strong>{profile.name}</strong><span>{profile.role}</span></span>
                <span className={`counterpart-status status-${status.tone}`}>{status.text}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-label sidebar-label-row">Chats with {current?.name ?? "OpenDual"}
        <button type="button" className="icon-button small-icon" aria-label="New conversation" title="New conversation" onClick={newChat}><SquarePen aria-hidden="true" /></button>
      </div>
      <nav className="conversation-list" aria-label="Conversation history">
        {conversations.map((conversation) => (
          <button type="button" key={conversation.id} className="conversation-link" aria-current={selected === conversation.id ? "page" : undefined} onClick={() => openChat(who, conversation.id)}>
            <span title={conversation.title}>{conversation.title}</span><time dateTime={new Date(conversation.createdAt).toISOString()}>{dateFormat.format(conversation.createdAt)}</time>
          </button>
        ))}
        {!conversations.length && <p className="sidebar-empty">No chats yet</p>}
      </nav>

      <footer className="sidebar-footer">
        <button type="button" className="settings-button" onClick={settings}><SettingsIcon aria-hidden="true" />Settings</button>
        <span className="host-status" role="status"><span className={`dot ${connection === "live" ? "dot-green" : ""}`} />
          {connection === "live" ? "Running on this computer" : connection === "connecting" ? "Starting the local host" : "Reconnecting to the local host"}
        </span>
      </footer>
    </aside>
  );
}
