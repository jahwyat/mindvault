// Friends and 1v1 VS matches (wagers are website only). Wire types shared by client and server.
import type { Equipped } from "./cosmetics.ts";
import type { QuestionView } from "./types.ts";

export const VS_QUESTIONS = 10;
export const VS_TIME_MS = 20_000;
/** Correct answers score this much, plus up to the same again for speed. */
export const VS_BASE_POINTS = 500;
export const VS_EXPIRY_MS = 3 * 86_400_000;
/** Regular matches: the winner gets this for each question they got right, up to the cap in any 24 hours. */
export const VS_PRIZE_PER_CORRECT = 50_000;
export const VS_PRIZE_DAILY_CAP = 1_500_000;

export interface PlayerCard {
  id: string;
  name: string;
  cosmetics: Equipped;
  rank: string;
  rankIcon: string;
  online: boolean;
}

export interface CompareStats {
  lifetimeEarnings: number;
  bestRun: number;
  millionaires: number;
  runsPlayed: number;
  accuracy: number | null;
  fastestMs: number | null;
  bestLightningStreak: number;
  highestRung: number;
}

export interface Friend extends PlayerCard {
  stats: CompareStats;
  /** Your head-to-head record against them (finished VS matches). */
  record: { wins: number; losses: number; ties: number };
}

export interface FriendsState {
  friends: Friend[];
  incoming: PlayerCard[];
  outgoing: PlayerCard[];
  me: CompareStats;
}

export type VsStatus = "pending" | "active" | "done" | "declined" | "cancelled";

export interface VsSide {
  player: PlayerCard;
  /** Questions answered so far, and points. Hidden from the other player until the match is over. */
  answered: number;
  points: number;
  finished: boolean;
  /** Per-question points, only once the match is over (or for yourself). */
  perQuestion: number[] | null;
}

export interface VsMatch {
  id: string;
  status: VsStatus;
  wager: number;
  categories: string[];
  createdAt: number;
  expiresAt: number;
  you: VsSide;
  them: VsSide;
  /** You were challenged (and can accept/decline while pending). */
  challenged: boolean;
  winner: "you" | "them" | "tie" | null;
  /** Your result in money (+pot, -stake, 0) once done. */
  payout: number;
  /** Winner's prize from a regular match, if you won it. */
  prize: number;
}

export interface VsQuestion {
  index: number;
  question: QuestionView;
  /** Server clock: when answers open (after reading time) and when time's up. */
  opensAt: number;
  deadline: number;
  serverNow: number;
  points: number;
}

export interface VsAnswerResult {
  correct: boolean;
  timedOut: boolean;
  correctIndex: number;
  explanation: string;
  pickedNote?: string;
  points: number;
  totalPoints: number;
  done: boolean;
  match: VsMatch;
}
