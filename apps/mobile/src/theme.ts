import * as SecureStore from "expo-secure-store";
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";

/** Colour tokens, copied from the desktop's light and dark values in apps/desktop/src/renderer/style.css. */
export interface ThemeTokens {
  bg: string; bgRail: string; surface: string; raised: string; field: string;
  line: string; lineStrong: string; railHover: string;
  text: string; text2: string; text3: string;
  primary: string; primaryHover: string; onPrimary: string;
  accent: string; accentHover: string; onAccent: string; accentInk: string; accentSurface: string;
  live: string; success: string;
  warn: string; warnSurface: string; warnLine: string;
  userBubble: string; code: string; scrim: string;
  /** Behind the camera feed while scanning; black in both schemes. */
  camera: string;
}

export const lightTokens: ThemeTokens = {
  bg: "#f7f5f1", bgRail: "#efebe5", surface: "#ffffff", raised: "#e6e1d9", field: "#ffffff",
  line: "#ded9d2", lineStrong: "#c9c3ba", railHover: "#e9e4dd",
  text: "#242328", text2: "#66636d", text3: "#66636d",
  primary: "#242328", primaryHover: "#38363e", onPrimary: "#ffffff",
  accent: "#7664ad", accentHover: "#6a589f", onAccent: "#ffffff", accentInk: "#6a589f", accentSurface: "#f4f1fa",
  live: "#7664ad", success: "#2a6b48",
  warn: "#8a5a12", warnSurface: "#eee9df", warnLine: "rgba(138, 90, 18, 0.28)",
  userBubble: "#e6e1d9", code: "rgba(36, 35, 40, 0.05)", scrim: "rgba(20, 20, 18, 0.36)", camera: "#000000",
};

export const darkTokens: ThemeTokens = {
  bg: "#121214", bgRail: "#18181b", surface: "#202024", raised: "#29292e", field: "#202024",
  line: "#303036", lineStrong: "#3f3f47", railHover: "#29292e",
  text: "#f2e5cc", text2: "#a1a1aa", text3: "#94949e",
  primary: "#f2e5cc", primaryHover: "#fff3dc", onPrimary: "#121214",
  accent: "#a79bcf", accentHover: "#b8addb", onAccent: "#121214", accentInk: "#a79bcf", accentSurface: "#29292e",
  live: "#a79bcf", success: "#7fbf9a",
  warn: "#e0b15c", warnSurface: "rgba(224, 177, 92, 0.08)", warnLine: "rgba(224, 177, 92, 0.32)",
  userBubble: "#29292e", code: "rgba(242, 229, 204, 0.06)", scrim: "rgba(0, 0, 0, 0.55)", camera: "#000000",
};

/** Font family names as loaded in App.tsx via expo-font. */
export const fonts = {
  sans: "DMSans_400Regular",
  medium: "DMSans_500Medium",
  semiBold: "DMSans_600SemiBold",
  bold: "DMSans_700Bold",
  display: "InstrumentSerif_400Regular",
  mono: "monospace",
} as const;

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedScheme = "light" | "dark";

export interface ThemeValue {
  preference: ThemePreference;
  scheme: ResolvedScheme;
  tokens: ThemeTokens;
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeValue>({
  preference: "system", scheme: "light", tokens: lightTokens, setPreference: () => undefined,
});

const STORAGE_KEY = "opendual.themePreference";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>("system");

  useEffect(() => {
    void SecureStore.getItemAsync(STORAGE_KEY).then((raw) => {
      if (raw === "light" || raw === "dark" || raw === "system") setPreferenceState(raw);
    }).catch(() => undefined);
  }, []);

  const scheme: ResolvedScheme = preference === "system" ? (system === "dark" ? "dark" : "light") : preference;
  const tokens = scheme === "dark" ? darkTokens : lightTokens;

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next);
    void SecureStore.setItemAsync(STORAGE_KEY, next).catch(() => undefined);
  };

  return createElement(ThemeContext.Provider, { value: { preference, scheme, tokens, setPreference } }, children);
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
