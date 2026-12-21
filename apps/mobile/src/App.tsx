import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_500Medium } from "@expo-google-fonts/dm-sans/500Medium";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import { InstrumentSerif_400Regular } from "@expo-google-fonts/instrument-serif/400Regular";
import type { CompanionClient } from "@opendual/companion-client";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { CalendarClock, Inbox, MessagesSquare, Settings as SettingsIcon } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatScreen } from "./ChatScreen";
import { Banner, SkeletonRows } from "./components";
import { ConversationsScreen, useConversationsData, type OpenChat } from "./ConversationsScreen";
import { fonts, ThemeProvider, useTheme } from "./theme";
import { PairScreen } from "./PairScreen";
import { clearSession, clientFor, loadSession, saveSession, type Session } from "./session";
import { InboxScreen, RoutinesScreen, SettingsScreen } from "./SecondaryScreens";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

type Tab = "chats" | "inbox" | "routines" | "settings";

const tabs: { id: Tab; label: string; Icon: typeof MessagesSquare }[] = [
  { id: "chats", label: "Chats", Icon: MessagesSquare },
  { id: "inbox", label: "Inbox", Icon: Inbox },
  { id: "routines", label: "Routines", Icon: CalendarClock },
  { id: "settings", label: "Settings", Icon: SettingsIcon },
];

function TabBar({ tab, setTab, pending }: { tab: Tab; setTab: (tab: Tab) => void; pending: number }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: "row", backgroundColor: tokens.bgRail, borderTopColor: tokens.line, borderTopWidth: 1, paddingBottom: insets.bottom }}>
      {tabs.map(({ id, label, Icon }) => {
        const selected = tab === id;
        const showBadge = id === "inbox" && pending > 0;
        return (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected }}
            accessibilityLabel={showBadge ? `${label}, ${pending} waiting` : label}
            onPress={() => setTab(id)} style={{ flex: 1, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 2 }}>
            <View>
              <Icon size={22} color={selected ? tokens.accentInk : tokens.text3} />
              {showBadge && (
                <View style={{ position: "absolute", top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: tokens.warn, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
                  <Text style={{ color: tokens.onAccent, fontSize: 11, fontFamily: fonts.bold }}>{pending > 99 ? "99+" : pending}</Text>
                </View>
              )}
            </View>
            <Text style={{ color: selected ? tokens.accentInk : tokens.text3, fontSize: 12, fontFamily: selected ? fonts.semiBold : fonts.sans }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function PairedApp({ client, session, onUnpair }: { client: CompanionClient; session: Session; onUnpair: () => Promise<void> }) {
  const { tokens } = useTheme();
  const [tab, setTab] = useState<Tab>("chats");
  const [chat, setChat] = useState<OpenChat | null>(null);
  const data = useConversationsData(client);

  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (chat) return false; // ChatScreen handles it: sheet first, then back to chats.
      if (tab !== "chats") { setTab("chats"); return true; }
      return false;
    });
    return () => back.remove();
  }, [chat, tab]);

  function openChat(next: OpenChat) {
    setChat(next);
    setTab("chats");
  }

  if (chat) {
    return (
      <View style={{ flex: 1, backgroundColor: tokens.bg }}>
        <ChatScreen client={client} conversation={chat.conversation} counterpart={chat.counterpart}
          onBack={() => { setChat(null); setTab("chats"); }} onUnpaired={onUnpair} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={{ flex: 1, backgroundColor: tokens.bg }}>
        {tab === "chats" && <ConversationsScreen client={client} data={data} onOpen={openChat} onUnpair={onUnpair} />}
        {tab === "inbox" && <InboxScreen data={data} onOpen={openChat} onUnpair={onUnpair} />}
        {tab === "routines" && <RoutinesScreen />}
        {tab === "settings" && <SettingsScreen deviceName={session.name} onUnpair={onUnpair} />}
      </View>
      <TabBar tab={tab} setTab={setTab} pending={data.waiting.length} />
    </View>
  );
}

function Shell({ fontsReady }: { fontsReady: boolean }) {
  const { tokens, scheme } = useTheme();
  // undefined while the saved pairing loads; null when this phone is not paired.
  const [session, setSession] = useState<Session | null>();
  const [loadFailed, setLoadFailed] = useState(false);
  const client = useMemo(() => (session ? clientFor(session.pairing) : null), [session]);

  useEffect(() => {
    void loadSession().then((loaded) => setSession(loaded)).catch(() => { setSession(null); setLoadFailed(true); });
  }, []);

  async function unpair() {
    await clearSession();
    setSession(null);
  }

  let screen;
  if (session === undefined) {
    screen = (
      <View style={{ flex: 1, backgroundColor: tokens.bg }}>
        <View style={{ paddingTop: 20 }}>
          <SkeletonRows count={6} />
        </View>
      </View>
    );
  } else if (!session || !client) {
    screen = (
      <View style={{ flex: 1 }}>
        {loadFailed ? <Banner tone="warn" text="Your pairing could not be read, so pair this phone again." /> : null}
        <PairScreen onPaired={async (paired) => {
          await saveSession(paired);
          setSession(paired);
        }} />
      </View>
    );
  } else {
    screen = <PairedApp client={client} session={session} onUnpair={unpair} />;
  }

  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg }} edges={["top", "left", "right"]}>
        {fontsReady ? screen : <View style={{ flex: 1, backgroundColor: tokens.bg }} />}
      </SafeAreaView>
    </>
  );
}

export function App() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.sans]: DMSans_400Regular,
    [fonts.medium]: DMSans_500Medium,
    [fonts.semiBold]: DMSans_600SemiBold,
    [fonts.bold]: DMSans_700Bold,
    [fonts.display]: InstrumentSerif_400Regular,
  });
  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (fontsReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [fontsReady]);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Shell fontsReady={fontsReady} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
