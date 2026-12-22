// Setting up the owner's Dual from the phone: what they do, its areas, how it works, and its bots. Nothing here can
// give a bot access; that is turned on at the computer.
import { CompanionError, type CompanionClient } from "@opendual/companion-client";
import { areaChoices, areaProblem, chosenBots, nameArea, nearestChoice, planBot, planFor, setupInput, toggleArea, voiceChoices, voiceSample, type Plan } from "@opendual/conversation";
import { MAX_AREAS } from "@opendual/protocol";
import type { SetupChoices } from "@opendual/protocol/companion";
import { randomUUID } from "expo-crypto";
import { Check, Plus } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Banner, Button, ErrorState, Header, SkeletonRows } from "./components";
import { fonts, useTheme } from "./theme";

const steps = ["work", "areas", "way", "team"] as const;

/** The first bot to open once setup is done, with its first job ready to send. */
export interface SetupDone { bot?: string; draft?: string }

export function SetupScreen({ client, computer, onDone, onLater }: {
  client: CompanionClient; computer: string; onDone: (done: SetupDone) => void; onLater: () => void;
}) {
  const { tokens } = useTheme();
  const [choices, setChoices] = useState<SetupChoices>();
  const [plan, setPlan] = useState<Plan>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [own, setOwn] = useState("");
  const [adding, setAdding] = useState<string>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const step = steps[index]!;

  const load = useCallback(() => {
    setProblem("");
    void client.call({ op: "setupChoices" }).then(setChoices)
      .catch((error: unknown) => setProblem(error instanceof Error ? error.message : "Could not load the suggestions."));
  }, [client]);
  useEffect(load, [load]);

  function go(next: number) {
    setProblem("");
    setAdding(undefined);
    setIndex(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  const back = () => { if (busy) return; if (index > 0) go(index - 1); else onLater(); };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { backRef.current(); return true; });
    return () => subscription.remove();
  }, []);

  const change = (next: Partial<Plan>) => setPlan((current) => current && { ...current, ...next });
  const job = (id: string) => choices?.jobs.find((item) => item.id === id);
  const team = plan ? chosenBots(plan) : [];
  function addOwn() {
    if (!plan || !choices || !own.trim()) return;
    if (plan.areas.length < MAX_AREAS) change(nameArea(choices.professions, plan, own, randomUUID));
    setOwn("");
  }

  async function create() {
    if (!plan || busy) return;
    setBusy(true);
    setProblem("");
    try {
      // The same ids go out on every try, so one that did arrive is found again rather than repeated.
      await client.call({ op: "setUpDual", ...setupInput(plan, null) });
      onDone({ bot: team[0]?.id, draft: team[0] && job(team[0].job)?.firstTask });
    } catch (error) {
      // An earlier try, or another device, may have set the Dual up with other choices: then show what is there.
      if (error instanceof CompanionError && error.status === 409 && (await client.counterparts().catch(() => undefined))?.dual) return onDone({});
      setProblem(error instanceof CompanionError && error.outcomeUnknown ? "OpenDual did not answer in time. Try again; nothing is created twice."
        : error instanceof Error ? error.message : "Could not create your bots.");
      setBusy(false);
    }
  }

  if (!choices) {
    return (
      <View style={[styles.screen, { backgroundColor: tokens.bg }]}>
        <Header title="Set up your Dual" subtitle={computer} onBack={onLater} />
        {problem ? <ErrorState message={problem} onRetry={load} /> : <SkeletonRows count={5} />}
      </View>
    );
  }

  const title = (text: string, lead: string) => <>
    <Text accessibilityRole="header" style={[styles.title, { color: tokens.text }]}>{text}</Text>
    <Text style={[styles.lead, { color: tokens.text2 }]}>{lead}</Text>
  </>;
  const label = (text: string) => <Text style={[styles.label, { color: tokens.text }]}>{text}</Text>;
  const input = [styles.input, { borderColor: tokens.line, backgroundColor: tokens.field, color: tokens.text }];
  const wrong = plan ? areaProblem(plan.areas) : "";
  const blocked = step === "work" ? !plan?.title.trim() : step === "areas" && Boolean(wrong) && !own.trim();

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]}>
      <Header title="Set up your Dual" subtitle={`${computer} · Step ${index + 1} of ${steps.length}`} onBack={back} />
      <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {step === "work" && <>
          {title("What do you do?", "Your Dual takes on your line of work. Its bots share your standards and do one job each.")}
          <View accessibilityRole="radiogroup" style={styles.list}>
            {choices.professions.map((item) => <Choice key={item.id} role="radio" on={plan?.profession === item.id} title={item.title} body={item.description}
              onPress={() => { if (plan?.profession !== item.id) setPlan((current) => planFor(item, randomUUID, current)); }} />)}
          </View>
          {plan && <>
            {label("What you call it")}
            <TextInput accessibilityLabel="What you call it" style={input} value={plan.title} maxLength={80} placeholder="Architect, teacher, consultant…"
              placeholderTextColor={tokens.text3} onChangeText={(text) => change({ title: text })} />
          </>}
        </>}

        {step === "areas" && plan && <>
          {title("What fills your week?", "Pick the kinds of work you want help with. Each one gets its own bots, and you choose those next.")}
          <View style={styles.list}>
            {areaChoices(choices.professions, plan).map((area) => <Choice key={area.name.toLowerCase()} role="checkbox" on={Boolean(area.id)} title={area.name}
              body={area.jobs.map((id) => job(id)?.role).filter(Boolean).join(", ") || "You choose its bots next"}
              onPress={() => { if (area.id || plan.areas.length < MAX_AREAS) change(toggleArea(plan, area, randomUUID)); }} />)}
          </View>
          {plan.areas.length < MAX_AREAS ? <View style={styles.row}>
            <TextInput accessibilityLabel="Another kind of work" style={[input, styles.grow]} value={own} maxLength={80} placeholder="Something else, such as Hiring" placeholderTextColor={tokens.text3}
              onChangeText={setOwn} onSubmitEditing={addOwn} returnKeyType="done" />
            <Button label="Add" variant="secondary" disabled={!own.trim()} onPress={addOwn} />
          </View> : <Text style={[styles.small, { color: tokens.text2 }]}>That's the most areas one Dual can have. Untick one to add another.</Text>}
          {wrong && !own.trim() ? <Text accessibilityLiveRegion="polite" style={[styles.lead, { color: tokens.warn }]}>{wrong}</Text> : null}
        </>}

        {step === "way" && plan && <>
          {title("How do you like work done?", "You say it once. Every bot works this way.")}
          {voiceChoices.map(({ key, title: question, options }) => <View key={key} style={styles.list} accessibilityRole="radiogroup" accessibilityLabel={question}>
            {label(question)}
            <View style={styles.wrap}>{options.map(([value, text]) => {
              const on = nearestChoice(options, plan.voice[key]) === value;
              return <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={text}
                onPress={() => change({ voice: { ...plan.voice, [key]: value } })}
                style={[styles.chip, { borderColor: on ? tokens.accent : tokens.lineStrong, backgroundColor: on ? tokens.accentSurface : tokens.surface }]}>
                <Text style={{ color: tokens.text, fontSize: 14, fontFamily: on ? fonts.semiBold : fonts.sans }}>{text}</Text>
              </Pressable>;
            })}</View>
          </View>)}
          <View style={[styles.sample, { backgroundColor: tokens.raised }]}>
            <Text style={[styles.sampleText, { color: tokens.text }]}>{voiceSample(plan.voice)}</Text>
            <Text style={[styles.small, { color: tokens.text2 }]}>An example of how it would sound</Text>
          </View>
          {label("What good work means to you")}
          <TextInput accessibilityLabel="What good work means to you" multiline style={[input, styles.long]} value={plan.standards} maxLength={2000} onChangeText={(standards) => change({ standards })} />
          {label("What it must never do")}
          <TextInput accessibilityLabel="What it must never do" multiline style={[input, styles.long]} value={plan.never} maxLength={1000} placeholder="Never promise a delivery date for me"
            placeholderTextColor={tokens.text3} onChangeText={(never) => change({ never })} />
        </>}

        {step === "team" && plan && <>
          {title("Who should help you?", "Start with a few. You can add more at any time.")}
          {plan.areas.map((area) => {
            const mine = plan.bots.filter(({ areaId }) => areaId === area.id);
            const others = choices.jobs.filter(({ id }) => !mine.some((bot) => bot.job === id));
            return <View key={area.id} style={styles.list}>
              {label(area.name)}
              {mine.map((bot) => <Choice key={bot.id} role="checkbox" on={bot.on} title={job(bot.job)?.role ?? bot.job} body={job(bot.job)?.description ?? ""}
                onPress={() => change({ bots: plan.bots.map((item) => item.id === bot.id ? { ...item, on: !item.on } : item) })} />)}
              {adding === area.id
                ? <View style={styles.wrap}>{others.map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Add ${item.role} to ${area.name}`}
                  style={[styles.chip, { borderColor: tokens.lineStrong, backgroundColor: tokens.surface }]}
                  onPress={() => { change({ bots: [...plan.bots, planBot(randomUUID(), item.id, area.id)] }); setAdding(undefined); }}>
                  <Text style={{ color: tokens.text, fontSize: 14, fontFamily: fonts.sans }}>{item.role}</Text></Pressable>)}</View>
                : others.length > 0 && <TextButton label="Add another" onPress={() => setAdding(area.id)} />}
            </View>;
          })}
          <Text style={[styles.lead, { color: tokens.text2 }]}>They start with no access to files, apps or the web. Turn that on at your computer.</Text>
        </>}
      </ScrollView>
      {problem ? <Banner tone="error" text={problem} /> : null}
      <View style={[styles.footer, { borderTopColor: tokens.line, backgroundColor: tokens.bg }]}>
        {index === 0 && <Button label="Not now" variant="secondary" onPress={onLater} />}
        <Button style={styles.grow} disabled={blocked} loading={busy}
          label={step === "team" ? team.length ? `Create ${team.length === 1 ? "my bot" : `my ${team.length} bots`}` : "Create my Dual" : "Continue"}
          onPress={() => {
            if (step === "team") return void create();
            if (step === "areas") addOwn(); // typed, but Add was not pressed: it still counts
            go(index + 1);
          }} />
      </View>
    </View>
  );
}

function Choice({ role, on, title, body, onPress }: { role: "radio" | "checkbox"; on: boolean; title: string; body: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable accessibilityRole={role} accessibilityState={{ checked: on }} accessibilityLabel={`${title}. ${body}`} onPress={onPress}
      style={({ pressed }) => [styles.choice, { borderColor: on ? tokens.accent : tokens.line, backgroundColor: pressed ? tokens.railHover : tokens.surface }]}>
      <View style={[styles.mark, role === "radio" && { borderRadius: 11 }, { borderColor: on ? tokens.accent : tokens.lineStrong, backgroundColor: on ? tokens.accent : "transparent" }]}>
        {on && <Check size={14} color={tokens.onAccent} strokeWidth={3} />}
      </View>
      <View style={styles.grow}>
        <Text style={[styles.choiceTitle, { color: tokens.text }]}>{title}</Text>
        <Text style={[styles.small, { color: tokens.text2 }]}>{body}</Text>
      </View>
    </Pressable>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.textButton}>
      <Plus size={16} color={tokens.accentInk} /><Text style={{ color: tokens.accentInk, fontSize: 14, fontFamily: fonts.semiBold }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  body: { padding: 20, gap: 14, paddingBottom: 32 },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36 },
  lead: { fontSize: 15, fontFamily: fonts.sans, lineHeight: 22 },
  label: { fontSize: 15, fontFamily: fonts.semiBold, marginTop: 6 },
  small: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16, fontFamily: fonts.sans },
  long: { minHeight: 88, paddingVertical: 10, textAlignVertical: "top" },
  list: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  chip: { minHeight: 48, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderRadius: 10 },
  choice: { flexDirection: "row", gap: 12, padding: 14, borderWidth: 1, borderRadius: 12 },
  choiceTitle: { fontSize: 16, fontFamily: fonts.semiBold, lineHeight: 22 },
  mark: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  sample: { borderRadius: 12, padding: 14, gap: 6 },
  sampleText: { fontSize: 15, fontFamily: fonts.sans, lineHeight: 22 },
  textButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, alignSelf: "flex-start" },
  footer: { flexDirection: "row", gap: 10, padding: 16, borderTopWidth: 1 },
});
