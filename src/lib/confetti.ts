// Canvas effects: confetti for big moments, plus every win effect. burst(1) for a nice moment, burst(3, true)
// rains gold for a million. Each effect is a list of small "actors" that draw themselves until they're done.
import { COSMETIC_BY_ID, FX_EMOJI } from "../../shared/cosmetics.ts";

const COLORS = ["#ffd166", "#f5a524", "#8b5cf6", "#22d3ee", "#f472b6", "#4ade80", "#ffffff"];
const GOLD = ["#fff1b8", "#ffd166", "#f5a524", "#ffe08a", "#ffffff"];

/** Draws one frame; returns false when finished. */
type Actor = (ctx: CanvasRenderingContext2D) => boolean;

let canvas: HTMLCanvasElement | null = null;
const MAX_ACTORS = 500;
let actors: Actor[] = [];
let raf = 0;
/** Actors step 60 times a second whatever the screen's refresh rate (a 144Hz monitor would otherwise run them 2.4x fast). */
const TICK = 1000 / 60;
let lastTick = 0;
/**
 * How fast actors built right now will move: 1 = normal, 0.6 = slow motion. Each actor reads it once when it's made
 * and steps its clock and motion by that much per tick, so its arcs keep their shape and just take longer.
 */
let PACE = 1;
function paced<T>(pace: number, fn: () => T): T {
  const prev = PACE;
  PACE = pace;
  try {
    return fn();
  } finally {
    PACE = prev;
  }
}
/** Rarer effects play slower, so the big ones get a slow-motion, take-it-in feel. */
const PACE_BY_RARITY: Record<string, number> = { blue: 0.85, purple: 0.8, pink: 0.72, red: 0.64, gold: 0.56 };
const paceOf = (id: string) => PACE_BY_RARITY[COSMETIC_BY_ID.get(id)?.rarity ?? ""] ?? 1;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/** Effects are fast-moving, so 1.5x resolution looks the same as 2x for about half the pixels. */
const DPR = () => Math.min(window.devicePixelRatio || 1, 1.5);

/** Stop every effect and take the canvas away (before a full-screen scene, which shouldn't have one drawing over it). */
export function clearEffects() {
  cancelAnimationFrame(raf);
  raf = 0;
  actors = [];
  hideCanvas();
}

function hideCanvas() {
  if (!canvas) return;
  canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height);
  canvas.style.display = "none";
}

function ensureCanvas() {
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "confetti";
    document.body.appendChild(canvas);
  }
  canvas.style.display = "";
  // Resizing a canvas wipes and reallocates it, so only do it when the window actually changed.
  const w = Math.round(innerWidth * DPR());
  const h = Math.round(innerHeight * DPR());
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

