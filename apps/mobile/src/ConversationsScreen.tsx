import type { CompanionClient } from "@opendual/companion-client";
import { CompanionError } from "@opendual/companion-client";
import { mergeConversations, statusOf } from "@opendual/conversation";
import { DEFAULT_COUNTERPART_ID, type Conversation } from "@opendual/protocol";
import type { CompanionCounterparts, PhoneCounterpart } from "@opendual/protocol/companion";
import { Search } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "./Avatar";
import { Banner, Button, EmptyState, ErrorState, Header, SkeletonRows } from "./components";
import { fonts, useTheme } from "./theme";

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

export function profileOf(people: CompanionCounterparts, id: string): PhoneCounterpart | undefined {
  return people.counterparts.find((item) => item.id === id);
}

export interface ConversationsData {
  people: CompanionCounterparts;
  who: string;
  setWho: (id: string) => void;
  items: Conversation[];
  loading: boolean;
  problem: { text: string; unpaired: boolean } | undefined;
  offline: string;
  waiting: CompanionCounterparts["activity"];
  workingIds: Set<string>;
  load: () => Promise<void>;
}

/** Counterparts, their activity and the selected Dual's chats. Kept by the app so Chats and Inbox share one fetch. */
export function useConversationsData(client: CompanionClient): ConversationsData {
  const [people, setPeople] = useState(solo);
  const [who, setWho] = useState<string>(DEFAULT_COUNTERPART_ID);
  const [chats, setChats] = useState<{ who: string; items: Conversation[] }>();
  const [loading, setLoading] = useState(true);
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
  }, [client, who, fail]);
  useEffect(() => { void load(); }, [load]);

  // What needs the owner can come up while the app is open. One request at a time, and only while the app is in front.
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
  }, [client, load, fail, unpaired]);

  return {
    people, who, setWho,
    items: chats?.who === who ? chats.items : [],
    loading, problem, offline,
    waiting: people.activity.filter((item) => item.state === "waiting"),
    workingIds: new Set(people.activity.filter((item) => item.state === "working").map((item) => item.conversationId)),
    load,
  };
}

type Row =
  | { kind: "header"; id: string; label: string }
  | { kind: "chat"; id: string; item: Conversation };

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function groupLabel(at: number): string {
  const day = new Date(at);
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (start === todayStart) return "Today";
  if (start === todayStart - 86_400_000) return "Yesterday";
  return dayFormat.format(at);
}

