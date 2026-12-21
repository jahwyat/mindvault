// Phones: swipe right to go back, so nobody has to stretch for the ← Back button up in the corner.
// The page follows your thumb; let go far (or fast) enough and it slides away and presses that screen's
// back button (any element marked data-back; the last one on the page wins, e.g. "← All cases" in the shop).
// Never mid-run (runs have no data-back button), and never over a popup or something that scrolls sideways.
import { useEffect } from "react";

const DECIDE_PX = 12; // movement before we know whether it's a swipe or a scroll
const FAST = 0.6; // px per ms: a flick counts even when it's short

function backButton(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>("[data-back]");
  for (let i = all.length - 1; i >= 0; i--) if (all[i].offsetParent !== null && !(all[i] as HTMLButtonElement).disabled) return all[i];
  return null;
}

/** Inside something that scrolls sideways, a text field, or a popup? Then the swipe belongs to it. */
function claimed(target: EventTarget | null): boolean {
  if (document.querySelector('.case-modal, .pcard, .drawer, [role="dialog"]')) return true;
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
    let hint: HTMLElement | null = null;

    const reset = (animate: boolean) => {
      if (stage) {
        stage.style.transition = animate ? "transform 0.22s ease, opacity 0.22s ease" : "";
        stage.style.transform = "";
        stage.style.opacity = "";
      }
      hint?.remove();
      hint = null;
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
        stage = document.querySelector<HTMLElement>(".shop-pop") ?? document.querySelector<HTMLElement>(".stage");
        if (stage) stage.style.transition = "none";
        hint = document.createElement("div");
        hint.className = "swipe-back-hint";
        hint.textContent = "←";
        document.body.appendChild(hint);
      }
      if (e.cancelable) e.preventDefault();
      dx = Math.max(0, x);
      const p = Math.min(1, dx / threshold());
      if (stage) {
        stage.style.transform = `translateX(${dx * 0.85}px)`;
        stage.style.opacity = String(1 - p * 0.25);
      }
      if (hint) {
        hint.style.opacity = String(p);
        hint.style.transform = `translateY(-50%) scale(${0.6 + p * 0.4})`;
        hint.classList.toggle("ready", p >= 1);
      }
    };

    const up = () => {
      if (!start || mode !== "swipe") return reset(false);
      const speed = dx / Math.max(1, performance.now() - start.t);
      const btn = backButton();
      if (btn && (dx >= threshold() || (speed > FAST && dx > 50))) {
        const s = stage;
        hint?.remove();
        hint = null;
        start = null;
        mode = "off";
        if (s) {
          s.style.transition = "transform 0.18s ease-in, opacity 0.18s ease-in";
          s.style.transform = `translateX(${innerWidth}px)`;
          s.style.opacity = "0";
        }
        setTimeout(() => {
          btn.click();
          if (s) {
            s.style.transition = "";
            s.style.transform = "";
            s.style.opacity = "";
          }
        }, 170);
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