// Text and emoji are slow to draw, and shadowBlur glows slower still. Each glyph is rendered once (glow included)
// into a small bitmap, and every frame after that is a cheap drawImage.
const glyphCache = new Map<string, HTMLCanvasElement>();
function glyph(text: string, size: number, color?: string, font = "serif", weight = ""): HTMLCanvasElement {
  const px = Math.max(4, Math.round(size / 2) * 2);
  const key = `${text}|${px}|${color ?? ""}|${font}|${weight}`;
  let c = glyphCache.get(key);
  if (!c) {
    const dpr = DPR();
    const box = Math.ceil(px * 1.5 + (color ? 24 : 6));
    c = document.createElement("canvas");
    c.width = c.height = Math.ceil(box * dpr);
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.font = `${weight} ${px}px ${font}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color ?? "#fff";
    if (color) (g.shadowColor = color), (g.shadowBlur = 10);
    g.fillText(text, box / 2, box / 2);
    if (glyphCache.size > 500) glyphCache.clear();
    glyphCache.set(key, c);
  }
  return c;
}
/** Pre-render an effect's emojis in idle time, so its first play doesn't stutter while the cache fills. */
export function prewarmEffect(id: string | null | undefined) {
  const emojis = id ? FX_EMOJI[id] : undefined;
  if (!emojis) return;
  const jobs = emojis.flatMap((e) => [20, 22, 24, 26, 28, 30, 32, 34, 36, 38].map((size) => () => void glyph(e, size)));
  const idle = (cb: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(cb) : setTimeout(cb, 50));
  const step = () => {
    for (let i = 0; i < 4 && jobs.length; i++) jobs.shift()!();
    if (jobs.length) idle(step);
  };
  idle(step);
}

/** Draw a cached glyph centered on the current origin. */
function stamp(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, scale = 1) {
  const s = (img.width / DPR()) * scale;
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
}

function add(...a: Actor[]) {
  if (reduced()) return;
  ensureCanvas();
  actors.push(...a);
  // A ceiling on work per frame, however many effects pile up: the oldest go first.
  if (actors.length > MAX_ACTORS) actors.splice(0, actors.length - MAX_ACTORS);
  if (!raf) {
    lastTick = performance.now() - TICK;
    raf = requestAnimationFrame(frame);
  }
}

function frame(now: number) {
  // On fast screens, skip display frames until a tick is due (1ms of slack so 60Hz screens never skip one).
  if (now - lastTick < TICK - 1) {
    raf = requestAnimationFrame(frame);
    return;
  }
  // If the tab stalled, carry on from now instead of rushing to catch up.
  lastTick = now - lastTick > TICK * 3 ? now : lastTick + TICK;
  const ctx = canvas!.getContext("2d")!;
  const dpr = canvas!.width / innerWidth;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  actors = actors.filter((a) => {
    ctx.save();
    // One broken actor is dropped, not allowed to stop the loop (which would leave its last picture on screen).
    let alive = false;
    try {
      alive = a(ctx);
    } catch {
      /* drop it */
    }
    ctx.restore();
    return alive;
  });
  if (actors.length) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    hideCanvas();
  }
}

const originOf = (from?: Element | null) => {
  const r = from?.getBoundingClientRect();
  return { x: r ? r.left + r.width / 2 : innerWidth / 2, y: r ? r.top + r.height / 2 : innerHeight * 0.75 };
};

// ---------------------------------------------------------------- building blocks

/** A falling, spinning emoji or glyph. */
function sprite(text: string, x: number, y: number, vx: number, vy: number, o: { size?: number; gravity?: number; life?: number; color?: string; font?: string } = {}): Actor {
  let life = 0;
  const dt = PACE;
  let rot = rand(-0.3, 0.3);
  const vr = rand(-0.06, 0.06);
  const size = o.size ?? rand(22, 38);
  const max = o.life ?? 200;
  const img = o.font ? glyph(text, size, o.color, "ui-monospace, monospace", o.font) : glyph(text, size, o.color);
  return (ctx) => {
    life += dt;
    vy += (o.gravity ?? 0.32) * dt;
    vx *= 0.985 ** dt;
    vy *= 0.985 ** dt;
    x += vx * dt;
    y += vy * dt;
    rot += vr * dt;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.max(0, 1 - life / max);
    stamp(ctx, img);
    return life < max && y < innerHeight + 60;
  };
}

function paper(x: number, y: number, vx: number, vy: number, color: string): Actor {
  let life = 0;
  const dt = PACE;
  let rot = rand(0, Math.PI);
  const vr = rand(-0.2, 0.2);
  const w = rand(6, 12);
  const h = rand(8, 18);
  return (ctx) => {
    life += dt;
    vy += 0.32 * dt;
    vx *= 0.985 ** dt;
    vy *= 0.985 ** dt;
    x += vx * dt;
    y += vy * dt;
    rot += vr * dt;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(1, Math.cos(life * 0.15));
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    return life < 420 && y < innerHeight + 40;
  };
}

/** Full-screen flash that fades out. */
function flash(color: string, strength = 0.8, frames = 22): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    ctx.globalAlpha = strength * (1 - life / frames);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return life < frames;
  };
}

/** Expanding ring. */
function shockwave(x: number, y: number, color: string, o: { speed?: number; width?: number; frames?: number; delay?: number } = {}): Actor {
  let life = -(o.delay ?? 0);
  const dt = PACE;
  const frames = o.frames ?? 50;
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    const t = life / frames;
    const w = (o.width ?? 6) * (1 - t) + 1;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, (o.speed ?? 18) * life, 0, Math.PI * 2);
    ctx.globalAlpha = Math.max(0, 1 - t) * 0.25;
    ctx.lineWidth = w * 4;
    ctx.stroke();
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.lineWidth = w;
    ctx.stroke();
    return life < frames;
  };
}

/** Rotating light rays from a point (Eureka). */
function rays(x: number, y: number, color: string, frames = 70): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    const t = life / frames;
    ctx.translate(x, y);
    ctx.rotate(life * 0.02);
    ctx.globalAlpha = Math.sin(Math.PI * t) * 0.55;
    const len = Math.max(innerWidth, innerHeight);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, len * 0.6);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    for (let i = 0; i < 12; i++) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, -len * 0.08);
      ctx.lineTo(len, len * 0.08);
      ctx.closePath();
      ctx.fill();
    }
    return life < frames;
  };
}

/** Hyperspace streak shooting out from the middle of the screen. */
function streak(cx: number, cy: number, color: string): Actor {
  const a = rand(0, Math.PI * 2);
  let d = rand(10, 80);
  let v = rand(2, 5);
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    v *= 1.12 ** dt;
    d += v * dt;
    const x1 = cx + Math.cos(a) * d;
    const y1 = cy + Math.sin(a) * d;
    const x0 = cx + Math.cos(a) * Math.max(0, d - v * 3);
    const y0 = cy + Math.sin(a) * Math.max(0, d - v * 3);
    ctx.globalAlpha = Math.min(1, life / 8);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1 + d / 300;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    return d < Math.hypot(innerWidth, innerHeight);
  };
}

/** Emoji pulled into a spiral (inward for a black hole, outward for an orbit). */
function spiral(text: string, cx: number, cy: number, inward: boolean, delay: number): Actor {
  let a = rand(0, Math.PI * 2);
  let r = inward ? rand(Math.max(innerWidth, innerHeight) * 0.35, Math.max(innerWidth, innerHeight) * 0.6) : rand(20, 50);
  let life = -delay;
  const dt = PACE;
  const img = glyph(text, rand(24, 40));
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    a += (inward ? 0.04 + 6 / (r + 20) : 0.09) * dt;
    r = inward ? r * 0.955 ** dt : r + (life < 40 ? 1.5 : 9) * dt;
    const scale = inward ? Math.min(1, r / 160) : 1;
    ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.rotate(a);
    ctx.globalAlpha = inward ? Math.min(1, life / 10) : Math.max(0, 1 - life / 110);
    stamp(ctx, img, Math.max(0.15, scale));
    return inward ? r > 4 : life < 110;
  };
}

/** Darkness that swells around a point, then lets go (black hole). */
function vortex(cx: number, cy: number, frames = 120): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    const t = life / frames;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(innerWidth, innerHeight));
    g.addColorStop(0, "rgba(0,0,0,0.95)");
    g.addColorStop(0.08, "rgba(20,0,40,0.75)");
    g.addColorStop(0.5, "rgba(10,0,30,0.35)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = Math.sin(Math.PI * t);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    // accretion ring
    ctx.beginPath();
    ctx.ellipse(cx, cy, 70 * (1 - t * 0.6), 24 * (1 - t * 0.6), life * 0.03, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(168,85,247,0.3)";
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.strokeStyle = "rgba(180,120,255,0.85)";
    ctx.lineWidth = 3;
    ctx.stroke();
    return life < frames;
  };
}

/** Matrix-style code pouring down the screen. */
function codeRain(color: string, frames = 150): Actor[] {
  const glyphs = "01λΣπ∞√∫≈ΔΩアカサタナ".split("");
  const cols = Math.ceil(innerWidth / 22);
  const out: Actor[] = [];
  for (let c = 0; c < cols; c++) {
    if (Math.random() < 0.35) continue;
    let y = rand(-innerHeight * 0.8, 0);
    const speed = rand(6, 13);
    const x = c * 22 + 11;
    let life = 0;
    const dt = PACE;
    out.push((ctx) => {
      life += dt;
      y += speed * dt;
      const fade = Math.min(1, (frames - life) / 30);
      for (let k = 0; k < 14; k++) {
        const yy = y - k * 20;
        if (yy < -20 || yy > innerHeight + 20) continue;
        ctx.globalAlpha = Math.max(0, fade * (1 - k / 14));
        const img = glyph(pick(glyphs), 18, k === 0 ? "#eafff0" : color, "ui-monospace, monospace");
        const s = img.width / DPR();
        ctx.drawImage(img, x - s / 2, yy - s / 2, s, s);
      }
      return life < frames;
    });
  }
  return out;
}

/** Stars that appear one by one and get joined into a constellation. */
function constellation(cx: number, cy: number, frames = 140): Actor {
  const n = 7;
  const pts = Array.from({ length: n }, (_, i) => ({ x: cx + rand(-220, 220), y: cy + rand(-160, 60) - i * 4 }));
  pts.sort((a, b) => a.x - b.x);
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    const shown = Math.min(n, Math.floor(life / 9) + 1);
    const fade = Math.min(1, (frames - life) / 25);
    ctx.globalAlpha = fade;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, pts[i].x, pts[i].y);
    ctx.strokeStyle = "rgba(147,197,253,0.25)";
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = "rgba(190,220,255,0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let i = 0; i < shown; i++) {
      const tw = 5 + Math.sin(life * 0.3 + i) * 2;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, tw, 0, Math.PI * 2);
      ctx.fill();
    }
    return life < frames;
  };
}

/** Big gold word that pops in the middle of the screen. */
function banner(text: string, frames = 110): Actor {
  let life = 0;
  const dt = PACE;
  const size = Math.min(140, innerWidth / 6, (innerWidth * 0.95) / (text.length * 0.62));
  const dpr = DPR();
  const img = document.createElement("canvas");
  const w = Math.ceil(size * text.length * 0.75 + 120);
  const h = Math.ceil(size * 1.6 + 80);
  img.width = w * dpr;
  img.height = h * dpr;
  const b = img.getContext("2d")!;
  b.scale(dpr, dpr);
  b.translate(w / 2, h / 2);
  b.font = `900 ${size}px system-ui, sans-serif`;
  b.textAlign = "center";
  b.textBaseline = "middle";
  const g = b.createLinearGradient(0, -size / 2, 0, size / 2);
  g.addColorStop(0, "#fff8d6");
  g.addColorStop(0.5, "#ffd166");
  g.addColorStop(1, "#f59e0b");
  b.shadowColor = "rgba(255,190,0,0.9)";
  b.shadowBlur = 40;
  b.lineWidth = 8;
  b.strokeStyle = "#7a4a00";
  b.strokeText(text, 0, 0);
  b.fillStyle = g;
  b.fillText(text, 0, 0);
  return (ctx) => {
    life += dt;
    const t = life / frames;
    const pop = t < 0.15 ? 0.3 + (t / 0.15) * 0.9 : t < 0.25 ? 1.2 - ((t - 0.15) / 0.1) * 0.2 : 1;
    ctx.translate(innerWidth / 2, innerHeight * 0.38);
    ctx.scale(pop, pop);
    ctx.rotate(-0.06);
    ctx.globalAlpha = t > 0.8 ? (1 - t) / 0.2 : 1;
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    return life < frames;
  };
}

/** A jagged lightning bolt from the top of the screen down to a point, flickering. */
function bolt(x: number, y: number, o: { delay?: number; width?: number } = {}): Actor {
  let life = -(o.delay ?? 0);
  const dt = PACE;
  const startX = x + rand(-160, 160);
  const pts: { x: number; y: number }[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: startX + (x - startX) * t + (i && i < steps ? rand(-28, 28) : 0), y: -20 + (y + 20) * t });
  }
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    if (Math.floor(life) % 4 === 2) return life < 18; // flicker
    ctx.globalAlpha = Math.max(0, 1 - life / 18);
    ctx.lineJoin = "round";
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    const w = o.width ?? 4;
    for (const [lw, c] of [[w * 7, "rgba(96,165,250,0.12)"], [w * 3, "rgba(120,180,255,0.35)"], [w, "#e0f2ff"]] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    return life < 18;
  };
}

// ---------------------------------------------------------------- heist building blocks

/** Hold actors back for `frames` frames, so a sequence stays in step with the animation. */
const later = (frames: number, ...a: Actor[]): Actor[] =>
  a.map((act) => {
    let t = -frames;
    const dt = PACE;
    return (ctx) => ((t += dt) < 0 ? true : act(ctx));
  });

/** A soft puff of smoke that drifts and swells. */
function smoke(x: number, y: number, vx: number, vy: number, o: { r?: number; frames?: number; shade?: number } = {}): Actor {
  let life = 0;
  const dt = PACE;
  let r = o.r ?? rand(18, 34);
  const frames = o.frames ?? rand(70, 110);
  const shade = o.shade ?? rand(150, 210);
  return (ctx) => {
    life += dt;
    vx *= 0.94 ** dt;
    vy = vy * 0.94 ** dt - 0.03 * dt;
    x += vx * dt;
    y += vy * dt;
    r += 1.4 * dt;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${shade},${shade},${shade + 8},0.55)`);
    g.addColorStop(1, `rgba(${shade},${shade},${shade + 8},0)`);
    ctx.globalAlpha = Math.min(1, life / 6) * Math.max(0, 1 - life / frames);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    return life < frames;
  };
}

