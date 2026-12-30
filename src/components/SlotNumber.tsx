import { useEffect, useState } from "react";
import { formatMoney } from "../../shared/ladder.ts";
import { sfx } from "../lib/audio.ts";

/** A money value that rolls like slot-machine reels, settling digit by digit from the left. */
export function SlotNumber({ from, to, delay = 0, className = "" }: { from: number; to: number; delay?: number; className?: string }) {
  const final = formatMoney(to);
  const [text, setText] = useState(formatMoney(from));

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(final);
      return;
    }
    const digitIdx = [...final].map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i >= 0);
    let settled = 0;
    let raf = 0;
    let t0 = 0;
    let drawn = 0;
    const SPIN = 500;
    const STEP = 110;
    const timer = setTimeout(() => {
      const frame = (now: number) => {
        if (!t0) t0 = now;
        const elapsed = now - t0;
        const shouldSettle = Math.max(0, Math.min(digitIdx.length, Math.floor((elapsed - SPIN) / STEP) + 1));
        if (shouldSettle > settled) {
          settled = shouldSettle;
          sfx.coin();
        }
        // Big gradient digits are costly to repaint, so the reels tick 20 times a second, not every frame.
        if (now - drawn >= 50 || settled === digitIdx.length) {
          drawn = now;
          const chars = [...final];
          digitIdx.forEach((pos, k) => {
            if (k >= settled) chars[pos] = String(Math.floor(Math.random() * 10));
          });
          setText(chars.join(""));
        }
        if (settled < digitIdx.length) raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [final, delay]);

  return <span className={`slot ${className}`}>{text}</span>;
}
