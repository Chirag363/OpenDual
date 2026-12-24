// Which AI model answers in one chat, from the service set up on the computer.
import type { CallResult, CompanionClient } from "@opendual/companion-client";
import { Check, ChevronDown } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BottomSheet } from "./components";
import { errorText } from "./remote";
import { fonts, useTheme } from "./theme";

const label = (id: string) => id === "default" ? "Automatic" : id;

export function ChatModel({ client, conversationId, name }: {
  client: CompanionClient; conversationId: string;
  /** The bot in this chat. */
  name: string;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<CallResult<"chatModel">>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function load() {
    setOpen(true);
    setQuery("");
    setProblem("");
    setValue(undefined);
    try {
      setValue(await client.call({ op: "chatModel", conversationId }));
    } catch (error) {
      setProblem(errorText(error, "Could not load the models.", true));
    }
  }
  async function choose(modelId: string | null) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      await client.call({ op: "setChatModel", conversationId, modelId });
      setOpen(false);
    } catch (error) {
      setProblem(errorText(error, "Could not change the model."));
    } finally {
      setBusy(false);
    }
  }

  const own = value?.own ?? null;
  // The one in use stays in the list even when the service no longer names it.
  const known = value?.models ?? [];
  const models = own && !known.some(({ id }) => id === own) ? [{ id: own, name: undefined }, ...known] : known;
  const found = models.filter((item) => `${item.name ?? ""} ${item.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const row = (id: string | null, title: string, detail?: string) => (
    <Pressable key={id ?? "usual"} accessibilityRole="radio" accessibilityState={{ checked: id === own, disabled: busy }} accessibilityLabel={detail ? `${title}. ${detail}` : title}
      disabled={busy} onPress={() => void choose(id)} style={[styles.row, { borderBottomColor: tokens.line }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: tokens.text, fontSize: 16, fontFamily: fonts.medium }}>{title}</Text>
        {detail ? <Text style={[styles.small, { color: tokens.text2 }]}>{detail}</Text> : null}
      </View>
      {id === own && <Check size={18} color={tokens.accentInk} />}
    </Pressable>
  );
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Choose the AI model for this chat" onPress={() => void load()} style={styles.button}>
      <Text style={[styles.small, { color: tokens.text2 }]}>Model</Text><ChevronDown size={14} color={tokens.text2} />
    </Pressable>
    <BottomSheet visible={open} title="AI model for this chat" onClose={() => setOpen(false)}>
      {problem ? <Text accessibilityLiveRegion="polite" style={[styles.small, { color: tokens.warn }]}>{problem}</Text> : null}
      {!value && !problem && <ActivityIndicator color={tokens.text2} style={{ minHeight: 48 }} />}
      {value && <>
        {models.length > 8 && <TextInput accessibilityLabel="Search models" value={query} onChangeText={setQuery} placeholder="Search models" placeholderTextColor={tokens.text3} autoCapitalize="none" autoCorrect={false}
          style={[styles.search, { borderColor: tokens.line, backgroundColor: tokens.field, color: tokens.text }]} />}
        <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup">
          {!query.trim() && row(null, `${name}’s usual model`, label(value.usual))}
          {found.map((item) => row(item.id, item.name ?? label(item.id), item.name && item.name !== item.id ? item.id : undefined))}
          {query.trim() && !found.length ? <Text style={[styles.small, { color: tokens.text2 }]}>No models match your search.</Text> : null}
        </ScrollView>
        <Text style={[styles.small, { color: tokens.text2 }]}>It applies from your next message.</Text>
      </>}
    </BottomSheet>
  </>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 2, paddingLeft: 12 },
  small: { fontSize: 13, lineHeight: 19, fontFamily: fonts.sans },
  search: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16, fontFamily: fonts.sans },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
