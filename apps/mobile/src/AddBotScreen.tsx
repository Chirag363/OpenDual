// Adding a bot, or bringing back an archived one. A new bot can use nothing until that is turned on at the computer.
import type { CompanionClient } from "@opendual/companion-client";
import type { SetupChoices } from "@opendual/protocol/companion";
import { randomUUID } from "expo-crypto";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Avatar } from "./Avatar";
import { AreaField, lines, nameProblem } from "./BotForm";
import { Banner, Button, Card, ErrorState, Field, Header, ListRow, SkeletonRows, useLeave } from "./components";
import { profileOf, type ConversationsData } from "./ConversationsScreen";
import { errorText, useRemote } from "./remote";
import type { SetupDone } from "./SetupScreen";
import { fonts, useTheme } from "./theme";

type Job = SetupChoices["jobs"][number];
const own: Job = { id: "custom", role: "Something else", description: "Describe the job yourself.", firstTask: "Help me define what I want you to handle." };

const suggested = (job: Job) => job === own ? "" : job.role;

export function AddBotScreen({ client, data, onDone, onBack }: {
  client: CompanionClient; data: ConversationsData; onDone: (done: SetupDone) => void; onBack: () => void;
}) {
  const { tokens } = useTheme();
  const { people } = data;
  const read = useCallback(async () => {
    const [{ jobs }, archived] = await Promise.all([client.call({ op: "setupChoices" }), client.call({ op: "archivedBots" })]);
    return { jobs: [...jobs, own], archived };
  }, [client]);
  const { value, problem, busy, load, act } = useRemote(read, "Could not load the jobs.");
  const [job, setJob] = useState<Job>();
  const [name, setName] = useState("");
  const [handles, setHandles] = useState("");
  // It starts in the area the owner was looking at.
  const [area, setArea] = useState(profileOf(people, data.who)?.areaId ?? "");
  // One id for every try, so a create that did arrive is found again rather than repeated.
  const [id, setId] = useState(randomUUID);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState("");
  const { back, sheet } = useLeave(!!job && (!!handles.trim() || name !== suggested(job)), () => { if (creating) return; if (job) setJob(undefined); else onBack(); });

  function choose(next: Job) {
    setJob(next);
    setName(suggested(next));
    setHandles("");
    setFailed("");
    setId(randomUUID());
  }

  async function create() {
    if (!job || creating) return;
    setCreating(true);
    setFailed("");
    try {
      await client.call({
        op: "createBot", counterpartId: id, templateId: job.id, name: name.trim(), ...(area && { areaId: area }),
        ...(job === own && { role: name.trim(), responsibilities: lines(handles) }),
      }).catch(async (error: unknown) => {
        // An earlier try may have made it and then lost its way: open that one, whatever was typed since.
        await client.call({ op: "bot", counterpartId: id }).catch(() => { throw error; });
      });
      const chats = await client.call({ op: "conversations", counterpartId: id });
      if (!chats.length) await client.call({ op: "createConversation", title: name.trim(), counterpartId: id });
      onDone({ bot: id, draft: job.firstTask });
    } catch (error) {
      setFailed(errorText(error, "Could not add the bot."));
      setCreating(false);
    }
  }

  async function restore(counterpartId: string) {
    const done = await act(async () => {
      const { revision } = await client.call({ op: "bot", counterpartId });
      await client.call({ op: "changeBot", counterpartId, revision, status: "active" });
    }, "Could not restore this bot.");
    if (!done) return;
    await data.load();
    data.setWho(counterpartId);
    onBack();
  }

  const heading = (text: string) => <Text accessibilityRole="header" style={{ color: tokens.text, fontSize: 15, fontFamily: fonts.semiBold }}>{text}</Text>;
  const note = (text: string) => <Text style={{ color: tokens.text2, fontSize: 13, lineHeight: 19, fontFamily: fonts.sans }}>{text}</Text>;
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Add a bot" onBack={back} />
      {failed || (value && problem) ? <Banner tone="error" text={failed || problem} /> : null}
      {!value ? problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={5} /> : job ? (
        <ScrollView key="details" contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <Field label="Name" value={name} maxLength={80} placeholder="Such as Invoice Tracker" onChangeText={setName} />
          <AreaField areas={people.dual?.areas ?? []} value={area} onChange={setArea} />
          {job === own ? <Field label="What it handles, one per line" multiline value={handles} onChangeText={setHandles} /> : note(job.description)}
          {nameProblem(name) ? note(nameProblem(name)) : null}
          {note("It starts with no access to files, apps or the web. Turn that on at your computer.")}
          <Button label="Create and open chat" loading={creating} disabled={!name.trim() || !!nameProblem(name) || (job === own && !lines(handles).length)} onPress={() => void create()} />
        </ScrollView>
      ) : (
        <ScrollView key="jobs" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
          {heading("What should it do?")}
          {note("Each bot does one job, with its own chats and memory.")}
          <Card>{value.jobs.map((item) => <ListRow key={item.id} title={item.role} subtitle={item.description} accessibilityLabel={`${item.role}. ${item.description}`} onPress={() => choose(item)} />)}</Card>
          {value.archived.length > 0 && <>
            {heading("Archived")}
            <Card>{value.archived.map((item) => <ListRow key={item.id} title={item.name} subtitle={item.role} accessibilityLabel={`Restore ${item.name}, ${item.role}`}
              right={<View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Avatar profile={item} size={28} />
                <Text style={{ color: tokens.accentInk, fontSize: 14, fontFamily: fonts.semiBold }}>Restore</Text></View>}
              onPress={() => { if (!busy) void restore(item.id); }} />)}</Card>
          </>}
        </ScrollView>
      )}
      {sheet}
    </View>
  );
}
