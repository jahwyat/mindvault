// Co-op invite notifications. Only the real iPhone app does anything here.
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { api } from "./api.ts";
import { keep, kept } from "./native.ts";

const native = () => Capacitor.isNativePlatform();

/** Call once. `onRoom` runs when the player taps an invite, even one that launched the app. */
export function listenForPush(onRoom: (code: string) => void) {
  if (!native()) return;
  void PushNotifications.addListener("registration", ({ value }) => {
    keep("push", value);
    void api.pushRegister(value).catch(() => {});
  });
  void PushNotifications.addListener("registrationError", (e) => console.error("[push]", e.error));
  void PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const room = String((notification.data as { room?: unknown } | undefined)?.room ?? "");
    if (/^[A-Z]{4}$/.test(room)) onRoom(room);
  });
}

/** Tells the server where to reach this phone. `ask` shows Apple's permission prompt if it hasn't been answered. */
export async function registerPush(ask: boolean) {
  if (!native()) return;
  // Said no at first launch: also stop delivery on phones that had notifications on before.
  if ((await kept("notify")) === "no") return void PushNotifications.unregister().catch(() => {});
  try {
    let { receive } = await PushNotifications.checkPermissions();
    if (ask && receive === "prompt") ({ receive } = await PushNotifications.requestPermissions());
    if (receive === "granted") await PushNotifications.register();
  } catch (e) {
    console.error("[push]", e);
  }
}
