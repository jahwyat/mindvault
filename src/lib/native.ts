// The few things that differ inside the iPhone app. On the website every one of these is a no-op.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Haptics, NotificationType } from "@capacitor/haptics";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Preferences } from "@capacitor/preferences";

/** Sent to the server so it can ask old installs to update. Raise with each App Store release that needs it. */
export const APP_VERSION = 1;

interface AppleSignInPlugin {
  authorize(options: { nonce: string }): Promise<{ token: string; code?: string }>;
}
// VITE_SERVER is only set when testing the app build in a desktop browser.
const testing = import.meta.env.VITE_SERVER as string | undefined;
export const isApp = Capacitor.isNativePlatform() || !!testing;
/** Where the API lives. The website uses its own address; the app's pages are inside the app. */
export const SERVER = testing ?? (Capacitor.isNativePlatform() ? "https://mindvault.lol" : "");
/** A page on the website (privacy, terms). Opens in Safari from the app, which has no back button. */
export const page = (path: string) => (isApp ? `https://mindvault.lol${path}` : path);

const Apple = registerPlugin<AppleSignInPlugin>("AppleSignIn", {
  web: () => ({ authorize: (o: { nonce: string }) => (window as unknown as { __apple: AppleSignInPlugin["authorize"] }).__apple(o) }) as unknown as AppleSignInPlugin,
});
/** Apple's sheet (Face ID included). Null when the player closes it. */
export async function askApple(nonce: string) {
  try {
    return await Apple.authorize({ nonce });
  } catch (e) {
    if ((e as { code?: string }).code === "cancelled") return null;
    throw new Error("Apple sign-in didn't finish. Try again.");
  }
}

/** A second copy of the sign-in key, somewhere iOS never clears. */
export const keep = (key: string, value: string | null) => {
  if (!isApp) return;
  void (value === null ? Preferences.remove({ key }) : Preferences.set({ key, value })).catch(() => {});
};
export const kept = async (key: string) => (isApp ? (await Preferences.get({ key }).catch(() => ({ value: null }))).value : null);

export const buzz = (ok: boolean) => {
  if (Capacitor.isNativePlatform()) void Haptics.notification({ type: ok ? NotificationType.Success : NotificationType.Error }).catch(() => {});
};

const REMINDER = 1;
export const reminderOn = async () => (await LocalNotifications.getPending().catch(() => ({ notifications: [] }))).notifications.some((n) => n.id === REMINDER);
/** An opt-in nudge at 6pm each day. */
export async function setReminder(on: boolean): Promise<boolean> {
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER }] }).catch(() => {});
  if (!on) return false;
  if ((await LocalNotifications.requestPermissions()).display !== "granted") throw new Error("Allow notifications for Mindvault in the iPhone's Settings first.");
  await LocalNotifications.schedule({
    notifications: [{ id: REMINDER, title: "Today's Daily Mystery is waiting", body: "And your Road Trip could use a few miles.", schedule: { on: { hour: 18, minute: 0 } } }],
  });
  return true;
}
