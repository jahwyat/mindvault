// Phones: swipe right to go back, so nobody has to stretch for the ← Back button up in the corner.
// The page follows your thumb like a card; let go far (or fast) enough and it flies off and presses that screen's
// back button (any element marked data-back; the last one on the page wins, e.g. "← All cases" in the shop).
// Never mid-run (runs have no data-back button), and never over something that scrolls sideways. A panel with a
// data-close button (Friends, Settings) swipes away the same way; other popups ignore swipes.
import { useEffect } from "react";
import { tick } from "./native.ts";

const DECIDE_PX = 12; // movement before we know whether it's a swipe or a scroll
const FAST = 0.6; // px per ms: a flick counts even when it's short

/** The popup on top, if one is open. */
const dialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1);

function backButton(): HTMLElement | null {
  const open = dialog();
  if (open) return open.querySelector<HTMLElement>("[data-close]");
  const all = document.querySelectorAll<HTMLElement>("[data-back]");
  for (let i = all.length - 1; i >= 0; i--) if (all[i].offsetParent !== null && !(all[i] as HTMLButtonElement).disabled) return all[i];
  return null;
}

/** Inside something that scrolls sideways, a text field, or a popup that can't be swiped away? Then the swipe belongs to it. */
function claimed(target: EventTarget | null): boolean {
  if (document.querySelector(".case-modal, .pcard")) return true;
  for (let el = target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
    const ox = getComputedStyle(el).overflowX;
    if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth) return true;
  }
  return false;
}

export function useSwipeBack() {
  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    let start: { x: number; y: number; t: number } | null = null;
    let mode: "undecided" | "swipe" | "off" = "off";
    let dx = 0;
    let stage: HTMLElement | null = null;
    let armed = false; // far enough that letting go goes back

    /** Sets the page's position; with no move, puts it back. */
    const place = (s: HTMLElement, transition: string, transform = "", opacity = "") => {
      s.style.transition = transition;
      s.style.transform = transform;
      s.style.opacity = opacity;
    };
    const SPRING = "transform 0.32s cubic-bezier(0.2, 0.9, 0.25, 1.15), opacity 0.2s ease";

    const reset = (animate: boolean) => {
      if (stage) place(stage, animate ? SPRING : "");
      mode = "off";
      start = null;
    };

    const down = (e: TouchEvent) => {
      if (e.touches.length !== 1 || claimed(e.target) || !backButton()) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, t: performance.now() };
      mode = "undecided";
      dx = 0;
    };

    const move = (e: TouchEvent) => {
      if (!start || mode === "off") return;
      const t = e.touches[0];
      const x = t.clientX - start.x;
      const y = t.clientY - start.y;
      if (mode === "undecided") {
        if (Math.abs(x) < DECIDE_PX && Math.abs(y) < DECIDE_PX) return;
        // Only a mostly-sideways drag to the right is a swipe; anything else is a scroll.
        if (x <= 0 || Math.abs(y) > Math.abs(x) * 0.7) return void (mode = "off");
        mode = "swipe";
        stage = dialog() ?? document.querySelector<HTMLElement>(".shop-pop") ?? document.querySelector<HTMLElement>(".stage");
        // Their opening animation would otherwise hold them in place against the thumb.
        if (stage && !stage.classList.contains("stage")) stage.style.animation = "none";
        armed = false;
        // Tilt around the bottom of what's on screen, like flicking a card away.
        if (stage) stage.style.transformOrigin = `50% ${stage.classList.contains("stage") ? scrollY + innerHeight : stage.clientHeight}px`;
      }
      if (e.cancelable) e.preventDefault();
      // Measured from where the swipe was recognised, so the page doesn't jump.
      dx = Math.max(0, x - DECIDE_PX);
      if (stage) place(stage, "none", `translateX(${dx}px) rotate(${(dx / innerWidth) * 4}deg)`, String(1 - (dx / innerWidth) * 0.5));
      if (dx >= threshold() !== armed) {
        armed = !armed;
        if (armed) tick();
      }
    };

    const up = () => {
      if (!start || mode !== "swipe") return reset(false);
      const speed = dx / Math.max(1, performance.now() - start.t);
      const btn = backButton();
      if (btn && (dx >= threshold() || (speed > FAST && dx > 50))) {
        const s = stage;
        start = null;
        mode = "off";
        if (s) place(s, "transform 0.18s ease-out, opacity 0.18s ease-out", `translateX(${innerWidth * 1.1}px) rotate(5deg)`, "0");
        setTimeout(() => {
          // The screen underneath slides in from the left instead of popping up.
          document.documentElement.classList.add("swiped-back");
          btn.click();
          if (s) {
            place(s, "none", "translateX(-28%)", "0.3");
            void s.offsetWidth;
            place(s, "transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.25s ease");
          }
          setTimeout(() => {
            document.documentElement.classList.remove("swiped-back");
            if (s) s.style.transition = s.style.transformOrigin = "";
          }, 600);
        }, 180);
      } else reset(true);
    };

    const threshold = () => Math.min(140, innerWidth * 0.32);

    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", up);
    const cancel = () => reset(true);
    window.addEventListener("touchcancel", cancel);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", cancel);
      reset(false);
    };
  }, []);
}
