// What the paired app needs from the phone itself: its secure storage and its random source.
import { companionClient } from "@opendual/companion-client";
import type { Pairing } from "@opendual/secure-channel";
import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import type { SecretStore } from "./computers";

/** The platform's secure storage (Android Keystore-backed). */
export const store: SecretStore = SecureStore;

/** The platform's secure random source. The channel never falls back to anything weaker. */
export const random = (bytes: number) => getRandomBytes(bytes);

export const clientFor = (pairing: Pairing) => companionClient({ pairing, random });
