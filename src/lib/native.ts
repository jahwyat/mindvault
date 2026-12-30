// The few things that differ inside the iPhone app. On the website every one of these is a no-op.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { Keyboard } from "@capacitor/keyboard";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Preferences } from "@capacitor/preferences";
import { REMINDER_DAYS, reminderPlan, type Dailies } from "./reminders.ts";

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

/** Safari's grey bar of arrows and a checkmark above the keyboard makes the app feel like a web page. */
export const hideKeyboardBar = () => {
  if (Capacitor.isNativePlatform()) void Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {});
};

/** The iPhone has no web vibration: a list of pulses becomes the "that's wrong" buzz, a single one a tap. */
export const haptic = (pattern: number | number[]) => {
  if (!Capacitor.isNativePlatform()) return false;
  if (Array.isArray(pattern)) buzz(false);
  else void Haptics.impact({ style: pattern >= 30 ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
  return true;
};

/** A light tap, for "let go now and it happens". */
export const tick = () => {
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
};

const IDS = Array.from({ length: REMINDER_DAYS + 1 }, (_, i) => ({ id: i + 1 }));
export async function reminderOn() {
  const choice = await kept("reminder");
  if (choice) return choice === "1";
  // Installs from before the choice was saved had one repeating reminder.
  return (await LocalNotifications.getPending().catch(() => ({ notifications: [] }))).notifications.some((n) => n.id === 1);
}
/** Schedules first (same id replaces), then drops the leftovers, so being suspended halfway can't empty the plan. */
async function schedule(dailies: Dailies) {
  const plan = reminderPlan(dailies);
  await LocalNotifications.schedule({ notifications: plan.map(({ at, ...n }) => ({ ...n, schedule: { at } })) });
  await LocalNotifications.cancel({ notifications: IDS.filter((x) => !plan.some((n) => n.id === x.id)) }).catch(() => {});
}
/** Re-plans the week from today's progress. Does nothing unless the player opted in. */
export async function syncReminders(dailies: Dailies) {
  if (!isApp || !(await reminderOn())) return;
  await schedule(dailies).catch(() => {});
}
/** An opt-in daily nudge, worded around what's left to do. */
export async function setReminder(on: boolean, dailies?: Dailies): Promise<boolean> {
  // Saved before asking, so allowing it later in iPhone Settings brings reminders back too.
  keep("reminder", on ? "1" : "0");
  if (!on) await LocalNotifications.cancel({ notifications: IDS }).catch(() => {});
  else if ((await LocalNotifications.requestPermissions()).display !== "granted") throw new Error("Allow notifications for Mindvault in the iPhone's Settings first.");
  else if (dailies) await schedule(dailies);
  return on;
}
