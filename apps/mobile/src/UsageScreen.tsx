// What is left of every AI service set up on the computer: plan limits, credits, and the tokens OpenDual used.
import type { CompanionClient } from "@opendual/companion-client";
import { limitName, resetText, tokensText } from "@opendual/conversation";
import { useCallback } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Banner, Card, ErrorState, Header, SkeletonRows, useBack } from "./components";
import { useRemote } from "./remote";
import { fonts, useTheme } from "./theme";

export function UsageScreen({ client, onBack }: { client: CompanionClient; onBack: () => void }) {
  const { tokens } = useTheme();
  useBack(onBack);
  const { value, problem, refreshing, load } = useRemote(useCallback(() => client.call({ op: "usage" }), [client]), "Could not load usage.");
  const small = { color: tokens.text2, fontSize: 13, lineHeight: 19, fontFamily: fonts.sans };
  const line = { flexDirection: "row", justifyContent: "space-between", gap: 12 } as const;
  const words = { color: tokens.text, fontSize: 15, fontFamily: fonts.medium };
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title="Usage" onBack={onBack} />
      {value && problem ? <Banner tone="error" text={problem} /> : null}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}>
        {!value && (problem ? <ErrorState message={problem} onRetry={() => void load()} /> : <SkeletonRows count={3} />)}
        {value?.map((usage) => (
          <Card key={usage.id} style={{ padding: 16, gap: 12 }}>
            <Text accessibilityRole="header" style={{ color: tokens.text, fontSize: 16, fontFamily: fonts.semiBold }}>{usage.name}</Text>
            {usage.limits.map((limit, index) => {
              const name = limitName(limit.minutes);
              const used = `${Math.round(limit.usedPercent)}% used`;
              const color = limit.usedPercent >= 80 ? tokens.warn : tokens.accent;
              return (
                <View key={index} accessible accessibilityLabel={`${name}, ${used}. ${resetText(limit.resetsAt, Date.now())}`} style={{ gap: 6 }}>
                  <View style={line}><Text style={words}>{name}</Text><Text style={small}>{used}</Text></View>
                  <View style={{ height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: tokens.raised }}>
                    <View style={{ height: 8, borderRadius: 4, width: `${limit.usedPercent}%`, backgroundColor: color }} />
                  </View>
                  {limit.resetsAt !== null && <Text style={small}>{resetText(limit.resetsAt, Date.now())}</Text>}
                </View>
              );
            })}
            {usage.amounts.map(({ label, value: amount }) => <View key={label} style={line}><Text style={words}>{label}</Text><Text style={words}>{amount}</Text></View>)}
            {usage.note ? <Text style={small}>{usage.note}</Text> : null}
            <Text style={small}>OpenDual: {tokensText(usage.tokens)}</Text>
          </Card>
        ))}
        {value?.some(({ limits }) => limits.length) ? <Text style={small}>A plan’s limits count everything you use it for, not only OpenDual.</Text> : null}
      </ScrollView>
    </View>
  );
}
