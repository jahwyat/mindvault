// Co-op rooms: friends climb one shared ladder. Wire protocol shared by client and server.
//
// One team, one answer: the first player to click locks it in for everybody. Everyone sees
// who locked which answer, then the server holds a suspense beat and reveals it to all at once.
import type { SpeedTier } from "./ladder.ts";
import type { QuestionView, RunOutcome, RunSummary } from "./types.ts";
import type { Equipped } from "./cosmetics.ts";
import type { LifelineCounts, LifelineId } from "./lifelines.ts";

/** Lifelines in play on the current question. Anyone on the team can spend their own. */
export interface RoomLifelines {
  used: LifelineId[];
  /** You've used your one lifeline on this question. */
  mineUsed: boolean;
  /** Lifelines you can still use this run. */
  myLeft: number;
  removed: number[];
  hint: string | null;
  poll: number[] | null;
  extraMs: number;
  doubleDip: "armed" | "missed" | null;
  /** Who used what, newest last. */
  log: { kind: LifelineId; by: string }[];
}

export const MAX_PLAYERS = 8;
/** Lead-in before the $1M question, during which answers are locked. */
export const FINAL_INTRO_MS = 2600;
/** Between questions the ladder takes the screen while everyone's pictures climb a rung. */
export const CLIMB_MS = 4200;
/** Suspense after the final answer is locked in (normal rungs use suspenseMs from ladder.ts). */
export const FINAL_SUSPENSE_MS = 4800;

export type RoomStatus = "lobby" | "question" | "locked" | "reveal" | "finished";

export interface RoomPlayer {
  id: string;
  name: string;
  connected: boolean;
  host: boolean;
  /** Joined before this run started (late joiners watch until the next run). */
  inRun: boolean;
  /** Answers this player locked in for the team this run, and how many were right. */
  locks: number;
  correctLocks: number;
  /** Joined after the $10,000 question: not paid for this run. */
  late?: boolean;
  cosmetics: Equipped;
}

export interface RoomLock {
  playerId: string;
  name: string;
  cosmetics: Equipped;
  choice: number;
  /** ms after the question opened. */
  at: number;
}

export interface RoomReveal {
  correctIndex: number;
  correct: boolean;
  timedOut: boolean;
  explanation: string;
  pickedNote?: string;
  /** Team speed bonus earned on this question (everyone gets it). */
  bonus: number;
  tier: SpeedTier;
}

/** Someone who found the room in the open-rooms list and asked to join. */
export interface JoinRequest {
  id: string;
  name: string;
  cosmetics: Equipped;
}

/** One row of the open-rooms list on the Play with friends screen. */
export interface RoomListing {
  code: string;
  host: { id: string; name: string; cosmetics: Equipped };
  players: { id: string; name: string; cosmetics: Equipped }[];
  max: number;
  /** lobby = waiting for players; playing = mid-run (you can still join); results = between runs. */
  phase: "lobby" | "playing" | "results";
  /** Rungs the team has cleared this run. */
  cleared: number;
  categories: number;
  /** You're already in this room (rejoin without asking). */
  youreIn: boolean;
}

/** A friend's invitation to their room, shown on your main menu. */
export interface RoomInvite {
  code: string;
  from: string;
  fromId: string;
  at: number;
  playing: boolean;
}

export type JoinRequestStatus = "pending" | "accepted" | "denied" | "gone";

export interface RoomState {
  code: string;
  status: RoomStatus;
  you: string;
  players: RoomPlayer[];
  categories: string[];
  cleared: number;
  runNumber: number;
  question: QuestionView | null;
  /** Server epoch ms: answers open at startsAt and close at deadline. */
  startsAt: number | null;
  deadline: number | null;
  /** Server clock at send time, so clients can correct for clock skew. */
  serverNow: number;
  /** Who locked in which answer for the team on the current question. */
  lock: RoomLock | null;
  reveal: RoomReveal | null;
  outcome: RunOutcome | null;
  /** Speed bonus the team has banked this run; every player keeps it. */
  teamBonus: number;
  /** Your personal result once the run is over. */
  summary: RunSummary | null;
  lifelines: RoomLifelines | null;
  /** People asking to join from the open-rooms list; anyone in the room can let them in. */
  requests: JoinRequest[];
  /** Your own lifeline inventory. */
  myLifelines: LifelineCounts;
}

export type ClientMessage =
  | { type: "hello"; id: string; token: string; room: string }
  | { type: "categories"; categories: string[] }
  | { type: "start" }
  | { type: "answer"; choice: number }
  | { type: "next" }
  | { type: "lifeline"; kind: LifelineId }
  | { type: "admit"; id: string; allow: boolean }
  | { type: "kick"; id: string }
  | { type: "lobby" };

export type ServerMessage = { type: "state"; state: RoomState } | { type: "error"; message: string; fatal?: boolean };
