import { StyleSheet } from "react-native";

// The desktop's light palette, so both feel like one product.
export const colors = {
  paper: "#f7f5f1",
  surface: "#efebe5",
  rail: "#242328",
  railInk: "#f2e5cc",
  ink: "#242328",
  muted: "#66636d",
  line: "#ded9d2",
  accent: "#7664ad",
  onAccent: "#ffffff",
  accentOnRail: "#a79bcf",
  accentSurface: "#f4f1fa",
  warn: "#8a5a12",
  live: "#7664ad",
};

export const shared = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.rail,
  },
  headerTitle: { color: colors.railInk, fontSize: 18, fontWeight: "700", flexShrink: 1 },
  headerAction: { color: colors.accentOnRail, fontSize: 15, fontWeight: "600", padding: 4 },
  button: { backgroundColor: colors.rail, borderRadius: 8, paddingVertical: 11, paddingHorizontal: 16, alignItems: "center" },
  buttonText: { color: colors.railInk, fontSize: 15, fontWeight: "700" },
  buttonLine: { borderColor: colors.line, borderWidth: 1, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center" },
  buttonLineText: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  error: { color: colors.warn, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  input: {
    borderColor: colors.line, borderWidth: 1, borderRadius: 8, backgroundColor: "#fff",
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.ink,
  },
});
