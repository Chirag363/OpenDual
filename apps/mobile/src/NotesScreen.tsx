// The owner's notes that every bot reads.
import type { CompanionClient } from "@opendual/companion-client";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Banner, Button, ErrorState, Field, Header, SkeletonRows, useLeave } from "./components";
import { useRemote } from "./remote";
import { fonts, useTheme } from "./theme";

export function NotesScreen({ client, computer, onBack }: { client: CompanionClient; computer: string; onBack: () => void }) {
  const { tokens } = useTheme();
  const read = useCallback(() => client.call({ op: "ownerNotes" }), [client]);
  const { value, problem, busy, load, act } = useRemote(read, "Could not load your notes.");
  /** What is being written. Undefined until something is, so notes changed elsewhere still show. */
  const [typed, setTyped] = useState<string>();
  const text = typed ?? value?.text ?? "";
  const changed = typed !== undefined && typed !== value?.text;
  const { back, sheet } = useLeave(changed, onBack);
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Notes for every bot" subtitle={computer} onBack={back} />
      {problem && value ? <Banner tone="error" text={problem} /> : null}
      {!value ? problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={3} /> : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 21, fontFamily: fonts.sans }}>
            How you like to work, people they should know, and rules to follow. Every bot reads this, so keep private details out.
          </Text>
          {!value.shared && value.text.trim() ? <Text style={{ color: tokens.warn, fontSize: 14, lineHeight: 21, fontFamily: fonts.sans }}>
            Right now only your Dual reads these notes. Saving changes here shares them with every bot.
          </Text> : null}
          <Field label="Your notes" multiline value={text} maxLength={32 * 1024} onChangeText={setTyped} style={{ minHeight: 220 }}
            placeholder={"I prefer short updates in the morning.\nNever email a customer without asking me first."} />
          <Button label="Save notes" loading={busy} disabled={!changed} onPress={() => {
            void act(() => client.call({ op: "saveOwnerNotes", text }), "Could not save your notes.").then((done) => { if (done) onBack(); });
          }} />
        </ScrollView>
      )}
      {sheet}
    </View>
  );
}
