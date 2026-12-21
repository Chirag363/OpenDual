import { CompanionError } from "@opendual/companion-client";
import { parsePairingLink } from "@opendual/secure-channel";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ClipboardPaste, QrCode, ScanLine } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Banner, Button, Header, OpenDualMark } from "./components";
import type { Computer } from "./computers";
import { clientFor } from "./session";
import { fonts, useTheme } from "./theme";

const message = (error: unknown) => (error instanceof Error ? error.message : "Pairing did not work. Try again.");

const steps = [
  "Open OpenDual on your computer or server.",
  "Go to Settings → Phone.",
  "Turn on phone access, then choose “Pair a phone”.",
  "Scan the code shown there with this phone.",
];

export function PairScreen({ onPaired, onCancel, openedLink, suggestedLabel }: {
  onPaired: (computer: Computer) => Promise<void>;
  /** Only when this phone is already paired with another computer. */
  onCancel?: () => void;
  /** A pairing link the phone opened with this app. */
  openedLink?: string;
  suggestedLabel: string;
}) {
  const { tokens } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [name, setName] = useState("My phone");
  const [label, setLabel] = useState(suggestedLabel);
  const [link, setLink] = useState(openedLink ?? "");
  const [scanning, setScanning] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");
  const busy = useRef(false); // the camera reports the same code many times a second
  const nameRef = useRef(name);
  nameRef.current = name;
  const labelRef = useRef(label);
  labelRef.current = label;

  const pair = useCallback(async (link: string) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setProblem("");
    try {
      const pairing = parsePairingLink(link.trim());
      const deviceName = nameRef.current.trim().slice(0, 60) || "My phone";
      try {
        await clientFor(pairing).call({ op: "pair", name: deviceName });
      } catch (error) {
        // A sealed "already paired" answer reaches only the holder of this key: an earlier reply was lost.
        if (!(error instanceof CompanionError && error.status === 409 && !error.outcomeUnknown)) throw error;
      }
      setScanning(false);
      await onPaired({ pairing, name: deviceName, label: labelRef.current.trim() || suggestedLabel });
    } catch (error) {
      setProblem(message(error));
      setScanning(false); // stop re-reading a code that just failed; the owner scans again on purpose
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }, [onPaired, suggestedLabel]);
  const pairRef = useRef(pair);
  pairRef.current = pair;

  // A first phone pairs as soon as the link opens. Once it holds chats, any page could open such a link, so the owner confirms.
  const first = !onCancel;
  useEffect(() => {
    if (!openedLink) return;
    setLink(openedLink);
    if (first) void pairRef.current(openedLink);
  }, [openedLink, first]);

  useEffect(() => {
    if (!onCancel) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onCancel(); return true; });
    return () => back.remove();
  }, [onCancel]);

  const denied = !!permission && !permission.granted;

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Header title={onCancel ? "Add a computer or server" : "Pair with OpenDual"} onBack={onCancel} />
      {onCancel && openedLink ? (
        <Banner text="You opened a pairing link. Continue only if it came from your own OpenDual." actionLabel="Pair" onAction={() => void pair(openedLink)} />
      ) : null}
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <OpenDualMark size={56} />
          <Text style={[styles.headline, { color: tokens.text }]}>One human. Two presences.</Text>
          <Text style={[styles.lead, { color: tokens.text2 }]}>Pair this phone with OpenDual on your computer or server, then approve actions from here.</Text>
        </View>

        <View style={styles.steps}>
          {steps.map((step, index) => (
            <View key={step} style={styles.stepRow}>
              <View style={[styles.stepNumber, { backgroundColor: tokens.accent }]}>
                <Text style={[styles.stepNumberText, { color: tokens.onAccent }]}>{index + 1}</Text>
              </View>
              <Text style={[styles.stepText, { color: tokens.text }]}>{step}</Text>
            </View>
          ))}
        </View>

        <Text style={[styles.label, { color: tokens.text }]}>Name the computer or server</Text>
        <TextInput accessibilityLabel="Name the computer or server" style={[styles.input, { borderColor: tokens.line, backgroundColor: tokens.field, color: tokens.text }]}
          value={label} onChangeText={setLabel} maxLength={60} autoCorrect={false} />

        <Text style={[styles.label, { color: tokens.text }]}>Name this phone</Text>
        <TextInput accessibilityLabel="Name this phone" style={[styles.input, { borderColor: tokens.line, backgroundColor: tokens.field, color: tokens.text }]}
          value={name} onChangeText={setName} maxLength={60} autoCorrect={false} />

        {scanning && permission?.granted ? (
          <>
            <View style={[styles.cameraBox, { backgroundColor: tokens.camera }]}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={working ? undefined : ({ data }) => { void pair(data); }}
              />
              {working && <View style={[styles.cameraCover, { backgroundColor: tokens.camera }]}><ActivityIndicator color={tokens.onPrimary} size="large" /></View>}
            </View>
            <Button label="Cancel" variant="secondary" onPress={() => setScanning(false)} />
          </>
        ) : (
          <Button label="Scan pairing code" loading={permission !== null && !permission.granted && working} onPress={async () => {
            setProblem("");
            const granted = permission?.granted || (await requestPermission()).granted;
            if (granted) setScanning(true);
            else setProblem("OpenDual needs the camera to scan the pairing code. Allow it in Android settings, or paste the pairing link below.");
          }} />
        )}

        {denied && !scanning ? (
          <View style={{ gap: 8 }}>
            <Banner tone="warn" text="Camera permission is off, so this phone can’t scan the code. You can allow it in Android settings, or use a pasted pairing link instead." />
            <Button label="Open Android settings" variant="secondary" onPress={() => void Linking.openSettings().catch(() => undefined)} />
          </View>
        ) : null}

        <View style={[styles.pasteBox, { borderTopColor: tokens.line }]}>
          <Text style={[styles.label, { color: tokens.text }]}>Or paste a pairing link</Text>
          <Text style={[styles.muted, { color: tokens.text2 }]}>If you copied the link from your computer, paste it here instead of scanning.</Text>
          <TextInput accessibilityLabel="Pairing link" style={[styles.input, { borderColor: tokens.line, backgroundColor: tokens.field, color: tokens.text }]}
            value={link} onChangeText={setLink} autoCorrect={false} autoCapitalize="none" placeholder="opendual://pair/…" placeholderTextColor={tokens.text3} />
          <Button label="Pair with pasted link" variant="secondary" disabled={!link.trim() || working} loading={working && !!link.trim()}
            onPress={() => void pair(link)} />
        </View>

        {problem ? <Banner tone="error" text={problem} /> : null}
        <Text style={[styles.muted, { color: tokens.text2 }]}>
          Your phone must be on the same network as your computer, or on the same Tailscale tailnet. The code works once and
          holds the key that encrypts everything between this phone and your computer. If a code points at 127.0.0.1, that server
          is in SSH mode: pair over an SSH tunnel to 127.0.0.1:45433, or switch the server to Tailscale phone access and pair again.
        </Text>
        <View style={styles.hintRow}>
          <QrCode size={16} color={tokens.text3} />
          <Text style={[styles.hint, { color: tokens.text3 }]}>Scanning pairs only with the code from OpenDual itself.</Text>
        </View>
        <View style={styles.hintRow}>
          <ScanLine size={16} color={tokens.text3} />
          <Text style={[styles.hint, { color: tokens.text3 }]}>Keep the whole code inside the frame until the phone answers.</Text>
        </View>
        <View style={styles.hintRow}>
          <ClipboardPaste size={16} color={tokens.text3} />
          <Text style={[styles.hint, { color: tokens.text3 }]}>A pasted link uses the same one-time code as a scan.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 20, gap: 14 },
  hero: { alignItems: "center", gap: 10, paddingVertical: 8 },
  headline: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, textAlign: "center" },
  lead: { fontSize: 15, fontFamily: fonts.sans, lineHeight: 22, textAlign: "center" },
  steps: { gap: 10 },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  stepNumber: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepNumberText: { fontSize: 13, fontFamily: fonts.bold },
  stepText: { flex: 1, fontSize: 15, fontFamily: fonts.sans, lineHeight: 21 },
  label: { fontSize: 14, fontFamily: fonts.semiBold, marginTop: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16, fontFamily: fonts.sans },
  cameraBox: { height: 300, borderRadius: 12, overflow: "hidden" },
  cameraCover: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, opacity: 0.85, alignItems: "center", justifyContent: "center" },
  pasteBox: { borderTopWidth: 1, paddingTop: 16, gap: 10 },
  muted: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  hintRow: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  hint: { flex: 1, fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
});
