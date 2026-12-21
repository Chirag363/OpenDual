import { ArrowLeft, ChevronDown } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  ActivityIndicator, Modal, Pressable, StyleSheet, Switch, Text, View,
  type StyleProp, type ViewStyle,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, useTheme } from "./theme";

/** The OpenDual mark: the desktop brand paths verbatim, coloured from the theme. */
export function OpenDualMark({ size = 22 }: { size?: number }) {
  const { tokens } = useTheme();
  const height = size * (803 / 884);
  return (
    <Svg width={size} height={height} viewBox="178 235 884 803" accessibilityElementsHidden>
      <Path fill={tokens.text} d="M420 235L745 235C792 235 831 275 831 325C831 340 824 364 815 378L643 628L685 628L665 656L495 656L673 371L452 371C385 371 330 429 330 500L330 603C330 660 374 706 428 706L594 706L479 867L425 867C289 867 178 754 178 615L178 500C178 354 286 235 420 235Z" />
      <Path fill={tokens.accent} d="M807 440L845 440C965 440 1062 545 1062 675L1062 800C1062 931 957 1038 828 1038L518 1038C481 1038 451 1008 451 970C451 953 464 927 480 911L685 628L785 628L613 895L815 895C869 895 912 850 912 795L912 687C912 637 874 597 828 597L698 597Z" />
    </Svg>
  );
}

export function Header({ title, onBack, actions, subtitle, onSubtitle }: {
  title: string; onBack?: () => void; actions?: ReactNode; subtitle?: string; onSubtitle?: { label: string; press: () => void };
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.header, { backgroundColor: tokens.bgRail, borderBottomColor: tokens.line }]}>
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.iconButton}>
          <ArrowLeft size={22} color={tokens.text} />
        </Pressable>
      ) : (
        <View style={styles.headerMark}><OpenDualMark size={26} /></View>
      )}
      <Pressable style={styles.headerCenter} disabled={!onSubtitle} onPress={onSubtitle?.press}
        accessibilityRole={onSubtitle ? "button" : undefined} accessibilityLabel={onSubtitle?.label}>
        <Text style={[styles.headerTitle, { color: tokens.text }]} numberOfLines={1}>{title}</Text>
        {subtitle ? (
          <View style={styles.headerSubtitleRow}>
            <Text style={[styles.headerSubtitle, { color: tokens.text2 }]} numberOfLines={1}>{subtitle}</Text>
            {onSubtitle ? <ChevronDown size={14} color={tokens.text2} /> : null}
          </View>
        ) : null}
      </Pressable>
      {actions ? <View style={styles.headerActions}>{actions}</View> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { tokens } = useTheme();
  return <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }, style]}>{children}</View>;
}

export function Badge({ label, tone = "accent" }: { label: string; tone?: "accent" | "warn" | "muted" }) {
  const { tokens } = useTheme();
  const backgroundColor = tone === "warn" ? tokens.warn : tone === "muted" ? tokens.raised : tokens.accent;
  const color = tone === "muted" ? tokens.text : tokens.onAccent;
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export function ListRow({ title, subtitle, right, onPress, accessibilityLabel }: {
  title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; accessibilityLabel?: string;
}) {
  const { tokens } = useTheme();
  const content = (
    <>
      <View style={styles.grow}>
        <Text style={[styles.rowTitle, { color: tokens.text }]} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={[styles.rowSubtitle, { color: tokens.text2 }]} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right}
    </>
  );
  if (!onPress) return <View style={[styles.listRow, { borderBottomColor: tokens.line }]}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} onPress={onPress}
      style={({ pressed }) => [styles.listRow, { borderBottomColor: tokens.line }, pressed && { backgroundColor: tokens.railHover }]}>
      {content}
    </Pressable>
  );
}

type ButtonVariant = "primary" | "secondary" | "destructive";

export function Button({ label, onPress, variant = "primary", disabled, loading, style }: {
  label: string; onPress: () => void; variant?: ButtonVariant; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const isDisabled = disabled || loading;
  const backgroundColor = variant === "primary" ? tokens.primary : variant === "destructive" ? tokens.warn : "transparent";
  const color = variant === "primary" ? tokens.onPrimary : variant === "destructive" ? tokens.onAccent : tokens.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled} onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor, borderColor: variant === "secondary" ? tokens.lineStrong : backgroundColor, opacity: isDisabled ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={color} size="small" /> : <Text style={[styles.buttonText, { color }]}>{label}</Text>}
    </Pressable>
  );
}

export function SwitchRow({ label, subtitle, value, onValueChange, disabled }: {
  label: string; subtitle?: string; value: boolean; onValueChange: (value: boolean) => void; disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.listRow, { borderBottomColor: tokens.line, minHeight: 56 }]}>
      <View style={styles.grow}>
        <Text style={[styles.rowTitle, { color: tokens.text }]}>{label}</Text>
        {subtitle ? <Text style={[styles.rowSubtitle, { color: tokens.text2 }]}>{subtitle}</Text> : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} disabled={disabled}
        trackColor={{ false: tokens.lineStrong, true: tokens.accent }} thumbColor={tokens.onAccent} />
    </View>
  );
}

