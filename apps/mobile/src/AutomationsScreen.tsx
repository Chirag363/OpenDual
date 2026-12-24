// Everything the bots do by themselves: when it runs next, how it went, and turning it off.
import type { CompanionClient } from "@opendual/companion-client";
import { endingText, nextDayLabel, oneOffText, plainSchedule, promptTitle, routineFacts, skipped, type CronRoutine } from "@opendual/conversation";
import { DEFAULT_COUNTERPART_ID } from "@opendual/protocol";
import type { PhoneAutomations } from "@opendual/protocol/companion";
import { Plus } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { AutomationForm } from "./AutomationForm";
import { Avatar } from "./Avatar";
import { Banner, BottomSheet, Button, Card, EmptyState, ErrorState, Header, SkeletonRows } from "./components";
import { profileOf, type ConversationsData, type OpenChat } from "./ConversationsScreen";
import { useRemote } from "./remote";
import { fonts, useTheme } from "./theme";

type Item = PhoneAutomations["items"][number];
type AppItem = PhoneAutomations["apps"][number];
const dateTime = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ownerOf = ({ conversation }: Item) => conversation.counterpartId ?? DEFAULT_COUNTERPART_ID;
const titleOf = ({ routine }: Item) => routine.kind === "cron" ? routine.name?.trim() || promptTitle(routine.prompt) : oneOffText(routine).label;

/** What a row says under its title. */
function factsOf(item: Item): { when: string; more: string; text: string; note?: string } {
  const { routine, last } = item;
  if (routine.kind !== "cron") return { when: `Runs once, ${dateTime.format(routine.dueAt)}`, more: "", text: oneOffText(routine).text };
  const { result, access } = routineFacts(routine, last, ownerOf(item) === DEFAULT_COUNTERPART_ID);
  return {
    when: `${plainSchedule(routine.cron)}. ${routine.enabled === false ? "Paused" : `Next: ${nextDayLabel(routine.dueAt)}`}`,
    more: `${result} · ${access}`, text: routine.prompt,
    note: routine.skipReason ? skipped[routine.skipReason] : routine.watch?.problem && `Last check: ${routine.watch.problem}`,
  };
}

export function AutomationsScreen({ client, data, onOpen, onForm }: {
  client: CompanionClient; data: ConversationsData; onOpen: (chat: OpenChat) => void;
  /** A form is open, or closed again: the tabs under it would throw away what is being written. */
  onForm?: (open: boolean) => void;
}) {
  const { tokens } = useTheme();
  const { people } = data;
  const read = useCallback(() => client.call({ op: "automations" }), [client]);
  const { value, problem, refreshing, busy, load, act } = useRemote(read, "Could not load your automations.", 30_000);
  const [form, setForm] = useState<{ editing?: CronRoutine }>();
  const writing = !!form;
  useEffect(() => { onForm?.(writing); return () => onForm?.(false); }, [onForm, writing]);
  const [chosen, setChosen] = useState<Item>();
  const [deleting, setDeleting] = useState(false);

  const close = () => { setChosen(undefined); setDeleting(false); };
  function open(counterpartId: string, conversation: OpenChat["conversation"]) {
    const counterpart = profileOf(people, counterpartId);
    if (counterpart) onOpen({ conversation, counterpart });
  }
  if (form) {
    return <AutomationForm client={client} people={people} who={data.who} editing={form.editing} onCancel={() => setForm(undefined)}
      onDone={() => { setForm(undefined); void load(); }} />;
  }

  const change = (automationId: string, enabled: boolean) => act(() => client.call({ op: "changeAutomation", automationId, enabled }), "Could not change this automation.");
  const chosenId = chosen?.routine.id ?? "";
  const reachable = chosen && profileOf(people, ownerOf(chosen));
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Automations" actions={
        <Pressable accessibilityRole="button" accessibilityLabel="New automation" onPress={() => setForm({})} disabled={!value} style={[styles.add, { opacity: value ? 1 : 0.4 }]}>
          <Plus size={22} color={tokens.text} />
        </Pressable>} />
      {problem && value ? <Banner tone="warn" text={problem} actionLabel="Retry" onAction={() => void load()} /> : null}
      {!value ? problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={4} /> : (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={tokens.accentInk} />}>
          {!value.items.length && !value.apps.length && <EmptyState title="No automations yet" body="Try a daily briefing or a weekly summary."
            actionLabel="New automation" onAction={() => setForm({})} />}
          {value.items.map((item) => {
            const { routine } = item;
            const facts = factsOf(item);
            const who = profileOf(people, ownerOf(item));
            return <Row key={routine.id} title={titleOf(item)} who={who} facts={facts} onPress={() => setChosen(item)}
              on={routine.kind === "cron" ? routine.enabled !== false && !!who : undefined} disabled={busy || !who}
              onSwitch={(enabled) => void change(routine.id, enabled)} />;
          })}
          {value.apps.map((item) => {
            const who = profileOf(people, item.counterpartId);
            return <Row key={item.id} title={item.title} who={who} facts={appFacts(item)} on={item.enabled && !!who} disabled={busy || !who}
              onPress={() => open(item.counterpartId, { id: item.conversationId, title: item.title })}
              onSwitch={(enabled) => void act(() => client.call({ op: "switchAppAutomation", automationId: item.id, enabled }), "Could not change this automation.")} />;
          })}
        </ScrollView>
      )}
      <BottomSheet visible={!!chosen} title={chosen ? titleOf(chosen) : ""} onClose={close}>
        {deleting ? <>
          <Text style={[styles.text, { color: tokens.text2, textAlign: "center" }]}>It stops running. What it already wrote stays in its chat.</Text>
          <Button label="Delete" variant="destructive" loading={busy} onPress={() => {
            void act(() => client.call({ op: "deleteAutomation", automationId: chosenId }), "Could not delete this automation.").then(close);
          }} />
          <Button label="Keep it" variant="secondary" onPress={() => setDeleting(false)} />
        </> : <>
          {reachable && <Button label="Open its chat" onPress={() => { const item = chosen; close(); open(ownerOf(item), item.conversation); }} />}
          {reachable && <Button label="Run now" variant="secondary" disabled={busy} onPress={() => {
            close();
            void act(() => client.call({ op: "runAutomation", automationId: chosenId }), "Could not run this automation now.");
          }} />}
          {reachable && chosen.routine.kind === "cron" && <Button label="Edit" variant="secondary" onPress={() => {
            const { routine } = chosen;
            close();
            if (routine.kind === "cron") setForm({ editing: routine });
          }} />}
          <Button label="Delete" variant="secondary" onPress={() => setDeleting(true)} />
        </>}
      </BottomSheet>
    </View>
  );
}

