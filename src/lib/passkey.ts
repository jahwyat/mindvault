// Browser side of Face ID / Windows Hello sign-in.
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { Profile } from "../../shared/types.ts";
import { api } from "./api.ts";
import { load, save } from "./storage.ts";

const ua = navigator.userAgent;
/** What this device calls its passkey. */
export const PASSKEY_NAME = /iPhone|iPad/.test(ua) ? "Face ID" : /Windows/.test(ua) ? "Windows Hello" : "a passkey";

/** Passkeys only work on the domain they belong to, not on the LAN or raw IP address. */
export async function passkeysHere(): Promise<boolean> {
  if (!browserSupportsWebAuthn()) return false;
  const cfg = await api.config().catch(() => null);
  return cfg?.passkeyHost === location.hostname;
}

/** Closing the Face ID / Hello prompt isn't an error worth showing. */
const cancelled = (e: unknown) => (e as Error).name === "NotAllowedError" || (e as Error).name === "AbortError";

/** The passkey made on this device, so Settings can show its own switch as on or off. */
export const devicePasskey = () => load<string | null>("passkey", null);

/** True when turned on, false when the player backed out. */
export async function enrollPasskey(): Promise<boolean> {
  try {
    const optionsJSON = await api.passkeyRegisterOptions();
    const made = await startRegistration({ optionsJSON });
    await api.passkeyRegister(made);
    save("passkey", made.id);
    return true;
  } catch (e) {
    // Say why: the phone also reports this when it has nowhere to save the passkey, not only on a cancel.
    if (cancelled(e)) throw new Error(`${PASSKEY_NAME} wasn't turned on. Your device said: ${(e as Error).message}`);
    if ((e as Error).name === "InvalidStateError") throw new Error("This device already has it turned on.");
    throw e;
  }
}

let openList = false;

/** The signed-in profile, or null when the player backed out. */
export async function signInWithPasskey(): Promise<Profile | null> {
  try {
    const { id, options } = await api.passkeyLoginOptions();
    const mine = openList ? null : devicePasskey();
    const used = await startAuthentication({ optionsJSON: mine ? { ...options, allowCredentials: [{ id: mine, type: "public-key", transports: ["internal"] }] } : options });
    const profile = await api.passkeyLogin(id, used);
    save("passkey", used.id);
    return profile;
  } catch (e) {
    openList = true; // that passkey may be gone, or it's someone else's turn on this device
    if (cancelled(e)) return null;
    throw e;
  }
}
