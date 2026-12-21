import { avatarOf, colorOf } from "@opendual/conversation";
import type { PhoneCounterpart } from "@opendual/protocol/companion";
import { Image, View, type ViewStyle } from "react-native";
import { AvatarArt, avatarPalette, avatarPresetShape, type AvatarShape } from "./avatar-art";
import { useTheme } from "./theme";

function shapeRadius(shape: AvatarShape, size: number): ViewStyle {
  switch (shape) {
    case "squircle": return { borderRadius: Math.round(size * 0.28) };
    case "arch": return {
      borderTopLeftRadius: Math.round(size * 0.48),
      borderTopRightRadius: Math.round(size * 0.48),
      borderBottomLeftRadius: Math.round(size * 0.2),
      borderBottomRightRadius: Math.round(size * 0.2),
    };
    case "pebble": return {
      borderTopLeftRadius: Math.round(size * 0.56),
      borderTopRightRadius: Math.round(size * 0.42),
      borderBottomRightRadius: Math.round(size * 0.48),
      borderBottomLeftRadius: Math.round(size * 0.52),
    };
    case "diamond": return {
      borderTopLeftRadius: Math.round(size * 0.14),
      borderTopRightRadius: Math.round(size * 0.42),
      borderBottomRightRadius: Math.round(size * 0.14),
      borderBottomLeftRadius: Math.round(size * 0.42),
    };
    default: return { borderRadius: size / 2 };
  }
}

/** A counterpart's face: the desktop's illustrated preset or uploaded image, shaped and coloured to match. */
export function Avatar({ profile, size, state = "idle" }: {
  profile: PhoneCounterpart;
  size: number;
  state?: "idle" | "working" | "waiting";
}) {
  const { tokens } = useTheme();
  const current = avatarOf(profile);
  const color = colorOf(profile);
  const palette = avatarPalette(color);
  const shape: AvatarShape = current.kind === "preset" ? avatarPresetShape(current.id) : "circle";
  const ringColor = state === "waiting" ? tokens.warn : state === "working" ? tokens.live : "rgba(30, 30, 26, 0.14)";
  const ringWidth = state === "idle" ? 1 : 2;
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width: size,
          height: size,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.bg,
          borderColor: ringColor,
          borderWidth: ringWidth,
        },
        shapeRadius(shape, size),
      ]}
    >
      {current.kind === "upload" ? (
        <Image source={{ uri: current.data }} style={{ width: size, height: size }} resizeMode="cover" />
      ) : (
        <AvatarArt preset={current.id} color={color} size={size} />
      )}
    </View>
  );
}