/** A combination dial that spins left, right, left, then clicks open. */
function dial(x: number, y: number, frames = 64): Actor {
  let life = 0;
  const dt = PACE;
  const R = 52;
  return (ctx) => {
    life += dt;
    const t = life / frames;
    // three turns that ease to a stop, alternating direction
    const turn = (k: number) => Math.min(1, Math.max(0, t * 3 - k));
    const ease = (v: number) => 1 - (1 - v) ** 3;
    const a = ease(turn(0)) * 4.2 - ease(turn(1)) * 2.9 + ease(turn(2)) * 1.6;
    const pop = life < 8 ? life / 8 : t > 0.88 ? 1 + (t - 0.88) * 3 : 1;
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    ctx.globalAlpha = t > 0.88 ? Math.max(0, 1 - (t - 0.88) / 0.12) : 1;
    const g = ctx.createRadialGradient(-12, -14, 4, 0, 0, R);
    g.addColorStop(0, "#f1f5f9");
    g.addColorStop(0.6, "#94a3b8");
    g.addColorStop(1, "#334155");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#1e293b";
    ctx.stroke();
    ctx.rotate(a);
    for (let i = 0; i < 40; i++) {
      ctx.rotate((Math.PI * 2) / 40);
      ctx.fillStyle = i % 5 ? "#475569" : "#0f172a";
      ctx.fillRect(-1, -R + 4, 2, i % 5 ? 7 : 12);
    }
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(-a);
    ctx.fillStyle = "#ef4444"; // the fixed notch at the top
    ctx.beginPath();
    ctx.moveTo(0, -R - 2);
    ctx.lineTo(-7, -R - 14);
    ctx.lineTo(7, -R - 14);
    ctx.fill();
    return life < frames;
  };
}

/** A security laser that sweeps across the whole screen at an angle. */
function laser(angle: number, from: number, to: number, o: { frames?: number; delay?: number; color?: string; at?: { x: number; y: number } } = {}): Actor {
  let life = -(o.delay ?? 0);
  const dt = PACE;
  const frames = o.frames ?? 70;
  const at = o.at ?? { x: innerWidth / 2, y: innerHeight / 2 };
  const len = Math.hypot(innerWidth, innerHeight);
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    const t = life / frames;
    if (life < 10 && Math.floor(life) % 3 === 1) return true; // flicker on
    const off = from + (to - from) * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    const cx = at.x + nx * off;
    const cy = at.y + ny * off;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    ctx.globalAlpha = t > 0.85 ? (1 - t) / 0.15 : 1;
    ctx.beginPath();
    ctx.moveTo(cx - dx, cy - dy);
    ctx.lineTo(cx + dx, cy + dy);
    for (const [w, c] of [[14, "rgba(255,0,40,0.12)"], [5, "rgba(255,40,60,0.45)"], [1.6, o.color ?? "#ffd0d6"]] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
    return life < frames;
  };
}

/** A four-point sparkle that twinkles once. */
function glint(x: number, y: number, o: { size?: number; delay?: number; color?: string } = {}): Actor {
  let life = -(o.delay ?? 0);
  const dt = PACE;
  const size = o.size ?? rand(8, 18);
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    const t = life / 30;
    const s = Math.sin(Math.PI * t) * size;
    ctx.translate(x, y);
    ctx.rotate(t * 1.2);
    ctx.fillStyle = o.color ?? "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(0, 0, s, 0);
    ctx.quadraticCurveTo(0, 0, 0, s);
    ctx.quadraticCurveTo(0, 0, -s, 0);
    ctx.quadraticCurveTo(0, 0, 0, -s);
    ctx.fill();
    return life < 30;
  };
}

/** Screen edges washing red, then blue, like a squad car parked outside. */
function siren(frames = 96, period = 12): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    const red = Math.floor(life / period) % 2 === 0;
    const k = (life % period) / period;
    const R = Math.max(innerWidth, innerHeight);
    const g = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, R * 0.25, innerWidth / 2, innerHeight / 2, R * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, red ? "rgba(255,20,40,0.85)" : "rgba(30,90,255,0.85)");
    ctx.globalAlpha = Math.sin(Math.PI * k) * Math.min(1, (frames - life) / 20);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return life < frames;
  };
}

/** A rotating light bar: two beams, red and blue, sweeping round a point. */
function beacon(x: number, y: number, frames = 96): Actor {
  let life = 0;
  const dt = PACE;
  const len = Math.hypot(innerWidth, innerHeight);
  return (ctx) => {
    life += dt;
    const fade = Math.min(1, life / 8, (frames - life) / 20);
    ctx.translate(x, y);
    ctx.rotate(life * 0.11);
    ctx.globalCompositeOperation = "lighter";
    for (const [rot, c] of [[0, "255,30,50"], [Math.PI, "40,110,255"]] as const) {
      ctx.rotate(rot);
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, `rgba(${c},0.75)`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.globalAlpha = fade * 0.6;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, -len * 0.16);
      ctx.lineTo(len, len * 0.16);
      ctx.closePath();
      ctx.fill();
    }
    return life < frames;
  };
}

/** A hot spark that streaks and falls (drill sparks, blasts). */
function spark(x: number, y: number, vx: number, vy: number, color = pick(["#fff7d6", "#ffd166", "#ff9a3c"])): Actor {
  let life = 0;
  const dt = PACE;
  const max = rand(22, 40);
  return (ctx) => {
    life += dt;
    vy += 0.35 * dt;
    const px = x;
    const py = y;
    x += vx * dt;
    y += vy * dt;
    ctx.globalAlpha = 1 - life / max;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px - vx * dt, py - vy * dt);
    ctx.lineTo(x, y);
    ctx.stroke();
    return life < max;
  };
}
const sparks = (o: { x: number; y: number }, n: number, speed = 12, up = false) =>
  Array.from({ length: n }, () => {
    const a = up ? -Math.PI / 2 + rand(-1.2, 1.2) : rand(0, Math.PI * 2);
    const v = rand(speed * 0.4, speed);
    return spark(o.x, o.y, Math.cos(a) * v, Math.sin(a) * v);
  });

