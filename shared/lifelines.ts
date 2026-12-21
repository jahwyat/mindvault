// Lifelines: optional, bought in the shop with in-game money. One per question and three per run
// (in co-op, per player).
import type { QuestionView } from "./types.ts";

export type LifelineId = "fifty" | "remove" | "skip" | "hint" | "time" | "crowd" | "double";

export interface LifelineDef {
  id: LifelineId;
  label: string;
  icon: string;
  price: number;
  blurb: string;
}

export const LIFELINES: LifelineDef[] = [
  { id: "remove", label: "Remove One", icon: "✂️", price: 50_000, blurb: "Knocks out one wrong answer." },
  { id: "time", label: "Extra Time", icon: "⏳", price: 50_000, blurb: "Adds 30 seconds to the clock." },
  { id: "skip", label: "Skip", icon: "⏭️", price: 75_000, blurb: "Swaps in a new question for the same rung." },
  { id: "hint", label: "Hint", icon: "💡", price: 75_000, blurb: "A clue that narrows it down without giving it away." },
  { id: "crowd", label: "Ask the Crowd", icon: "📊", price: 100_000, blurb: "See how a crowd would vote. Sharp on easy questions, shaky on hard ones." },
  { id: "fifty", label: "50/50", icon: "🌗", price: 125_000, blurb: "Removes two wrong answers." },
  { id: "double", label: "Double Dip", icon: "🎯", price: 150_000, blurb: "Two guesses on this question: if your first is wrong, you get another shot." },
];

export const LIFELINE_BY_ID = new Map(LIFELINES.map((l) => [l.id, l]));
export const isLifeline = (x: unknown): x is LifelineId => typeof x === "string" && LIFELINE_BY_ID.has(x as LifelineId);
export const EXTRA_TIME_MS = 30_000;
export const LIFELINES_PER_RUN = 3;

export type LifelineCounts = Partial<Record<LifelineId, number>>;

/** What a lifeline did to the current question. */
export interface LifelineEffect {
  kind: LifelineId;
  /** Answer indexes that are now out of play (Remove One, 50/50). */
  removed?: number[];
  hint?: string;
  /** Crowd vote per answer, in percent (removed answers get 0). */
  poll?: number[];
  extraMs?: number;
  /** Skip: the replacement question. */
  question?: QuestionView;
  /** Co-op: who used it. */
  by?: string;
}

export interface LifelineResponse {
  effect: LifelineEffect;
  /** Your remaining lifelines after using this one. */
  lifelines: LifelineCounts;
  /** How many more you can use this run. */
  runLeft: number;
}
