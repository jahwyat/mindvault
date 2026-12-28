import { useEffect } from "react";

/** Keeps the screen on while a question is up. Does nothing where the browser can't. */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    let done = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      void navigator.wakeLock?.request("screen").then((l) => (done ? void l.release() : (lock = l))).catch(() => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, []);
}
