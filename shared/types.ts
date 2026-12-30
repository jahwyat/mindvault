// API contract between client and server.
import type { SpeedTier } from "./ladder.ts";
import type { Equipped } from "./cosmetics.ts";

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  questionCount: number;
}

export interface CategoryStat {
  categoryId: string;
  answered: number;
  correct: number;
}

export interface Profile {
  id: string;
  /** Display name: what everyone sees. Changeable any time. */
  name: string;
  /** Sign-in name, used with the PIN. Fixed when the account is created. */
  accountName: string;
  createdAt: number;
  lifetimeEarnings: number;
  bestRun: number;
  runsPlayed: number;
  questionsAnswered: number;
  questionsCorrect: number;
  millionaires: number;
  /** Runs that got past the $10K question (no longer earns anything; kept as a stat). */
  deepRuns: number;
  /** Unopened free cases waiting in the locker. */
  freeCases: number;
  /** Finished today's Daily Mystery? */
  mysteryDone: boolean;
  /** Today's Mystery Trail leg is done (or this week's trail is over for you). */
  trailDone: boolean;
  /** Days in a row with a finished road-trip leg (0 if broken). */
  roadStreak: number;
  /** Friend requests waiting, and VS challenges/matches waiting on you. */
  inbox: { friends: number; vs: number };
  highestRung: number;
  fastestMs: number | null;
  bestLightningStreak: number;
  /** Accounts made before PINs existed get asked to create one. */
  hasPin: boolean;
  /** Signs in with Apple. */
  hasApple: boolean;
  /** Set only for the owner: how many players have reports waiting. */
  reports?: number;
  /** May set question star ratings by hand. */
  canRate: boolean;
  /** Gifts from the owner not yet shown to this player. */
  gifts: { id: number; item: string }[];
  /** Spendable money for the shop. Lifetime earnings is the score and never goes down. */
  balance: number;
  cosmetics: Equipped;
  categoryStats: CategoryStat[];
}

export interface RecentRun {
  id: string;
  endedAt: number;
  outcome: RunOutcome;
  cleared: number;
  payout: number;
  mode: "solo" | "coop";
  categories: string[];
}

export interface CreatedProfile {
  profile: Profile;
  token: string;
}

/** Welcome screen, step 1: is this name new or an existing account? */
export interface PlayerLookup {
  exists: boolean;
  /** The account's real spelling if it exists. */
  name: string;
  hasPin: boolean;
}

export interface ServerConfig {
  /** Address other devices should use (e.g. the public IP), when the server knows it. */
  publicUrl: string | null;
  /** Domain passkeys work on (null = turned off). */
  passkeyHost: string | null;
  /** Sign in with Apple is set up on the server. */
  apple: boolean;
  /** Oldest iPhone app version the server still works with. */
  minApp: number;
}

export interface PasskeyInfo {
  id: string;
  label: string;
  createdAt: number;
}

/** A question as the client sees it — never includes the correct answer. */
export interface QuestionView {
  id: string;
  rungIndex: number;
  category: { id: string; name: string; icon: string; color: string };
  difficulty: number;
  text: string;
  answers: string[];
  timeLimitMs: number;
}

export interface RunView {
  id: string;
  categories: string[];
  cleared: number; // rungs cleared so far
  speedBonusTotal: number;
  status: RunStatus;
  /** Lifelines you can still use this run (three per run). */
  lifelinesLeft: number;
}

export type RunStatus = "question" | "reveal" | "finished";
/** All or nothing: only "won" pays ladder winnings. Speed bonuses are always kept. */
export type RunOutcome = "won" | "wrong" | "timeout";

export interface StartRunResponse {
  run: RunView;
  question: QuestionView;
}

export interface AnswerResult {
  correct: boolean;
  timedOut: boolean;
  chosenIndex: number | null;
  correctIndex: number;
  explanation: string;
  pickedNote?: string;
  elapsedMs: number;
  speedBonus: number;
  speedTier: SpeedTier;
  run: RunView;
  summary: RunSummary | null; // present when the run ended
  /** Double Dip caught a wrong first guess; the same question is still open. */
  retry?: boolean;
}

export interface RunSummary {
  runId: string;
  outcome: RunOutcome;
  cleared: number;
  ladderWinnings: number;
  speedBonusTotal: number;
  payout: number;
  correctCount: number;
  fastestMs: number | null;
  newBest: boolean;
  previousBest: number;
  lightningStreak: number; // longest run of consecutive LIGHTNING answers this run
  /** Personal records broken this run. */
  records: { fastest: boolean; lightningStreak: boolean };
  lifetimeBefore: number;
  lifetimeAfter: number;
  /** Free cases this run earned (every 10th million-dollar win, every 10th run past $10K). */
  freeCases?: string[];
  profile: Profile;
  /** Co-op: joined after the $10,000 question, so this run paid nothing. */
  late?: boolean;
}

export interface ApiError {
  error: string;
}

/** The hover card shown over someone's name or picture: public stats only. */
export interface PlayerCard {
  id: string;
  name: string;
  cosmetics: Equipped;
  createdAt: number;
  lifetimeEarnings: number;
  millionaires: number;
  runsPlayed: number;
  questionsAnswered: number;
  questionsCorrect: number;
  highestRung: number;
  bestLightningStreak: number;
  roadStreak: number;
  stamps: number;
  /** Where you stand with them: you, friends, a request you sent, one they sent, or nothing yet. */
  relation: "self" | "friend" | "sent" | "received" | "none";
}

/** A player with reports waiting for the owner. */
export interface OpenReport {
  id: string;
  name: string;
  reasons: string;
  count: number;
}
export type ReportAction = "dismiss" | "picture" | "name" | "ban";