/** A steel vault door: spins its wheel, then swings open off its hinge, glowing gold inside. */
function vaultDoor(x: number, y: number, frames = 90): Actor {
  let life = 0;
  const dt = PACE;
  const R = Math.min(110, innerWidth * 0.22);
  return (ctx) => {
    life += dt;
    const t = life / frames;
    const grow = Math.min(1, life / 10);
    const open = Math.max(0, Math.min(1, (life - 38) / 22)); // swings open after the blast
    ctx.translate(x, y);
    ctx.globalAlpha = t > 0.8 ? (1 - t) / 0.2 : 1;
    // the gold behind the door
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.1);
    glow.addColorStop(0, "rgba(255,248,214,1)");
    glow.addColorStop(0.5, "rgba(255,209,102,0.9)");
    glow.addColorStop(1, "rgba(245,165,36,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, R * grow * (0.95 + open * 0.3), 0, Math.PI * 2);
    ctx.fill();
    // the door itself, hinged on the left: it squashes toward the hinge as it opens
    ctx.translate(-R * grow, 0);
    ctx.scale(Math.max(0.02, 1 - open) * grow, grow);
    ctx.translate(R, 0);
    const steel = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
    steel.addColorStop(0, "#e2e8f0");
    steel.addColorStop(0.55, "#8492a6");
    steel.addColorStop(1, "#2b3442");
    ctx.fillStyle = steel;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = R * 0.08;
    ctx.strokeStyle = "#1f2733";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      // bolts around the rim
      const a = (i / 12) * Math.PI * 2;
      ctx.fillStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88, R * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
    // the wheel spins up hard, then stops dead
    ctx.rotate(life < 34 ? (life / 34) ** 2 * 9 : 9);
    ctx.strokeStyle = "#0f172a";
    ctx.lineCap = "round";
    ctx.lineWidth = R * 0.09;
    for (let i = 0; i < 3; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(-R * 0.5, 0);
      ctx.lineTo(R * 0.5, 0);
      ctx.stroke();
    }
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.12, 0, Math.PI * 2);
    ctx.fill();
    return life < frames;
  };
}

/** Lights out, except for a pool of light where `x, y` is. */
function blackout(x: number, y: number, frames = 170, hole = 110): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    const t = life / frames;
    const dark = Math.min(1, life / 10) * Math.min(1, (frames - life) / 30);
    const r = hole * (1 + Math.max(0, t - 0.4) * 6);
    const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.6);
    g.addColorStop(0, "rgba(0,0,8,0)");
    g.addColorStop(1, "rgba(0,0,8,0.88)");
    ctx.globalAlpha = dark;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return life < frames;
  };
}

/** A searchlight from off-screen that hunts around and lands on `x, y`. */
function searchlight(sx: number, x: number, y: number, frames = 120, seed = 0): Actor {
  let life = 0;
  const dt = PACE;
  const sy = -40;
  return (ctx) => {
    life += dt;
    const t = Math.min(1, life / 55);
    const wander = (1 - t) * (1 - t);
    const tx = x + Math.sin(life * 0.09 + seed) * innerWidth * 0.35 * wander;
    const ty = y + Math.cos(life * 0.07 + seed) * innerHeight * 0.2 * wander;
    const a = Math.atan2(ty - sy, tx - sx);
    const d = Math.hypot(tx - sx, ty - sy);
    ctx.translate(sx, sy);
    ctx.rotate(a);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, life / 10) * Math.min(1, (frames - life) / 20) * 0.55;
    const g = ctx.createLinearGradient(0, 0, d, 0);
    g.addColorStop(0, "rgba(255,255,240,0.1)");
    g.addColorStop(1, "rgba(255,250,220,0.7)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(d, -70);
    ctx.lineTo(d, 70);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(d, 0, 26, 70, 0, 0, Math.PI * 2);
    ctx.fill();
    return life < frames;
  };
}

const PRISM = ["#ff4d6d", "#ff9f1c", "#ffe66d", "#5cff9d", "#4cc9f0", "#7b61ff", "#f15bb5", "#ffffff"];

/** A flying shard of glass, catching the light in a rainbow color. */
function shard(x: number, y: number, vx: number, vy: number, color: string): Actor {
  let life = 0;
  const dt = PACE;
  let rot = rand(0, Math.PI * 2);
  const vr = rand(-0.3, 0.3);
  const s = rand(6, 16);
  return (ctx) => {
    life += dt;
    vy += 0.22 * dt;
    vx *= 0.98 ** dt;
    x += vx * dt;
    y += vy * dt;
    rot += vr * dt;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.max(0, 1 - life / 120) * (0.6 + 0.4 * Math.abs(Math.sin(life * 0.3)));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.6, s * 0.7);
    ctx.lineTo(-s * 0.5, s * 0.4);
    ctx.closePath();
    ctx.fill();
    return life < 120 && y < innerHeight + 30;
  };
}

/** Rainbow light splitting out of a point, like a cut diamond in a beam. */
function prismRays(x: number, y: number, frames = 90): Actor {
  let life = 0;
  const dt = PACE;
  const len = Math.hypot(innerWidth, innerHeight);
  return (ctx) => {
    life += dt;
    const t = life / frames;
    ctx.translate(x, y);
    ctx.rotate(-life * 0.012);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.sin(Math.PI * t) * 0.5;
    for (let i = 0; i < 16; i++) {
      ctx.rotate((Math.PI * 2) / 16);
      const g = ctx.createLinearGradient(0, 0, len * 0.7, 0);
      g.addColorStop(0, PRISM[i % PRISM.length]);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, -len * 0.05);
      ctx.lineTo(len, len * 0.05);
      ctx.closePath();
      ctx.fill();
    }
    return life < frames;
  };
}

// ---------------------------------------------------------------- the Primary Source set

const RAINBOW = ["#ff4d6d", "#ff9f1c", "#ffe66d", "#5cff9d", "#4cc9f0", "#b388ff"];

/** An offscreen drawing, made once and then copied every frame. */
const sheets = new Map<string, HTMLCanvasElement>();
function sheet(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const id = `${key}|${Math.round(w)}x${Math.round(h)}|${DPR()}`;
  const made = sheets.get(id);
  if (made) return made;
  const dpr = DPR();
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  const g = c.getContext("2d")!;
  g.scale(dpr, dpr);
  draw(g);
  if (sheets.size > 24) sheets.clear();
  sheets.set(id, c);
  return c;
}

