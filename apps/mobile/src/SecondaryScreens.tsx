import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Badge, Banner, BottomSheet, Button, Card, EmptyState, Header, ListRow, SegmentedControl } from "./components";
import { ComputerList } from "./ComputerList";
import type { Computers } from "./computers";
import { profileOf, type ConversationsData, type OpenChat } from "./ConversationsScreen";
import { fonts, useTheme, type ThemePreference } from "./theme";
import appConfig from "../app.json";

export function InboxScreen({ data, onOpen, onUnpair }: {
  data: ConversationsData; onOpen: (chat: OpenChat) => void; onUnpair: () => Promise<void>;
}) {
  const { tokens } = useTheme();
  const { people, waiting, loading, problem, offline, load } = data;
  const unpaired = problem?.unpaired ?? false;
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Inbox" />
      {(problem || offline !== "") && (
        <Banner tone="warn" text={problem?.text ?? `Couldn’t refresh. ${offline}`}
          actionLabel={unpaired ? "Pair again" : "Retry"} onAction={unpaired ? () => void onUnpair() : () => void load()} />
      )}
      {loading && !waiting.length && !people.activity.length ? (
        <EmptyState title="Checking for anything waiting" body="Approvals that need you will appear here." />
      ) : waiting.length ? (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
          {waiting.map((item) => {
            const counterpart = profileOf(people, item.counterpartId);
            if (!counterpart) return null;
            return (
              <Card key={item.conversationId}>
                <ListRow title={counterpart.name} subtitle={item.title}
                  right={<Badge label="Needs approval" tone="warn" />}
                  accessibilityLabel={`${counterpart.name}, ${item.title}. Needs your approval.`}
                  onPress={() => onOpen({ conversation: { id: item.conversationId, title: item.title }, counterpart })} />
              </Card>
            );
          })}
          <Text style={{ color: tokens.text3, fontSize: 13, fontFamily: fonts.sans }}>Open an item to approve or decline it in the chat.</Text>
        </ScrollView>
      ) : (
        <EmptyState title="Nothing waiting for you"
          body="When a Dual needs your approval, it will show up here. Open Chats to continue a conversation." />
      )}
    </View>
  );
}

export function RoutinesScreen() {
  const { tokens } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Routines" />
      <ScrollView contentContainerStyle={{ paddingTop: 12 }}>
        <EmptyState title="Routines aren’t available on the phone yet"
          body="Automations are set up and run from your computer or server. This list cannot load on the phone until a later step; nothing is missing from your computer." />
      </ScrollView>
    </View>
  );
}

export function SettingsScreen({ deviceName, computer, computers, onShow, onAdd, onUnpair }: {
  deviceName: string; computer: string; computers: Computers; onShow: (id: string) => void; onAdd: () => void; onUnpair: () => Promise<void>;
}) {
  const { tokens, preference, setPreference } = useTheme();
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Settings" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View style={{ gap: 8 }}>
          <Text style={{ color: tokens.text, fontSize: 15, fontFamily: fonts.semiBold }}>Computers and servers</Text>
          <ComputerList computers={computers} onShow={onShow} onAdd={onAdd} />
        </View>
        <View style={{ gap: 8 }}>
          <Text style={{ color: tokens.text, fontSize: 15, fontFamily: fonts.semiBold }}>Appearance</Text>
          <SegmentedControl<ThemePreference> accessibilityLabel="Appearance"
            options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            value={preference} onChange={setPreference} />
          <Text style={{ color: tokens.text2, fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 }}>
            System follows your phone’s light or dark setting.
          </Text>
        </View>
        <Card>
          <ListRow title="This phone" subtitle={deviceName} />
          <ListRow title="Version" subtitle={appConfig.expo.version} />
        </Card>
        <Button label={`Unpair from ${computer}`} variant="destructive" onPress={() => setConfirming(true)} />
        <Text style={{ color: tokens.text3, fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 }}>
          Unpairing removes {computer} from this phone. You’ll need a new pairing code to connect to it again. Your other computers stay paired.
        </Text>
      </ScrollView>
      <BottomSheet visible={confirming} title={`Unpair from ${computer}?`} onClose={() => setConfirming(false)}>
        <Text style={{ color: tokens.text2, fontSize: 14, fontFamily: fonts.sans, lineHeight: 20, textAlign: "center" }}>
          “{deviceName}” will need a new pairing code to connect to {computer} again.
        </Text>
        <Button label="Unpair" variant="destructive" onPress={() => { setConfirming(false); void onUnpair(); }} />
        <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
      </BottomSheet>
    </View>
  );
}
