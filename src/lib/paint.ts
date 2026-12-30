// iOS can stop redrawing while the app keeps running: the player is left looking at an old screen, and their taps
// land on buttons they can't see. Animation frames only run when the screen is being drawn, so wait for them before
// anything that starts a clock or accepts an answer.
import { useEffect, useRef } from "react";

export const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/** True only once the screen has really been drawn with the answers open. */
export function usePaintedOpen(open: boolean) {
  const ok = useRef(false);
  useEffect(() => {
    ok.current = false;
    if (!open) return;
    let live = true;
    void painted().then(() => {
      if (live) ok.current = true;
    });
    return () => {
      live = false;
    };
  }, [open]);
  return ok;
}
