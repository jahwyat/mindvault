import { useEffect, useRef } from "react";
import { sfx } from "../lib/audio.ts";

interface Props {
  /** performance.now() timestamp when time runs out. */
  deadline: number;
  limitMs: number;
  running: boolean;
  onExpire: () => void;
  onUrgent?: (urgent: boolean) => void;
}

const URGENT_MS = 5_000;

/** Drives the DOM directly via rAF so the countdown never causes React re-renders. */
export function Timer({ deadline, limitMs, running, onExpire, onUrgent }: Props) {
  const fill = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const expire = useRef(onExpire);
  const urgentCb = useRef(onUrgent);
  expire.current = onExpire;
  urgentCb.current = onUrgent;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let lastSec = Math.ceil(limitMs / 1000);
    let urgent = false;
    const step = () => {
      const left = Math.max(0, deadline - performance.now());
      const frac = Math.min(1, left / limitMs);
      if (fill.current) fill.current.style.transform = `scaleX(${frac})`;
      const sec = Math.min(Math.ceil(limitMs / 1000), Math.ceil(left / 1000));
      if (label.current && label.current.textContent !== String(sec)) label.current.textContent = String(sec);
      const isUrgent = left <= URGENT_MS;
      if (isUrgent !== urgent) {
        urgent = isUrgent;
        root.current?.classList.toggle("urgent", urgent);
        urgentCb.current?.(urgent);
      }
      if (sec < lastSec) {
        lastSec = sec;
        if (isUrgent && sec > 0) sfx.tick(1 - left / URGENT_MS);
      }
      root.current?.style.setProperty("--hue", String(Math.round(140 * frac)));
      if (left <= 0) {
        urgentCb.current?.(false);
        expire.current();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [deadline, limitMs, running]);

  return (
    <div className="timer" ref={root}>
      <div className="timer-track">
        <div className="timer-fill" ref={fill} />
      </div>
      <span className="timer-label" ref={label}>
        {Math.ceil(limitMs / 1000)}
      </span>
    </div>
  );
}