export function SegmentedControl<T extends string>({ options, value, onChange, accessibilityLabel }: {
  options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void; accessibilityLabel: string;
}) {
  const { tokens } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={[styles.segmented, { backgroundColor: tokens.raised }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={option.label}
            onPress={() => onChange(option.value)} style={[styles.segment, selected && { backgroundColor: tokens.surface }]}>
            <Text style={[styles.segmentText, { color: selected ? tokens.text : tokens.text2, fontFamily: selected ? fonts.semiBold : fonts.sans }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function BottomSheet({ visible, title, children, onClose }: {
  visible: boolean; title: string; children: ReactNode; onClose: () => void;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[styles.scrim, { backgroundColor: tokens.scrim }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: tokens.surface, paddingBottom: 16 + insets.bottom }]}>
        <View style={[styles.sheetHandle, { backgroundColor: tokens.lineStrong }]} />
        <Text style={[styles.sheetTitle, { color: tokens.text }]}>{title}</Text>
        {children}
      </View>
    </Modal>
  );
}

export function Banner({ tone = "info", text, actionLabel, onAction }: {
  tone?: "error" | "warn" | "info"; text: string; actionLabel?: string; onAction?: () => void;
}) {
  const { tokens } = useTheme();
  const backgroundColor = tone === "info" ? tokens.bgRail : tokens.warnSurface;
  const borderColor = tone === "info" ? tokens.line : tokens.warnLine;
  const color = tone === "info" ? tokens.text2 : tokens.warn;
  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor, borderBottomColor: borderColor }]}>
      <Text style={[styles.bannerText, { color }]}>{text}</Text>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} style={styles.bannerAction}>
          <Text style={[styles.bannerActionText, { color: tokens.accentInk }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function SkeletonRows({ count = 5 }: { count?: number }) {
  const { tokens } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[styles.skeletonRow, { borderBottomColor: tokens.line }]}>
          <View style={[styles.skeletonCircle, { backgroundColor: tokens.raised }]} />
          <View style={styles.grow}>
            <View style={[styles.skeletonBar, { backgroundColor: tokens.raised, width: "70%" }]} />
            <View style={[styles.skeletonBar, { backgroundColor: tokens.raised, width: "45%" }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ title, body, actionLabel, onAction }: {
  title: string; body: string; actionLabel?: string; onAction?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={styles.stateBox}>
      <Text style={[styles.stateTitle, { color: tokens.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: tokens.text2 }]}>{body}</Text>
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} style={styles.stateAction} /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { tokens } = useTheme();
  return (
    <View style={styles.stateBox}>
      <Text style={[styles.stateTitle, { color: tokens.text }]}>Couldn’t load this</Text>
      <Text style={[styles.stateBody, { color: tokens.warn }]}>{message}</Text>
      <Button label="Retry" onPress={onRetry} style={styles.stateAction} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 8, minHeight: 56,
    borderBottomWidth: 1, gap: 4,
  },
  headerMark: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  headerActions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, minWidth: 48, minHeight: 48 },
  headerCenter: { flex: 1, minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
  headerSubtitleRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  headerTitle: { fontSize: 17, fontFamily: fonts.semiBold },
  headerSubtitle: { fontSize: 12, fontFamily: fonts.sans, flexShrink: 1 },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, minHeight: 20, alignItems: "center", justifyContent: "center" },
  badgeText: { fontSize: 12, fontFamily: fonts.bold },
  listRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 8, minHeight: 56, borderBottomWidth: 1 },
  grow: { flex: 1 },
  rowTitle: { fontSize: 16, fontFamily: fonts.semiBold, lineHeight: 22 },
  rowSubtitle: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  button: { minHeight: 48, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  buttonText: { fontSize: 15, fontFamily: fonts.semiBold },
  segmented: { flexDirection: "row", borderRadius: 10, padding: 3, gap: 3 },
  segment: { flex: 1, minHeight: 48, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  segmentText: { fontSize: 14 },
  scrim: { flex: 1 },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 10, gap: 12 },
  sheetHandle: { width: 44, height: 5, borderRadius: 3, alignSelf: "center" },
  sheetTitle: { fontSize: 18, fontFamily: fonts.semiBold, textAlign: "center" },
  banner: { paddingHorizontal: 16, paddingVertical: 12, gap: 6, borderBottomWidth: 1, flexDirection: "row", alignItems: "center" },
  bannerText: { fontSize: 14, fontFamily: fonts.sans, lineHeight: 20, flex: 1 },
  bannerAction: { minHeight: 48, justifyContent: "center", paddingHorizontal: 8 },
  bannerActionText: { fontSize: 14, fontFamily: fonts.bold, textDecorationLine: "underline" },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  skeletonCircle: { width: 44, height: 44, borderRadius: 22 },
  skeletonBar: { height: 14, borderRadius: 7, marginVertical: 4 },
  stateBox: { padding: 24, gap: 10, alignItems: "center" },
  stateTitle: { fontSize: 17, fontFamily: fonts.semiBold, textAlign: "center" },
  stateBody: { fontSize: 14, fontFamily: fonts.sans, lineHeight: 20, textAlign: "center" },
  stateAction: { marginTop: 8, minWidth: 140 },
});
