import { useEffect, useRef, useState } from "react";

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/** Animates from the previously displayed value to `target`. */
export function useCountUp(target: number, opts: { duration?: number; from?: number; delay?: number; onTick?: () => void } = {}) {
  const { duration = 900, delay = 0 } = opts;
  const [value, setValue] = useState(opts.from ?? target);
  const shown = useRef(opts.from ?? target);
  const onTick = useRef(opts.onTick);
  onTick.current = opts.onTick;

  useEffect(() => {
    const start = shown.current;
    if (start === target) return;
    let raf = 0;
    let t0 = 0;
    const timer = setTimeout(() => {
      const step = (now: number) => {
        if (!t0) t0 = now;
        const p = Math.min(1, (now - t0) / duration);
        const v = Math.round(start + (target - start) * easeOut(p));
        shown.current = v;
        setValue(v);
        onTick.current?.();
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [target, duration, delay]);

  return value;
}

/**
 * Global keyboard shortcuts; handler gets the lowercase key and returns true if it handled it.
 * Handled keys are preventDefault-ed so the same keypress can't also "click" a button that
 * gets focus after the screen changes (e.g. Enter → results → Play Again).
 */
let trapped = 0;

/** While mounted (a modal over a screen that also listens for keys), only useKeys handlers marked `inTrap` hear keys. */
export function useKeyTrap() {
  useEffect(() => {
    trapped++;
    return () => void trapped--;
  }, []);
}

export function useKeys(handler: (key: string) => boolean | void, deps: unknown[], inTrap = false) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (trapped && !inTrap) return;
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.repeat) {
        if (e.key === "Enter" || e.key === " ") e.preventDefault();
        return;
      }
      if (handler(e.key.toLowerCase()) === true) e.preventDefault();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
