// Making or changing an automation on the phone. One made here only drafts in its chat.
import type { CompanionClient } from "@opendual/companion-client";
import { cronForPicker, plainSchedule, scheduleFor, suggestion, weekDays, type CronRoutine } from "@opendual/conversation";
import { DEFAULT_COUNTERPART_ID, type Conversation } from "@opendual/protocol";
import type { CompanionCounterparts } from "@opendual/protocol/companion";
import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Banner, Button, Field, Header, Select, TimeField, useBack } from "./components";
import { errorText } from "./remote";
import { fonts, useTheme } from "./theme";

const repeats = [
  { value: "*", label: "Every day" }, { value: "1-5", label: "Weekdays" },
  ...weekDays.map((day, index) => ({ value: String(index), label: `Every ${day}` })),
];
const NEW_CHAT = "new";
const CUSTOM = "custom";

export function AutomationForm({ client, people, who, editing, onDone, onCancel }: {
  client: CompanionClient; people: CompanionCounterparts;
  /** The bot it starts with. */
  who: string;
  editing?: CronRoutine; onDone: () => void; onCancel: () => void;
}) {
  const { tokens } = useTheme();
  const template = (id: string) => people.counterparts.find((item) => item.id === id)?.templateId;
  const [bot, setBot] = useState(who);
  const [chats, setChats] = useState<Conversation[]>();
  const [chat, setChat] = useState(NEW_CHAT);
  const [name, setName] = useState(editing?.name ?? "");
  const [typed, setTyped] = useState(editing?.prompt);
  const prompt = typed ?? suggestion(template(bot)).prompt;
  const picked = editing && cronForPicker(editing.cron);
  const [clock, setClock] = useState(picked?.clock ?? "08:00");
  // A schedule the picker cannot show stays exactly as it is until the owner picks another one.
  const [repeat, setRepeat] = useState(picked?.repeat ?? (editing ? CUSTOM : suggestion(template(who)).repeat));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const made = useRef<{ bot: string; id: string }>(undefined); // a chat made by a try that then failed is used again
  const timeZone = editing?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cancel = () => { if (!busy) onCancel(); };
  useBack(cancel);

  useEffect(() => {
    if (editing) return;
    let live = true;
    setChats(undefined);
    setChat(NEW_CHAT);
    void client.call({ op: "conversations", ...(bot !== DEFAULT_COUNTERPART_ID && { counterpartId: bot }) }).then((found) => {
      if (!live) return;
      const newest = [...found].sort((a, b) => b.createdAt - a.createdAt);
      setChats(newest);
      setChat(newest[0]?.id ?? NEW_CHAT);
    }).catch((error: unknown) => { if (live) setProblem(errorText(error, "Could not load the chats.")); });
    return () => { live = false; };
  }, [client, bot, editing]);

  async function chatId(): Promise<string> {
    if (chat !== NEW_CHAT) return chat;
    if (made.current?.bot !== bot) {
      const { id } = await client.call({
        op: "createConversation", title: name.trim() || "Automations", ...(bot !== DEFAULT_COUNTERPART_ID && { counterpartId: bot }),
      });
      made.current = { bot, id };
    }
    return made.current.id;
  }

  async function save() {
    if (busy || !prompt.trim()) return;
    setBusy(true);
    setProblem("");
    const input = {
      ...(name.trim() && { name: name.trim() }), prompt: prompt.trim(), timeZone,
      cron: repeat === CUSTOM && editing ? editing.cron : scheduleFor(clock, repeat),
    };
    try {
      if (editing) await client.call({ op: "changeAutomation", automationId: editing.id, ...input });
      else await client.call({ op: "createAutomation", conversationId: await chatId(), ...input });
      onDone();
    } catch (error) {
      setProblem(errorText(error, "Could not save the automation."));
      setBusy(false);
    }
  }

  const note = (text: string) => <Text style={{ color: tokens.text2, fontSize: 13, lineHeight: 19, fontFamily: fonts.sans }}>{text}</Text>;
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title={editing ? "Edit automation" : "New automation"} onBack={cancel} />
      {problem ? <Banner tone="error" text={problem} /> : null}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        <Field label="Name" value={name} maxLength={200} placeholder="Optional, such as Morning briefing" onChangeText={setName} />
        {!editing && <>
          <Select label="Who should do it?" value={bot} onChange={setBot}
            options={people.counterparts.map((item) => ({ value: item.id, label: item.name, detail: item.role }))} />
          <Select label="Deliver to" value={chat} onChange={setChat} disabled={!chats}
            options={[...(chats ?? []).map((item) => ({ value: item.id, label: item.title })), { value: NEW_CHAT, label: "A new chat" }]} />
        </>}
        <Field label="What should happen?" multiline value={prompt} maxLength={16_000} onChangeText={setTyped} />
        <Select label="Repeat" value={repeat} onChange={setRepeat}
          options={[...repeats, ...(editing && !picked ? [{ value: CUSTOM, label: plainSchedule(editing.cron) }] : [])]} />
        {repeat !== CUSTOM && <TimeField label="Time" value={clock} onChange={setClock} />}
        {note(`Times are for ${timeZone.replaceAll("_", " ")}.`)}
        {note(editing ? "It keeps running in the same chat and may do what it could before."
          : "It drafts in its chat without opening apps or files. To let it use the project folder, make it on your computer.")}
        <Button label={editing ? "Save changes" : "Save automation"} loading={busy} disabled={!prompt.trim() || (!editing && !chats)} onPress={() => void save()} />
      </ScrollView>
    </View>
  );
}
