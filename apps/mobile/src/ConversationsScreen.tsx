import type { CompanionClient } from "@opendual/companion-client";
import { CompanionError } from "@opendual/companion-client";
import { mergeConversations, statusOf } from "@opendual/conversation";
import { DEFAULT_COUNTERPART_ID, type Conversation } from "@opendual/protocol";
import type { CompanionCounterparts, PhoneCounterpart } from "@opendual/protocol/companion";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "./Avatar";
import { colors, shared } from "./theme";

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const REFRESH_MS = 5000;

/** Who a desktop from before counterparts has: the default Dual alone. */
export const solo: CompanionCounterparts = {
  counterparts: [{ id: DEFAULT_COUNTERPART_ID, name: "OpenDual", role: "Your assistant", templateId: "personal", color: undefined }],
  activity: [],
};

export interface OpenChat {
  conversation: Pick<Conversation, "id" | "title">;
  counterpart: PhoneCounterpart;
}

export function ConversationsScreen({ client, name, people, setPeople, who, setWho, onOpen, onUnpair }: {
  client: CompanionClient;
  name: string;
  /** Everyone and whose chats are listed. Kept by the app, so coming back from a chat returns to the same counterpart. */
  people: CompanionCounterparts;
  setPeople: (people: CompanionCounterparts) => void;
  who: string;
  setWho: (id: string) => void;
  onOpen: (chat: OpenChat) => void;
  onUnpair: () => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [chats, setChats] = useState<{ who: string; items: Conversation[] }>();
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<{ text: string; unpaired: boolean }>();
  const [offline, setOffline] = useState("");
  const asked = useRef(0);

  const fail = useCallback((error: unknown, fallback: string) => {
    setProblem({ text: error instanceof Error ? error.message : fallback, unpaired: error instanceof CompanionError && error.status === 401 });
  }, []);

  const load = useCallback(async () => {
    const mine = ++asked.current; // a slow answer for the last counterpart must not replace this one's chats
    setLoading(true);
    try {
      const list = await client.counterparts() ?? solo;
      if (mine !== asked.current) return;
      setPeople(list);
      if (!list.counterparts.some(({ id }) => id === who)) {
        setWho(DEFAULT_COUNTERPART_ID); // archived on the computer; this loads again for the default Dual
        return;
      }
      const items = await client.call({ op: "conversations", ...(who !== DEFAULT_COUNTERPART_ID && { counterpartId: who }) });
      if (mine !== asked.current) return;
      setChats({ who, items: mergeConversations([], items) });
      setProblem(undefined);
      setOffline("");
    } catch (error) {
      if (mine === asked.current) fail(error, "Could not load your chats.");
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [client, who, setWho, setPeople, fail]);
  useEffect(() => { void load(); }, [load]);

  // What needs the owner can come up while this screen is open. One request at a time, and only while the app is in front.
  const unpaired = problem?.unpaired ?? false;
  useEffect(() => {
    if (unpaired) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const next = () => {
      timer = setTimeout(() => {
        if (AppState.currentState !== "active") return next();
        void client.counterparts().then((list) => {
          if (!alive || !list) return; // an older desktop has nothing to ask for again
          setPeople(list);
          setOffline("");
          next();
        }).catch((error: unknown) => {
          if (!alive) return;
          if (error instanceof CompanionError && error.status === 401) return fail(error, "");
          // Say so, rather than leave an old "Ready" on screen.
          setOffline(error instanceof Error ? error.message : "Cannot reach OpenDual.");
          next();
        });
      }, REFRESH_MS);
    };
    next();
    const state = AppState.addEventListener("change", (now) => { if (now === "active") void load(); });
    return () => {
      alive = false;
      clearTimeout(timer);
      state.remove();
    };
  }, [client, load, setPeople, fail, unpaired]);

  const profileOf = (id: string) => people.counterparts.find((item) => item.id === id);
  const current = profileOf(who) ?? people.counterparts[0] ?? solo.counterparts[0]!;
  const status = statusOf(current.id, people.activity);
  const waiting = people.activity.filter((item) => item.state === "waiting");
  const items = chats?.who === who ? chats.items : [];

  async function create() {
    setCreating(true);
    try {
      const conversation = await client.call({
        op: "createConversation", title: "From my phone", ...(current.id !== DEFAULT_COUNTERPART_ID && { counterpartId: current.id }),
      });
      onOpen({ conversation, counterpart: current });
    } catch (error) {
      // It may have been created anyway, so show the list again before another try.
      if (error instanceof CompanionError && error.outcomeUnknown) await load();
      fail(error, "Could not start a chat.");
      setCreating(false);
    }
  }

  return (
    <View style={shared.screen}>
      <View style={shared.header}>
        <Text style={shared.headerTitle}>OpenDual</Text>
        <Pressable accessibilityRole="button" onPress={() => Alert.alert("Unpair this phone?", `“${name}” will need a new pairing code to connect again.`, [
          { text: "Cancel", style: "cancel" },
          { text: "Unpair", style: "destructive", onPress: () => void onUnpair() },
        ])}><Text style={shared.headerAction}>Unpair</Text></Pressable>
      </View>
      {(problem || offline !== "") && (
        <View style={styles.banner} accessibilityLiveRegion="polite">
          <Text style={shared.error}>{problem?.text ?? offline}</Text>
          {unpaired && <Pressable accessibilityRole="button" onPress={() => void onUnpair()}><Text style={styles.bannerAction}>Pair again</Text></Pressable>}
        </View>
      )}
      {waiting.length > 0 && (
        <View style={styles.waiting}>
          <Text style={styles.label}>Waiting for you</Text>
          {waiting.map((item) => {
            const counterpart = profileOf(item.counterpartId);
            return counterpart && (
              <Pressable key={item.conversationId} accessibilityRole="button" style={styles.waitingRow}
                onPress={() => onOpen({ conversation: { id: item.conversationId, title: item.title }, counterpart })}>
                <Avatar profile={counterpart} size={30} />
                <View style={styles.grow}>
                  <Text style={styles.title} numberOfLines={1}>{counterpart.name}</Text>
                  <Text style={shared.muted} numberOfLines={1}>{item.title}</Text>
                </View>
                <Text style={styles.warn}>Needs your approval</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {people.counterparts.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picker} contentContainerStyle={styles.pickerRow} accessibilityRole="radiogroup">
          {people.counterparts.map((item) => {
            const { text, tone } = statusOf(item.id, people.activity);
            return (
              <Pressable key={item.id} style={[styles.person, item.id === current.id && styles.personOn]} onPress={() => setWho(item.id)}
                accessibilityRole="radio" accessibilityState={{ checked: item.id === current.id }} accessibilityLabel={`${item.name}, ${item.role}. ${text}`}>
                <View>
                  <Avatar profile={item} size={44} />
                  {tone !== "idle" && <View style={[styles.badge, tone === "waiting" && styles.badgeWaiting]} />}
                </View>
                <Text style={styles.personName} numberOfLines={1}>{item.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={styles.about}>
        <Text style={styles.aboutName}>{current.name}</Text>
        <Text style={[shared.muted, status.tone === "waiting" && styles.warn]} numberOfLines={1}>{current.role} · {status.text}</Text>
      </View>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
        contentContainerStyle={items.length ? undefined : styles.empty}
        ListEmptyComponent={loading || problem ? undefined : <Text style={shared.muted}>No chats with {current.name} yet. Start one below.</Text>}
        renderItem={({ item }) => (
          <Pressable style={styles.row} accessibilityRole="button" onPress={() => onOpen({ conversation: item, counterpart: current })}>
            <Text style={[styles.title, styles.grow]} numberOfLines={1}>{item.title}</Text>
            <Text style={shared.muted}>{dateFormat.format(item.createdAt)}</Text>
          </Pressable>
        )}
      />
      <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
        <Pressable style={[shared.button, (creating || unpaired) && styles.disabled]} accessibilityRole="button" disabled={creating || unpaired} onPress={() => void create()}>
          <Text style={shared.buttonText}>{creating ? "Starting…" : `New chat with ${current.name}`}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { padding: 14, gap: 6, backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1 },
  bannerAction: { color: colors.ink, fontWeight: "700", textDecorationLine: "underline" },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  waiting: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1 },
  waitingRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  warn: { color: colors.warn, fontSize: 13, fontWeight: "600" },
  picker: { flexGrow: 0, borderBottomColor: colors.line, borderBottomWidth: 1 },
  pickerRow: { paddingHorizontal: 10, paddingVertical: 10, gap: 4 },
  person: { width: 78, alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12 },
  personOn: { backgroundColor: colors.surface },
  personName: { color: colors.ink, fontSize: 13, fontWeight: "600" },
  badge: { position: "absolute", right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.paper, backgroundColor: colors.live },
  badgeWaiting: { backgroundColor: colors.warn },
  about: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, gap: 1 },
  aboutName: { color: colors.ink, fontSize: 19, fontWeight: "700" },
  empty: { paddingHorizontal: 16, paddingVertical: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 15, borderBottomColor: colors.line, borderBottomWidth: 1 },
  grow: { flex: 1 },
  title: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  footer: { padding: 16, borderTopColor: colors.line, borderTopWidth: 1 },
  disabled: { opacity: 0.5 },
});