/** A gold wax seal with a ragged edge, pressed with a quill. */
function sealImage(r: number) {
  const box = r * 2.8;
  return sheet("seal", box, box, (g) => {
    g.translate(box / 2, box / 2);
    g.shadowColor = "rgba(0,0,0,0.55)";
    g.shadowBlur = r * 0.3;
    g.shadowOffsetY = r * 0.12;
    const wax = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.15);
    wax.addColorStop(0, "#fff3b8");
    wax.addColorStop(0.45, "#e0a526");
    wax.addColorStop(1, "#7a4a08");
    g.fillStyle = wax;
    g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const k = r * (1 + Math.sin(a * 11) * 0.045 + Math.sin(a * 5 + 1) * 0.035);
      if (i) g.lineTo(Math.cos(a) * k, Math.sin(a) * k);
      else g.moveTo(k, 0);
    }
    g.fill();
    g.shadowColor = "transparent";
    g.strokeStyle = "rgba(90,50,0,0.65)";
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(255,240,180,0.8)";
    g.lineWidth = r * 0.025;
    g.beginPath();
    g.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.fillStyle = "rgba(110,62,0,0.75)";
      g.beginPath();
      g.arc(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, r * 0.035, 0, Math.PI * 2);
      g.fill();
    }
    g.font = `${r * 0.85}px serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("🖋️", 0, r * 0.04);
  });
}

/** The seal drops in from above, lands with a thud, holds, and fades. */
function stampSeal(x: number, y: number, o: { size?: number; frames?: number; drop?: number } = {}): Actor {
  let life = 0;
  const dt = PACE;
  const r = o.size ?? 44;
  const frames = o.frames ?? 70;
  const drop = o.drop ?? 3.2; // how much bigger it starts
  const img = sealImage(r);
  const w = img.width / DPR();
  return (ctx) => {
    life += dt;
    const fall = Math.min(1, life / 9);
    const scale = life < 9 ? drop - (drop - 1) * fall * fall : 1 + Math.max(0, 1 - (life - 9) / 8) * 0.12 * Math.sin((life - 9) * 1.2);
    ctx.translate(x, y);
    ctx.rotate(-0.18);
    ctx.globalAlpha = Math.max(0, Math.min(1, life / 5, (frames - life) / 14));
    ctx.drawImage(img, (-w * scale) / 2, (-w * scale) / 2, w * scale, w * scale);
    return life < frames;
  };
}

/** The room goes dim and warm, as if one candle lights the page. */
function candlelight(cx: number, cy: number, frames: number): Actor {
  let life = 0;
  const dt = PACE;
  const w = innerWidth;
  const h = innerHeight;
  const img = sheet(`candle${Math.round(cx)},${Math.round(cy)}`, w, h, (g) => {
    const light = g.createRadialGradient(cx, cy, 40, cx, cy, Math.max(w, h) * 0.75);
    light.addColorStop(0, "rgba(90,58,12,0.35)");
    light.addColorStop(0.45, "rgba(24,14,4,0.82)");
    light.addColorStop(1, "rgba(6,3,0,0.94)");
    g.fillStyle = light;
    g.fillRect(0, 0, w, h);
  });
  return (ctx) => {
    life += dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, life / 16, (frames - life) / 36)) * (0.95 + Math.sin(life * 0.35) * 0.05);
    ctx.drawImage(img, 0, 0, w, h);
    return life < frames;
  };
}

/** A parchment that unrolls between two rods, then writes itself in ink. */
function scroll(cx: number, cy: number, frames: number): Actor {
  let life = 0;
  const dt = PACE;
  const w = Math.min(340, innerWidth * 0.86);
  const h = Math.min(300, innerHeight * 0.36);
  const paperImg = sheet("paper", w, h, (g) => {
    const tan = g.createLinearGradient(0, 0, w, 0);
    tan.addColorStop(0, "#b8955a");
    tan.addColorStop(0.12, "#ead6a6");
    tan.addColorStop(0.5, "#f7ebc6");
    tan.addColorStop(0.88, "#e6d09c");
    tan.addColorStop(1, "#a9854b");
    g.fillStyle = tan;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(120,85,30,${rand(0.05, 0.2)})`;
      g.beginPath();
      g.arc(rand(0, w), rand(0, h), rand(0.5, 2.4), 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = "rgba(150,105,30,0.7)";
    g.lineWidth = 2;
    g.strokeRect(14, 12, w - 28, h - 24);
    g.lineWidth = 1;
    g.strokeRect(19, 17, w - 38, h - 34);
  });
  const words = sheet("words", w, h, (g) => {
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#3a2408";
    const size = Math.min(34, w * 0.105);
    g.font = `italic 900 ${size}px Georgia, "Times New Roman", serif`;
    g.fillText("Primary Source", w / 2, h * 0.24);
    g.strokeStyle = "rgba(58,36,8,0.55)";
    g.lineWidth = 1.6;
    // "handwriting": ragged ink lines
    for (let i = 0; i < 5; i++) {
      const yy = h * 0.4 + i * h * 0.075;
      g.beginPath();
      for (let xx = 34; xx < w - 34 - (i === 4 ? w * 0.3 : 0); xx += 4) g.lineTo(xx, yy + Math.sin(xx * 0.9 + i * 7) * 2.2 + rand(-1.2, 1.2));
      g.stroke();
    }
  });
  const rod = (ctx: CanvasRenderingContext2D, y: number) => {
    const wood = ctx.createLinearGradient(0, y - 11, 0, y + 11);
    wood.addColorStop(0, "#f3cf7a");
    wood.addColorStop(0.5, "#8a5a17");
    wood.addColorStop(1, "#3f2606");
    ctx.fillStyle = wood;
    ctx.fillRect(cx - w / 2 - 16, y - 11, w + 32, 22);
    ctx.fillStyle = "#ffd166";
    for (const x of [cx - w / 2 - 20, cx + w / 2 + 20]) {
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  return (ctx) => {
    life += dt;
    const open = 1 - (1 - Math.min(1, life / 40)) ** 3;
    const shown = Math.max(6, h * open);
    const written = Math.max(0, Math.min(1, (life - 40) / 70));
    const shake = life > 127 && life < 142 ? rand(-5, 5) : 0;
    ctx.globalAlpha = Math.max(0, Math.min(1, life / 8, (frames - life) / 30));
    ctx.translate(shake, shake);
    const top = cy - shown / 2;
    ctx.drawImage(paperImg, 0, ((h - shown) / 2) * DPR(), paperImg.width, shown * DPR(), cx - w / 2, top, w, shown);
    if (written > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - w / 2, cy - h / 2, w, h * 0.33 + h * 0.67 * written);
      ctx.clip();
      ctx.globalAlpha *= Math.min(1, written * 3);
      ctx.drawImage(words, cx - w / 2, cy - h / 2, w, h);
      ctx.restore();
    }
    rod(ctx, top);
    rod(ctx, top + shown);
    return life < frames;
  };
}

/** A fleck of gold dust drifting up through the candlelight. */
function mote(): Actor {
  let life = -rand(0, 90);
  const dt = PACE;
  let x = rand(0, innerWidth);
  let y = rand(innerHeight * 0.3, innerHeight);
  const r = rand(1, 2.8);
  return (ctx) => {
    life += dt;
    if (life < 0) return true;
    y -= 0.7 * dt;
    x += Math.sin(life * 0.05) * 0.5 * dt;
    ctx.globalAlpha = Math.max(0, Math.sin((Math.PI * life) / 190));
    ctx.fillStyle = "#ffe29a";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    return life < 190;
  };
}

/** Where the answer is on screen (or a box of that size around the point, when there's no element). */
function boxOf(el: Element | null | undefined, o: { x: number; y: number }) {
  const r = el?.getBoundingClientRect();
  return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: o.x - 160, y: o.y - 28, w: 320, h: 56 };
}

/** A point of light that runs round a box, leaving a gold edge that stays glowing until the end. */
function tracer(b: { x: number; y: number; w: number; h: number }, lap: number, frames: number): Actor {
  let life = 0;
  const dt = PACE;
  const total = 2 * (b.w + b.h);
  const at = (d: number): [number, number] => {
    d = ((d % total) + total) % total;
    if (d < b.w) return [b.x + d, b.y];
    if ((d -= b.w) < b.h) return [b.x + b.w, b.y + d];
    if ((d -= b.h) < b.w) return [b.x + b.w - d, b.y + b.h];
    return [b.x, b.y + b.h - (d - b.w)];
  };
  return (ctx) => {
    life += dt;
    const done = Math.min(1, life / lap) * total;
    ctx.globalAlpha = Math.max(0, Math.min(1, (frames - life) / 16));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(...at(0));
    for (let d = 8; d < done; d += 8) ctx.lineTo(...at(d));
    ctx.lineTo(...at(done - 0.01));
    for (const [w, c] of [[14, "rgba(255,190,40,0.18)"], [6, "rgba(255,209,102,0.55)"], [2, "#fff6cf"]] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
    if (life < lap) {
      const [x, y] = at(done - 0.01);
      ctx.fillStyle = "#fff";
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(x + 14, y - 16);
      stamp(ctx, glyph("🖋️", 30));
    }
    return life < frames;
  };
}

/** The room drops away for a moment so the seal owns the screen. */
function dim(frames: number): Actor {
  let life = 0;
  const dt = PACE;
  return (ctx) => {
    life += dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, life / 8, (frames - life) / 24)) * 0.66;
    ctx.fillStyle = "#0c0601";
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return life < frames;
  };
}

/** Shake the page itself on impact. */
function jolt(frames: number): Actor {
  let done = false;
  return () => {
    if (!done) (document.getElementById("root") ?? document.body).animate([{ translate: "0 0" }, { translate: "-7px 5px" }, { translate: "6px -4px" }, { translate: "-4px -2px" }, { translate: "3px 2px" }, { translate: "0 0" }], { duration: frames * TICK });
    done = true;
    return false;
  };
}

