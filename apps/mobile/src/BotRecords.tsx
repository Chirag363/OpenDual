// What a bot remembers, and what it did beyond reading.
import type { CompanionClient } from "@opendual/companion-client";
import { auditNote, auditOrigin, auditTitle } from "@opendual/conversation";
import type { AuditEntry } from "@opendual/protocol";
import type { PhoneCounterpart } from "@opendual/protocol/companion";
import { ChevronRight } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Banner, BottomSheet, Button, Card, EmptyState, ErrorState, Header, SkeletonRows } from "./components";
import { profileOf, type ConversationsData, type OpenChat } from "./ConversationsScreen";
import { errorText, useRemote } from "./remote";
import { fonts, useTheme } from "./theme";

interface Props { client: CompanionClient; data: ConversationsData; bot: PhoneCounterpart; onBack: () => void }

export function BotMemory({ client, data, bot, onBack }: Props) {
  const { tokens } = useTheme();
  const read = useCallback(() => client.call({ op: "memory", counterpartId: bot.id }), [client, bot.id]);
  const { value: facts, problem, refreshing, busy, load, act } = useRemote(read, "Could not load its memory.");
  const [chosen, setChosen] = useState<string>();
  const [forgetting, setForgetting] = useState(false);
  const fact = facts?.find(({ id }) => id === chosen);
  const close = () => { setChosen(undefined); setForgetting(false); };
  const change = (action: "forget" | "pin" | "unpin") => {
    if (fact) void act(() => client.call({ op: "changeMemory", counterpartId: bot.id, action, factId: fact.id }), "Could not change this fact.").then(close);
  };
  const nameOf = (id: string) => profileOf(data.people, id)?.name ?? "another bot";
  const small = [styles.small, { color: tokens.text2 }];
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Memory" subtitle={bot.name} onBack={onBack} />
      {problem && facts ? <Banner tone="warn" text={problem} actionLabel="Retry" onAction={() => void load()} /> : null}
      {!facts ? problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={4} /> : (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={tokens.accentInk} />}>
          {!facts.length && <EmptyState title="No memories yet" body={`Ask ${bot.name} in a chat to remember something.`} />}
          {facts.map((item) => {
            const own = item.owner === bot.id;
            const note = [item.source === "learned" && "Learned", item.pinned && "Pinned",
              !own ? `Shared by ${nameOf(item.owner)}` : item.recipients.length ? `Shared with ${item.recipients.map(nameOf).join(", ")}` : "Private"].filter(Boolean).join(" · ");
            return (
              <Card key={item.id}>
                <Pressable accessibilityRole={own ? "button" : undefined} accessibilityLabel={`${item.text}. ${note}`} disabled={!own} onPress={() => setChosen(item.id)} style={styles.row}>
                  <View style={styles.grow}>
                    <Text style={[styles.text, { color: tokens.text }]}>{item.text}</Text>
                    <Text style={small}>{note}</Text>
                  </View>
                  {own && <ChevronRight size={18} color={tokens.text3} />}
                </Pressable>
              </Card>
            );
          })}
          {facts.length > 0 && <Text style={small}>To share a fact with another bot, open Memory in Settings on your computer.</Text>}
        </ScrollView>
      )}
      <BottomSheet visible={!!fact} title={forgetting ? "Forget this?" : "This fact"} onClose={close}>
        <Text style={[styles.text, { color: tokens.text, textAlign: "center" }]} numberOfLines={6}>{fact?.text}</Text>
        {forgetting ? <>
          <Text style={[small, { textAlign: "center" }]}>It is removed for every bot. Past chats keep their history.</Text>
          <Button label="Forget" variant="destructive" loading={busy} onPress={() => change("forget")} />
          <Button label="Keep it" variant="secondary" onPress={() => setForgetting(false)} />
        </> : <>
          <Button label={fact?.pinned ? "Unpin" : "Pin"} variant="secondary" loading={busy} onPress={() => change(fact?.pinned ? "unpin" : "pin")} />
          <Text style={[small, { textAlign: "center" }]}>Pinned facts come first when {bot.name} works.</Text>
          <Button label="Forget" variant="secondary" disabled={busy} onPress={() => setForgetting(true)} />
        </>}
      </BottomSheet>
    </View>
  );
}

const PAGE = 50; // the host's page size
const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function BotHistory({ client, bot, onOpen, onBack }: Props & { onOpen: (chat: OpenChat) => void }) {
  const { tokens } = useTheme();
  const read = useCallback(() => client.call({ op: "actions", counterpartId: bot.id }), [client, bot.id]);
  const { value: newest, problem, refreshing, load } = useRemote(read, "Could not load what it did.");
  /** Pages below the newest one. They start again whenever that one is read again, so none are missed in between. */
  const [older, setOlder] = useState<AuditEntry[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  useEffect(() => { setOlder([]); setMore(newest?.length === PAGE); setFailed(""); }, [newest]);
  const entries = [...(newest ?? []), ...older];

  async function next() {
    const last = entries.at(-1);
    if (!last || busy) return;
    setBusy(true);
    setFailed("");
    try {
      const page = await client.call({ op: "actions", counterpartId: bot.id, before: last.seq });
      setOlder((shown) => [...shown, ...page.filter(({ seq }) => seq < (shown.at(-1)?.seq ?? last.seq))]);
      setMore(page.length === PAGE);
    } catch (error) {
      setFailed(errorText(error, "Could not load older actions.", true));
    } finally {
      setBusy(false);
    }
  }

  const trouble = failed || (newest && problem);
  const small = [styles.small, { color: tokens.text2 }];
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="What it did" subtitle={bot.name} onBack={onBack} />
      {trouble ? <Banner tone="warn" text={trouble} /> : null}
      {!newest ? problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={5} /> : (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={tokens.accentInk} />}>
          {entries.length ? <Text style={small}>Allowed by your approval rules, unless it says otherwise.</Text>
            : <EmptyState title="Nothing yet" body={`What ${bot.name} saves, sends or changes shows up here.`} />}
          {entries.map((entry) => {
            const title = auditTitle(entry, bot.name);
            const note = auditNote(entry);
            const usual = entry.result === "allowed" && !entry.grant && !note.warn;
            const facts = [when.format(entry.at), auditOrigin(entry), entry.title].filter(Boolean).join(" · ");
            return (
              <Card key={entry.seq}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${usual ? "" : `${note.text}. `}${facts}. Opens the chat.`}
                  onPress={() => onOpen({ conversation: { id: entry.conversationId, title: entry.title }, counterpart: bot })} style={styles.row}>
                  <View style={styles.grow}>
                    <Text style={[styles.text, { color: tokens.text, fontFamily: fonts.semiBold }]}>{title}</Text>
                    {!usual && <Text style={[styles.small, { color: note.warn ? tokens.warn : tokens.text2 }]}>{note.text}</Text>}
                    <Text style={small}>{facts}</Text>
                  </View>
                  <ChevronRight size={18} color={tokens.text3} />
                </Pressable>
              </Card>
            );
          })}
          {more && <Button label="Show older" variant="secondary" loading={busy} onPress={() => void next()} />}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 10, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  text: { fontSize: 15, lineHeight: 22, fontFamily: fonts.sans },
  small: { fontSize: 13, lineHeight: 19, fontFamily: fonts.sans },
});
