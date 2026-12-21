// Daily Mystery wire types.
import type { Equipped } from "./cosmetics.ts";

export type MysteryKind = "president" | "state" | "country" | "person";

export interface MysteryFeedback {
  correct: boolean;
  /** President days: did the mystery president serve later or earlier than your guess? */
  era?: "later" | "earlier";
  party?: boolean;
  home?: boolean;
  /** Person days: was the mystery person born later or earlier than your guess? Same field? */
  born?: "later" | "earlier";
  field?: boolean;
  /** State and country days: how far, which way, and same region (continent for countries; also used on person days)? */
  miles?: number;
  direction?: string;
  region?: boolean;
  /** Does the mystery state or country have more or fewer people than your guess? */
  population?: "more" | "fewer";
}

export interface MysteryGuess extends MysteryFeedback {
  name: string;
}

export interface MysteryDay {
  day: string;
  number: number;
  kind: MysteryKind;
  /** Tomorrow's kind. */
  next: MysteryKind;
  isToday: boolean;
  /** Revealed so far (all of them once finished). */
  clues: string[];
  totalClues: number;
  maxGuesses: number;
  guesses: MysteryGuess[];
  status: "playing" | "solved" | "failed";
  answer: string | null;
  reward: number;
  /** Every valid answer, for autocomplete. */
  options: string[];
  /** Friends who finished this day (shown once you've finished too). */
  others: { id: string; name: string; cosmetics: Equipped; guesses: number; solved: boolean }[];
  archive: { day: string; number: number; kind: MysteryKind; status: "open" | "solved" | "failed" }[];
}