export function ConversationsScreen({ client, data, onOpen, onUnpair }: {
  client: CompanionClient;
  data: ConversationsData;
  onOpen: (chat: OpenChat) => void;
  onUnpair: () => Promise<void>;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [creating, setCreating] = useState(false);
  const [createProblem, setCreateProblem] = useState("");
  const [query, setQuery] = useState("");
  const { people, who, setWho, items, loading, problem, offline, workingIds, load } = data;
  const unpaired = problem?.unpaired ?? false;

  const current = profileOf(people, who) ?? people.counterparts[0] ?? solo.counterparts[0]!;
  const status = statusOf(current.id, people.activity);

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
      setCreateProblem(error instanceof Error ? error.message : "Could not start a chat.");
      setCreating(false);
    }
  }

  const filtered = query.trim()
    ? items.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
    : items;
  const rows: Row[] = [];
  let lastGroup = "";
  for (const item of filtered) {
    const label = groupLabel(item.createdAt);
    if (label !== lastGroup) { rows.push({ kind: "header", id: `h-${label}`, label }); lastGroup = label; }
    rows.push({ kind: "chat", id: item.id, item });
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="OpenDual" />
      {problem || offline !== "" ? (
        <Banner tone="warn" text={problem?.text ?? `Couldn’t refresh. ${offline}`}
          actionLabel={unpaired ? "Pair again" : undefined} onAction={unpaired ? () => void onUnpair() : undefined} />
      ) : null}
      {createProblem ? <Banner tone="error" text={createProblem} actionLabel="Retry" onAction={() => { setCreateProblem(""); void create(); }} /> : null}
      {people.counterparts.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup"
          style={{ flexGrow: 0, flexShrink: 0, minHeight: 108, borderBottomColor: tokens.line, borderBottomWidth: 1 }}
          contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 12, gap: 4 }}>
          {people.counterparts.map((item) => {
            const { text, tone } = statusOf(item.id, people.activity);
            return (
              <Pressable key={item.id} onPress={() => setWho(item.id)} accessibilityRole="radio" accessibilityState={{ checked: item.id === current.id }}
                accessibilityLabel={`${item.name}, ${item.role}. ${text}`}
                style={{ width: 78, minHeight: 48, alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12, backgroundColor: item.id === current.id ? tokens.surface : "transparent" }}>
                <View>
                  <Avatar profile={item} size={44} />
                  {tone !== "idle" && <View style={{ position: "absolute", right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: tokens.bg, backgroundColor: tone === "waiting" ? tokens.warn : tokens.live }} />}
                </View>
                <Text style={{ color: tokens.text, fontSize: 13, fontFamily: fonts.semiBold }} numberOfLines={1}>{item.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, gap: 1 }}>
        <Text style={{ color: tokens.text, fontSize: 19, fontFamily: fonts.bold }} numberOfLines={1}>{current.name}</Text>
        <Text style={{ color: status.tone === "waiting" ? tokens.warn : tokens.text2, fontSize: 13, fontFamily: fonts.sans }} numberOfLines={1}>{current.role} · {status.text}</Text>
      </View>
      <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: tokens.line, borderRadius: 10, backgroundColor: tokens.field, paddingHorizontal: 12, minHeight: 48 }}>
          <Search size={18} color={tokens.text3} />
          <TextInput accessibilityLabel="Search chats" placeholder="Search chats" placeholderTextColor={tokens.text3}
            value={query} onChangeText={setQuery} style={{ flex: 1, fontSize: 16, fontFamily: fonts.sans, color: tokens.text }} />
        </View>
      </View>
      {loading && !items.length ? <SkeletonRows count={5} /> : problem && !items.length ? (
        <ErrorState message={problem.text} onRetry={() => void load()} />
      ) : (
        <FlatList<Row>
          data={rows}
          keyExtractor={(row) => row.id}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={tokens.accentInk} />}
          ListEmptyComponent={query.trim()
            ? <EmptyState title="No matches" body={`No chats with ${current.name} match “${query.trim()}”.`} actionLabel="Clear search" onAction={() => setQuery("")} />
            : <EmptyState title={`No chats with ${current.name} yet`} body="Tap New chat below to start one, or create a chat on your computer and it will appear here." />}
          renderItem={({ item: row }) => row.kind === "header" ? (
            <Text style={{ color: tokens.text3, fontSize: 13, fontFamily: fonts.semiBold, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 }}>{row.label}</Text>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={`${row.item.title}${workingIds.has(row.item.id) ? ". Working" : ""}`}
              onPress={() => onOpen({ conversation: row.item, counterpart: current })}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 52, paddingVertical: 9, borderBottomColor: tokens.line, borderBottomWidth: 1 }, pressed && { backgroundColor: tokens.railHover }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontSize: 16, fontFamily: fonts.semiBold }} numberOfLines={1}>{row.item.title}</Text>
                {workingIds.has(row.item.id) ? <Text style={{ color: tokens.accentInk, fontSize: 13, fontFamily: fonts.sans }}>Working…</Text> : null}
              </View>
              <Text style={{ color: tokens.text2, fontSize: 13, fontFamily: fonts.sans }}>{timeFormat.format(row.item.createdAt)}</Text>
            </Pressable>
          )}
        />
      )}
      <View style={{ padding: 16, paddingBottom: 16 + insets.bottom, borderTopColor: tokens.line, borderTopWidth: 1, backgroundColor: tokens.bg }}>
        <Button label={creating ? "Starting…" : `New chat with ${current.name}`} disabled={creating || unpaired} loading={creating} onPress={() => void create()} />
      </View>
    </View>
  );
}
