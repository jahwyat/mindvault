// Game rules shared by client (display) and server (authority).

export interface Rung {
  prize: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  timeLimitMs: number;
}

export const LADDER: readonly Rung[] = [
  { prize: 500, difficulty: 1, timeLimitMs: 15_000 },
  { prize: 1_000, difficulty: 1, timeLimitMs: 15_000 },
  { prize: 2_500, difficulty: 1, timeLimitMs: 15_000 },
  { prize: 5_000, difficulty: 2, timeLimitMs: 15_000 },
  { prize: 10_000, difficulty: 2, timeLimitMs: 20_000 },
  { prize: 25_000, difficulty: 2, timeLimitMs: 20_000 },
  { prize: 50_000, difficulty: 3, timeLimitMs: 20_000 },
  { prize: 100_000, difficulty: 3, timeLimitMs: 20_000 },
  { prize: 250_000, difficulty: 4, timeLimitMs: 20_000 },
  { prize: 500_000, difficulty: 4, timeLimitMs: 25_000 },
  { prize: 1_000_000, difficulty: 5, timeLimitMs: 30_000 },
];

/** Kept small on purpose: the ladder is the prize, the speed bonus is a garnish. */
export const SPEED_BONUS_RATE = 0.02;
/** Answers inside this window earn the full speed bonus. */
export const SPEED_FULL_WINDOW_MS = 2_000;
/** Network/render allowance before an answer counts as late. */
export const LATE_GRACE_MS = 750;

export type SpeedTier = "lightning" | "quick" | null;

export function speedFactor(elapsedMs: number, limitMs: number): number {
  if (elapsedMs <= SPEED_FULL_WINDOW_MS) return 1;
  const span = limitMs - SPEED_FULL_WINDOW_MS;
  return Math.max(0, Math.min(1, 1 - (elapsedMs - SPEED_FULL_WINDOW_MS) / span));
}

export function speedBonus(rungIndex: number, elapsedMs: number): { amount: number; tier: SpeedTier } {
  const rung = LADDER[rungIndex];
  const f = speedFactor(elapsedMs, rung.timeLimitMs);
  // Round to a "clean" number so the popup reads nicely.
  const raw = rung.prize * SPEED_BONUS_RATE * f;
  const step = raw >= 10_000 ? 500 : raw >= 1_000 ? 50 : 5;
  const amount = Math.round(raw / step) * step;
  const tier: SpeedTier = f >= 0.8 ? "lightning" : f >= 0.5 ? "quick" : null;
  return { amount, tier };
}

export function ladderValue(cleared: number): number {
  return cleared > 0 ? LADDER[cleared - 1].prize : 0;
}

/**
 * Reading time before the answers appear and the clock starts: 1s for a short question, up to 3s for a
 * long one. Server and client both use this, so it never eats into the answer time.
 */
export function readTimeMs(text: string): number {
  return Math.round(Math.min(3000, Math.max(1000, 600 + text.length * 22)));
}

/** The pause between locking in and the reveal: 1.6s at $500, stretching to 3.2s at $500K (the final has its own). */
export function suspenseMs(rungIndex: number): number {
  return Math.round(1600 + (1600 * rungIndex) / (LADDER.length - 2));
}

export function formatMoney(n: number): string {
  return "$" + Math.round(n).toLocaleString("en-US");
}

export function formatMoneyShort(n: number): string {
  if (n >= 1_000_000_000) return "$" + +(n / 1_000_000_000).toFixed(n % 1_000_000_000 ? 1 : 0) + "B";
  if (n >= 1_000_000) return "$" + +(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0) + "M";
  if (n >= 1_000) return "$" + +(n / 1_000).toFixed(n % 1_000 ? 1 : 0) + "K";
  return "$" + n;
}