function appFacts(item: AppItem): ReturnType<typeof factsOf> {
  return {
    when: `${item.app === "gmail" ? "New Gmail messages" : "Upcoming Google Calendar meetings"}. ${item.enabled ? "Checked every five minutes" : "Paused"}`,
    more: `${item.last ? `Last: ${endingText(item.last)}` : "No runs yet"} · Drafts only`, text: item.prompt,
    note: item.skipped && skipped[item.skipped],
  };
}

function Row({ title, who, facts, on, disabled, onPress, onSwitch }: {
  title: string;
  /** Missing when its bot is archived. */
  who: ReturnType<typeof profileOf>; facts: ReturnType<typeof factsOf>;
  /** Undefined for work that runs once, which has nothing to turn off. */
  on?: boolean; disabled: boolean; onPress: () => void; onSwitch: (on: boolean) => void;
}) {
  const { tokens } = useTheme();
  const small = [styles.text, { color: tokens.text2 }];
  return (
    <Card style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={[title, who?.name ?? "archived bot", facts.when, facts.more, facts.note].filter(Boolean).join(". ")}
        onPress={onPress} style={styles.about}>
        <Text numberOfLines={2} style={{ color: tokens.text, fontSize: 16, lineHeight: 22, fontFamily: fonts.semiBold }}>{title}</Text>
        <View style={styles.owner}>
          {who && <Avatar profile={who} size={20} />}
          <Text style={small}>{who?.name ?? "Its bot is archived"}</Text>
        </View>
        <Text style={small}>{facts.when}</Text>
        {facts.more ? <Text style={small}>{facts.more}</Text> : null}
        <Text numberOfLines={3} style={[styles.text, { color: tokens.text }]}>{facts.text}</Text>
        {facts.note ? <Text style={[styles.text, { color: tokens.warn }]}>{facts.note}</Text> : null}
      </Pressable>
      {on !== undefined && <Switch accessibilityLabel={`Run ${title}`} value={on} disabled={disabled} onValueChange={onSwitch}
        trackColor={{ false: tokens.lineStrong, true: tokens.accent }} thumbColor={tokens.onAccent} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  add: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 10, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  about: { flex: 1, minWidth: 0, gap: 4 },
  owner: { flexDirection: "row", alignItems: "center", gap: 6 },
  text: { fontSize: 13, lineHeight: 19, fontFamily: fonts.sans },
});