/** A splash of gold and black ink thrown out by the seal. */
function ink(x: number, y: number): Actor {
  let life = 0;
  const dt = PACE;
  const a = rand(0, Math.PI * 2);
  let v = rand(5, 19);
  const r = rand(2, 7);
  const color = pick(["#ffd166", "#ffe9a8", "#f5a524", "#1a0f02"]);
  let px = x;
  let py = y;
  let vy = 0;
  const max = rand(36, 64);
  return (ctx) => {
    life += dt;
    v *= 0.9 ** dt;
    vy += 0.22 * dt;
    px += Math.cos(a) * v * dt;
    py += (Math.sin(a) * v + vy) * dt;
    ctx.globalAlpha = Math.max(0, 1 - life / max);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, r * (1 - (life / max) * 0.5), 0, Math.PI * 2);
    ctx.fill();
    return life < max;
  };
}

/** "VERIFIED" comes down like a rubber stamp, in gold. */
function verified(x: number, y: number, frames: number): Actor {
  let life = 0;
  const dt = PACE;
  const w = Math.min(300, innerWidth * 0.8);
  const h = w * 0.3;
  const img = sheet("verified", w + 40, h + 40, (g) => {
    g.translate(20, 20);
    g.shadowColor = "rgba(255,180,0,0.85)";
    g.shadowBlur = 16;
    g.fillStyle = "rgba(35,18,0,0.88)";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#ffd166";
    g.lineWidth = 4;
    g.strokeRect(3, 3, w - 6, h - 6);
    g.lineWidth = 1.5;
    g.strokeRect(10, 10, w - 20, h - 20);
    const gold = g.createLinearGradient(0, h * 0.2, 0, h * 0.8);
    gold.addColorStop(0, "#fff8d6");
    gold.addColorStop(0.5, "#ffd166");
    gold.addColorStop(1, "#d98a0b");
    g.fillStyle = gold;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${h * 0.46}px Georgia, "Times New Roman", serif`;
    g.fillText("✦ VERIFIED ✦", w / 2, h / 2 + 2, w - 34);
  });
  return (ctx) => {
    life += dt;
    const scale = life < 8 ? 2.6 - 1.6 * (life / 8) ** 2 : 1;
    ctx.translate(x, y);
    ctx.rotate(-0.09);
    ctx.scale(scale, scale);
    ctx.globalAlpha = Math.max(0, Math.min(1, life / 5, (frames - life) / 14));
    ctx.drawImage(img, -(w + 40) / 2, -(h + 40) / 2, w + 40, h + 40);
    return life < frames;
  };
}

// ---------------------------------------------------------------- composed effects

type Pattern = "fountain" | "ring" | "rain";

function sprays(emojis: string[], o: { x: number; y: number }, count: number, pattern: Pattern, extra: Parameters<typeof sprite>[5] = {}): Actor[] {
  return Array.from({ length: count }, (_, i) => {
    const t = emojis[i % emojis.length];
    if (pattern === "ring") {
      const a = (i / count) * Math.PI * 2 + rand(0, 0.3);
      const v = rand(7, 15);
      return sprite(t, o.x, o.y, Math.cos(a) * v, Math.sin(a) * v, extra);
    }
    if (pattern === "rain") return sprite(t, rand(0, innerWidth), rand(-innerHeight * 0.5, -40), 0, rand(1, 4), extra);
    const a = -Math.PI / 2 + rand(-0.95, 0.95);
    const v = rand(8, 17);
    return sprite(t, o.x + rand(-20, 20), o.y, Math.cos(a) * v, Math.sin(a) * v, extra);
  });
}

/** Win effect from `from` (e.g. the answer you got right). Kept for any caller that wants plain emoji. */
export function emojiBurst(emojis: string[], from?: Element | null, intensity = 1, pattern: Pattern = "fountain") {
  if (!emojis.length) return;
  add(...sprays(emojis, originOf(from), Math.round((pattern === "rain" ? 40 : 26) * intensity), pattern));
}

const confetti = (intensity: number, gold: boolean): Actor[] =>
  Array.from({ length: Math.round(140 * intensity) }, (_, i) => {
    const left = i % 2 === 0;
    const color = pick(gold ? GOLD : COLORS);
    return gold
      ? paper(rand(0, innerWidth), rand(-innerHeight * 0.6, -20), rand(-1, 1), rand(1, 4), color)
      : paper((left ? 0.1 : 0.9) * innerWidth, innerHeight * 0.75, (left ? 1 : -1) * rand(3, 12), -rand(9, 21), color);
  });

export function burst(intensity = 1, gold = false) {
  add(...confetti(intensity, gold));
}

/** Runs `fn` once, on the frame it's reached (pair with `later` to time it with the animation). */
const cue = (fn: () => void): Actor => () => (fn(), false);

/** Custom win effects; anything not listed uses the default for its rarity. */
const CUSTOM: Record<string, (o: { x: number; y: number }, s: number, el?: Element | null) => void> = {
  // Plays after every right answer: about two seconds. The frame is gilded, the great seal slams down, the page is VERIFIED.
  "fx-sealed": (o, s, el) => {
    const box = boxOf(el, o);
    const k = Math.min(1.2, s);
    const hit = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    add(
      dim(96),
      tracer(box, 14, 110),
      stampSeal(hit.x, hit.y, { size: Math.min(80, innerWidth * 0.2) * k, frames: 58, drop: 1.9 }),
      ...later(
        9,
        flash("#fff6d5", 0.6, 16),
        jolt(14),
        rays(hit.x, hit.y, "rgba(255,225,150,0.9)", 80),
        ...[RAINBOW[0], RAINBOW[2], RAINBOW[4]].map((c, i) => shockwave(hit.x, hit.y, c, { width: 6, speed: 10 + i * 3, frames: 32, delay: i * 3 })),
        ...Array.from({ length: Math.round(28 * k) }, () => ink(hit.x, hit.y)),
        ...Array.from({ length: 12 }, (_, i) => spiral(i % 3 ? "📜" : "✨", hit.x, hit.y, false, i * 2)),
        ...Array.from({ length: 14 }, (_, i) => glint(hit.x + rand(-170, 170), hit.y + rand(-140, 140), { size: rand(10, 22), delay: i * 3, color: "#fff1b8" })),
      ),
      ...later(20, verified(hit.x, Math.max(70, hit.y - Math.min(118, innerHeight * 0.14)), 76)),
    );
  },
  // The big one: candlelight, a scroll that unrolls and writes itself, the seal, then the archive goes wild.
  "fx-primary-source": (_, s) => {
    const cx = innerWidth / 2;
    const cy = innerHeight * 0.4;
    const mid = { x: cx, y: cy };
    add(
      candlelight(cx, cy, 300),
      scroll(cx, cy, 300),
      ...Array.from({ length: 26 }, () => mote()),
      ...later(118, stampSeal(cx, cy + Math.min(96, innerHeight * 0.11), { size: 52, frames: 172 })),
      ...later(
        128,
        flash("#fff1c9", 0.5, 20),
        prismRays(cx, cy, 130),
        ...RAINBOW.map((c, i) => shockwave(cx, cy, c, { width: 5, speed: 9 + i * 1.5, frames: 46, delay: i * 3 })),
        ...sprays(["📜", "🖋️", "📜", "✨"], mid, Math.round(34 * s), "ring", { size: 30, life: 150 }),
      ),
      ...later(150, ...confetti(1.1 * s, true)),
      ...later(168, ...sprays(["📜"], mid, Math.round(30 * s), "rain", { size: 28 })),
    );
  },
  "fx-mathwiz": (o, s) => add(...sprays(["∑", "π", "√", "∞", "∫", "÷", "Δ"], o, Math.round(28 * s), "fountain", { color: "#93c5fd", size: rand(26, 40) })),
  "fx-eureka": (o, s) => add(rays(o.x, o.y, "rgba(255,240,160,0.9)"), flash("#fff8d6", 0.35, 14), ...sprays(["💡", "✨", "💡"], o, Math.round(22 * s), "ring")),
  "fx-code-rain": () => add(...codeRain("#22c55e")),
  "fx-orbit": (o, s) => add(...Array.from({ length: Math.round(14 * s) }, (_, i) => spiral(pick(["🪐", "🌍", "🌙", "☀️", "⭐"]), o.x, o.y, false, i * 2))),
  "fx-warp": (o, s) => add(...Array.from({ length: Math.round(120 * s) }, () => streak(innerWidth / 2, innerHeight / 2, pick(["#ffffff", "#bae6fd", "#c4b5fd"]))), sprite("🚀", o.x, o.y, 0, -14, { gravity: -0.4, size: 56, life: 70 })),
  "fx-constellation": (o) => add(constellation(o.x, o.y), ...sprays(["⭐", "✨"], o, 10, "ring", { size: 18, life: 120, gravity: 0.05 })),
  "fx-black-hole": (o, s) => add(vortex(o.x, o.y), ...Array.from({ length: Math.round(26 * s) }, (_, i) => spiral(pick(["⭐", "🪐", "🌍", "☄️", "✨", "🌙"]), o.x, o.y, true, i * 2)), shockwave(o.x, o.y, "#c084fc", { delay: 100, speed: 22 })),
};

/** Answer effects, big version: you got it right. */
Object.assign(CUSTOM, {
  "fx-lightning": (o: { x: number; y: number }, s: number) => {
    add(flash("#dbeafe", 0.7, 16), ...Array.from({ length: 4 }, (_, i) => bolt(o.x + rand(-60, 60), o.y, { delay: i * 5, width: 5 })));
    add(shockwave(o.x, o.y, "#93c5fd", { width: 8, speed: 20, delay: 6 }), ...sprays(["⚡", "🌩️", "✨"], o, Math.round(36 * s), "ring"));
  },
  "fx-kaboom": (o: { x: number; y: number }, s: number) => {
    add(flash("#ff7a1a", 0.5, 18), shockwave(o.x, o.y, "#ffb020", { width: 12, speed: 24 }), shockwave(o.x, o.y, "#ff3d00", { delay: 6, speed: 16 }));
    add(...sprays(["💥", "🔥", "💣", "✨"], o, Math.round(55 * s), "ring"));
    add(...later(7, ...confetti(1 * s, false)));
  },
  "fx-golden": (o: { x: number; y: number }, s: number, el?: Element | null) => {
    el?.setAttribute("data-fx", "golden-win");
    add(shockwave(o.x, o.y, "#ffd166", { width: 10, speed: 20 }), banner("BRILLIANT!"), ...sprays(["🪙", "💰", "🏆", "✨"], o, Math.round(50 * s), "rain"));
    add(...later(12, ...confetti(1.6 * s, true)));
  },
  "fx-cannon": (o: { x: number; y: number }, s: number) => {
    burst(2.6 * s);
    add(...sprays(["🎉", "🎊", "🥳"], o, Math.round(30 * s), "ring"));
  },
});

/** Midnight Heist Case and Cheat Code Case win effects. */
Object.assign(CUSTOM, {
  "fx-smoke-bomb": (o: { x: number; y: number }, s: number) => {
    add(flash("#e2e8f0", 0.25, 10), ...Array.from({ length: Math.round(22 * s) }, () => {
      const a = rand(0, Math.PI * 2);
      const v = rand(2, 9);
      return smoke(o.x, o.y, Math.cos(a) * v, Math.sin(a) * v * 0.7);
    }));
    add(...later(18, sprite("🥷", o.x, o.y, rand(-3, 3), -13, { size: 48, life: 70 })), ...later(10, ...sprays(["💨"], o, Math.round(10 * s), "ring", { size: 30, life: 60, gravity: 0 })));
  },
  "fx-safecracker": (o: { x: number; y: number }, s: number) => {
    add(dial(o.x, o.y));
    add(...later(56, shockwave(o.x, o.y, "#facc15", { width: 8, speed: 16 }), sprite("🔓", o.x, o.y, 0, -9, { size: 64, gravity: 0.15, life: 80 }), ...sprays(["🗝️", "🪙", "💵"], o, Math.round(24 * s), "fountain")));
  },
  "fx-laser-grid": (o: { x: number; y: number }, s: number) => {
    const D = Math.hypot(innerWidth, innerHeight) / 2;
    add(...[0, Math.PI / 2, Math.PI / 4, -Math.PI / 4, Math.PI / 6, -Math.PI / 3].map((a, i) => laser(a, i % 2 ? -D : D, i % 2 ? D * 0.6 : -D * 0.6, { delay: i * 6, frames: 75 })));
    add(...later(78, flash("#ff1f3d", 0.3, 14), shockwave(o.x, o.y, "#ff3b5c", { width: 6, speed: 18 }), ...sprays(["🔴", "🚨", "✨"], o, Math.round(26 * s), "ring")));
  },
  "fx-hot-ice": (o: { x: number; y: number }, s: number) => {
    add(shockwave(o.x, o.y, "#e0f2fe", { width: 6, speed: 16 }), ...sprays(["💎", "💎", "💍"], o, Math.round(40 * s), "rain"));
    add(...Array.from({ length: Math.round(40 * s) }, () => glint(rand(0, innerWidth), rand(0, innerHeight), { delay: Math.floor(rand(0, 150)) })));
  },
  "fx-pixel-burst": (o: { x: number; y: number }, s: number) => {
    const colors = ["#ff004d", "#ffa300", "#ffec27", "#00e436", "#29adff", "#ff77a8"];
    add(...Array.from({ length: Math.round(90 * s) }, () => {
      const a = rand(0, Math.PI * 2);
      const v = rand(4, 14);
      let x = o.x, y = o.y, vx = Math.cos(a) * v, vy = Math.sin(a) * v - 4, life = 0;
      const dt = PACE;
      const c = pick(colors);
      const px = pick([6, 8, 10]);
      return (ctx: CanvasRenderingContext2D) => {
        life += dt;
        vy += 0.3 * dt;
        x += vx * dt;
        y += vy * dt;
        // snapped to an 8px grid, so it moves like an old game
        ctx.globalAlpha = life > 70 ? Math.max(0, 1 - (life - 70) / 20) : 1;
        ctx.fillStyle = c;
        ctx.fillRect(Math.round(x / 8) * 8, Math.round(y / 8) * 8, px, px);
        return life < 90 && y < innerHeight + 20;
      };
    }), sprite("👾", o.x, o.y, 0, -12, { size: 52, life: 80 }));
  },
});

/** Heist win effects (red and gold). */
Object.assign(CUSTOM, {
  "fx-alarm": (o: { x: number; y: number }, s: number) => {
    add(siren(110), beacon(o.x, o.y, 100), shockwave(o.x, o.y, "#ff2d4a", { width: 9, speed: 20 }), shockwave(o.x, o.y, "#3b82f6", { width: 9, speed: 20, delay: 8 }));
    add(...sprays(["🚨", "🚔", "🚨", "💸"], o, Math.round(40 * s), "ring"));
    add(...later(20, ...Array.from({ length: Math.round(80 * s) }, () => paper(rand(0, innerWidth), rand(-innerHeight * 0.5, -20), rand(-1, 1), rand(1, 4), pick(["#ff2d4a", "#3b82f6", "#ffffff"])))));
  },
  "fx-vault-buster": (o: { x: number; y: number }, s: number) => {
    add(vaultDoor(o.x, o.y), sprite("🧨", o.x + 60, o.y - 70, -2, -2, { size: 40, gravity: 0.1, life: 34 }));
    add(...later(34, flash("#ffb020", 0.65, 18), shockwave(o.x, o.y, "#ffd166", { width: 14, speed: 26 }), shockwave(o.x, o.y, "#ff6a00", { width: 8, speed: 16, delay: 5 }), ...sparks(o, Math.round(50 * s), 18)));
    add(...later(42, ...sprays(["💵", "🪙", "💰", "💵", "🪙"], o, Math.round(70 * s), "ring")));
    add(...later(60, ...confetti(1.2 * s, true)));
  },
  "fx-big-score": (o: { x: number; y: number }, s: number, el?: Element | null) => {
    // Lights out. Searchlights hunt for the answer, find it, and the diamond on it splits the light into a rainbow.
    add(blackout(o.x, o.y, 190), searchlight(-60, o.x, o.y, 80, 0), searchlight(innerWidth + 60, o.x, o.y, 80, 2), searchlight(innerWidth / 2, o.x, o.y, 80, 4));
    add(...later(52, sprite("💎", o.x, o.y - 10, 0, -2, { size: 90, gravity: 0.08, life: 26 })));
    add(...later(78, cue(() => el?.setAttribute("data-fx", "heist-win"))));
    add(
      ...later(
        78,
        flash("#ffffff", 0.9, 20),
        prismRays(o.x, o.y, 120),
        shockwave(o.x, o.y, "#ffffff", { width: 12, speed: 24 }),
        ...PRISM.map((c, i) => shockwave(o.x, o.y, c, { width: 4, speed: 14 + i * 1.5, delay: i * 2 })),
        ...Array.from({ length: Math.round(80 * s) }, () => {
          const a = rand(0, Math.PI * 2);
          const v = rand(5, 17);
          return shard(o.x, o.y, Math.cos(a) * v, Math.sin(a) * v - 3, pick(PRISM));
        }),
        banner("BIG SCORE!", 130),
      ),
    );
    add(...later(96, ...sprays(["💎", "👑", "💰", "🪙", "💍"], o, Math.round(60 * s), "rain"), ...Array.from({ length: 30 }, () => glint(rand(0, innerWidth), rand(0, innerHeight), { delay: Math.floor(rand(0, 120)), size: rand(10, 22) }))));
    add(...later(100, ...confetti(1.8 * s, true)));
  },
});

/** A rocket that climbs from the bottom of the screen and bursts into a ring of colored sparks. */
function rocket(tx: number, ty: number, color: string, delay: number): Actor[] {
  const sx = tx + rand(-80, 80);
  const climb = 34;
  let life = -delay;
  const dt = PACE;
  const trail: Actor = (ctx) => {
    life += dt;
    if (life < 0) return true;
    const t = Math.min(1, life / climb);
    const e = 1 - (1 - t) ** 2;
    const x = sx + (tx - sx) * e;
    const y = innerHeight + 20 + (ty - innerHeight - 20) * e;
    ctx.strokeStyle = "#fff4d6";
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - (tx - sx) * 0.04, y + 26);
    ctx.stroke();
    return life < climb;
  };
  const pop = later(
    delay + climb,
    flash(color, 0.12, 10),
    ...Array.from({ length: 46 }, (_, i) => {
      const a = (i / 46) * Math.PI * 2;
      const v = rand(5, 9);
      return spark(tx, ty, Math.cos(a) * v, Math.sin(a) * v, i % 5 ? color : "#ffffff");
    }),
    ...Array.from({ length: 6 }, () => glint(tx + rand(-120, 120), ty + rand(-90, 120), { delay: Math.floor(rand(10, 40)), color })),
  );
  return [trail, ...pop];
}

Object.assign(CUSTOM, {
  "fx-fireworks": (o: { x: number; y: number }, s: number) => {
    const n = Math.round(5 * s);
    add(...Array.from({ length: n }, (_, i) => rocket(rand(innerWidth * 0.15, innerWidth * 0.85), rand(innerHeight * 0.12, innerHeight * 0.45), pick(["#ff4d6d", "#ffd166", "#4cc9f0", "#5cff9d", "#c084fc", "#ff9f1c"]), i * 14)).flat());
    add(...sprays(["🎆", "🎇", "✨"], o, Math.round(16 * s), "fountain"), ...later(n * 14 + 30, ...confetti(1 * s, true)));
  },
  "fx-champagne": (o: { x: number; y: number }, s: number) => {
    // pop: the cork flies, then the foam sprays up and rains back down in gold
    add(sprite("🍾", o.x, o.y, 0, -6, { size: 60, gravity: 0.12, life: 70 }), shockwave(o.x, o.y, "#fff1b8", { width: 6, speed: 14, delay: 10 }));
    add(...later(10, sprite("🟤", o.x + 6, o.y - 30, rand(-3, 3), -18, { size: 18, life: 90 }), ...Array.from({ length: Math.round(90 * s) }, () => {
      const a = -Math.PI / 2 + rand(-0.45, 0.45);
      const v = rand(9, 19);
      return spark(o.x, o.y - 20, Math.cos(a) * v, Math.sin(a) * v, pick(["#fffbe6", "#fff1b8", "#ffe08a", "#ffffff"]));
    })));
    add(...later(30, ...sprays(["🥂", "🍾", "✨", "🏆", "💛"], o, Math.round(50 * s), "rain"), ...confetti(1.6 * s, true)));
  },
});

/** Answer effects, small version: plays the moment you click (before you know if you're right). */
export function playLockEffect(id: string | null | undefined, from?: Element | null) {
  if (!id || !COSMETIC_BY_ID.get(id)?.answerFx) return;
  // The click version only slows a little: the answer reveal is coming right behind it.
  paced(Math.max(0.8, paceOf(id)), () => lockEffect(id, from));
}

function lockEffect(id: string, from?: Element | null) {
  const o = originOf(from);
  switch (id) {
    case "fx-lightning":
      return add(bolt(o.x, o.y, { width: 3 }), flash("#dbeafe", 0.18, 10), ...sprays(["⚡"], o, 8, "ring", { size: 22, life: 60 }));
    case "fx-sealed": {
      // a quill of light runs round the answer you picked, then the wax touches it
      const box = boxOf(from, o);
      return add(tracer(box, 26, 62), ...later(24, stampSeal(box.x + box.w - 30, box.y + box.h / 2, { size: 22, frames: 38 }), ...sprays(["✨"], { x: box.x + box.w - 30, y: box.y + box.h / 2 }, 8, "ring", { size: 16, life: 40, gravity: 0.1 })));
    }
    case "fx-kaboom":
      return add(shockwave(o.x, o.y, "#ff9a3c", { width: 5, speed: 10, frames: 30 }), ...sprays(["💥", "🔥"], o, 10, "ring", { size: 24, life: 60 }));
    case "fx-golden":
      from?.setAttribute("data-fx", "golden-lock");
      return add(...sprays(["✨", "🪙"], o, 12, "ring", { size: 20, life: 70, gravity: 0.1 }));
    case "fx-cannon":
      return add(...Array.from({ length: 40 }, () => paper(o.x, o.y, rand(-6, 6), -rand(6, 13), pick(COLORS))));
    case "fx-laser-grid":
      // two security lasers cross over the answer you picked
      from?.setAttribute("data-fx", "laser-lock");
      return add(laser(0.35, -40, 40, { frames: 45, at: o }), laser(-0.35, 40, -40, { frames: 45, delay: 4, at: o }));
    default:
      if (FX_EMOJI[id]) add(...sprays(FX_EMOJI[id], o, 10, "ring", { size: 22, life: 60 }));
  }
}

/** Play a win effect by id: custom ones have their own show; the rest go by rarity. */
/** Runs `then` once nothing is drawing any more (giving up on waiting after 15s). Returns a cancel. */
export function afterEffects(then: () => void, minMs: number): () => void {
  const giveUp = Date.now() + 15_000;
  let t = setTimeout(function check() {
    if (actors.length && Date.now() < giveUp) t = setTimeout(check, 250);
    else then();
  }, minMs);
  return () => clearTimeout(t);
}

export function playWinEffect(id: string, from?: Element | null, scale = 1) {
  paced(paceOf(id), () => winEffect(id, from, scale));
}

function winEffect(id: string, from?: Element | null, scale = 1) {
  const o = originOf(from);
  if (CUSTOM[id]) return CUSTOM[id](o, scale, from);
  const emojis = FX_EMOJI[id];
  if (!emojis) return;
  switch (COSMETIC_BY_ID.get(id)?.rarity) {
    case "purple":
      return add(...sprays(emojis, o, Math.round(28 * scale), "ring"));
    case "pink":
      return add(...sprays(emojis, o, Math.round(42 * scale), "rain"));
    case "red":
      return add(...sprays(emojis, o, Math.round(55 * scale), "ring"), ...later(9, ...confetti(1 * scale, false)));
    case "gold":
      return add(...sprays(emojis, o, Math.round(70 * scale), "rain"), ...later(9, ...confetti(1.6 * scale, true)));
    default:
      return add(...sprays(emojis, o, Math.round(26 * scale), "fountain"));
  }
}
