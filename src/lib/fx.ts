import { haptic } from "./native.ts";
// Screen-level juice: flying coins, shakes, haptics. All DOM/WAAPI, no assets.
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fly `count` gold coins from one element to another along an arc. onLand fires per coin. */
export function flyCoins(from: Element | null, to: Element | null, count: number, onLand?: (i: number) => void) {
  if (!from || !to) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const tx = b.left + Math.min(b.width, 160) / 2;
  const ty = b.top + b.height / 2;
  for (let i = 0; i < count; i++) {
    const coin = document.createElement("div");
    coin.className = "coin";
    const sx = a.left + a.width * (0.2 + Math.random() * 0.6);
    const sy = a.top + a.height * (0.3 + Math.random() * 0.4);
    coin.style.left = `${sx}px`;
    coin.style.top = `${sy}px`;
    document.body.appendChild(coin);
    if (reduced()) {
      coin.remove();
      onLand?.(i);
      continue;
    }
    const dx = tx - sx;
    const dy = ty - sy;
    // Burst outward first, then arc into the counter.
    const burstX = (Math.random() - 0.5) * 140;
    const burstY = -40 - Math.random() * 90;
    const delay = i * 45;
    const dur = 650 + Math.random() * 200;
    const anim = coin.animate(
      [
        { transform: "translate(0,0) scale(0.4)", opacity: 0 },
        { transform: `translate(${burstX}px, ${burstY}px) scale(1.1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${dx * 0.6 + burstX * 0.3}px, ${dy * 0.5 - 60}px) scale(0.9)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.5)`, opacity: 0.9 },
      ],
      { duration: dur, delay, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" },
    );
    anim.onfinish = () => {
      coin.remove();
      onLand?.(i);
    };
  }
}

/** Quick screen shake; intensity 0..1. */
export function shake(el: Element | null, intensity: number) {
  if (!el || reduced() || intensity <= 0) return;
  const p = 2 + intensity * 10;
  el.animate(
    [
      { transform: "translate(0,0)" },
      { transform: `translate(${-p}px, ${p * 0.4}px)` },
      { transform: `translate(${p * 0.8}px, ${-p * 0.5}px)` },
      { transform: `translate(${-p * 0.5}px, ${p * 0.3}px)` },
      { transform: `translate(${p * 0.25}px, 0)` },
      { transform: "translate(0,0)" },
    ],
    { duration: 260 + intensity * 200, easing: "ease-out" },
  );
}

/** Pulse an element (e.g. the winnings counter when a coin lands). */
export function pulse(el: Element | null) {
  if (!el || reduced()) return;
  el.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 160, easing: "ease-out" });
}

export function vibrate(pattern: number | number[]) {
  if (haptic(pattern)) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
