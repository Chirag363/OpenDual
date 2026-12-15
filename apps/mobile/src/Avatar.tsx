import { colorOf } from "@opendual/conversation";
import type { PhoneCounterpart } from "@opendual/protocol/companion";
import { Text, View } from "react-native";
import { colors } from "./theme";

/** A counterpart's initial on its colour, as on the desktop. Its name is always next to it, so screen readers skip it. */
export function Avatar({ profile, size }: { profile: PhoneCounterpart; size: number }) {
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: colorOf(profile) }}>
      <Text allowFontScaling={false} style={{ color: colors.greenInk, fontSize: Math.round(size * 0.42), fontWeight: "700" }}>{profile.name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}
