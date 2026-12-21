// Mystery Road Trip wire types. (The code still calls it "trail"; players see a road trip.)
import type { Equipped } from "./cosmetics.ts";

export interface TrailEvent {
  text: string;
  food: number;
  fuel: number;
}

export interface TrailQuestion {
  index: number;
  /** What a right answer restocks: snacks, gas, or both (the road sign). */
  tag: "food" | "fuel" | "both";
  text: string;
  answers: string[];
  timeLimitMs: number;
  /** How long ago the server served it (so a reload doesn't reset the clock). */
  elapsedMs: number;
}

/** The gas-station scratch card you get for finishing a day's leg. */
export interface TrailPrize {
  kind: "cash" | "food" | "fuel" | "case";
  amount: number;
  label: string;
  scratched: boolean;
}

export interface TrailDayLog {
  day: number;
  missed: boolean;
  correct: number;
  food: number;
  fuel: number;
  results?: boolean[];
  died?: boolean;
  /** Called a tow truck to get back on the road this day. */
  towed?: boolean;
  /** The road-streak bonus paid for this day. */
  streakBonus?: number;
  /** A country stamped into the passport for the first time. */
  newStamp?: string;
  prize?: TrailPrize;
}

export interface TrailRun {
  food: number;
  fuel: number;
  status: "alive" | "dead" | "arrived";
  joinedDay: number;
  diedDay: number | null;
  diedIn: string | null;
  correct: number;
  earned: number;
  log: TrailDayLog[];
  /** ready = can set out; playing = mid-leg; done = today's leg finished; over = stranded. */
  today: "ready" | "playing" | "done" | "over";
  results: boolean[];
  question: TrailQuestion | null;
  /** Weeks in a row you've reached the destination. */
  streak: number;
  /** Stranded, but a tow truck is still available this week. */
  canTow: boolean;
}

export interface TrailTraveler {
  id: string;
  name: string;
  cosmetics: Equipped;
  status: "alive" | "dead" | "arrived";
  diedIn: string | null;
  /** Where their car is now (or where they broke down). */
  at: string;
  correct: number;
  food: number;
  fuel: number;
  roadStreak: number;
}

export interface TrailStreak {
  /** Days in a row with a finished leg (0 if it's broken). */
  current: number;
  best: number;
  /** Today's leg would extend it (it's alive but today isn't done yet). */
  atRisk: boolean;
  /** What tomorrow's (or today's, if not yet played) streak bonus will be. */
  nextBonus: number;
}

export interface TrailView {
  week: number;
  weekLabel: string;
  /** 0 = Monday … 6 = Sunday. */
  day: number;
  msToNextDay: number;
  start: string;
  end: string;
  /** The route so far: the start, then each country the road has crossed into. */
  known: string[];
  map: { name: string; lat: number; lon: number }[];
  /** The map's window onto the world, sized to this week's region. */
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  endPoint: { lat: number; lon: number };
  event: TrailEvent | null;
  run: TrailRun | null;
  canJoin: boolean;
  wagonTrain: TrailTraveler[];
  roadStreak: TrailStreak;
  passport: { stamps: string[]; total: number };
  rules: {
    maxSupply: number;
    dayCost: number;
    payPerCorrect: number;
    perfectDayBonus: number;
    arrivalBonus: number;
    payPerSupplyLeft: number;
    streakStep: number;
    streakCap: number;
    newStampBonus: number;
    towCost: number;
  };
}

export interface TrailAnswerResult {
  correct: boolean;
  timedOut: boolean;
  correctIndex: number;
  explain: string;
  reward: { food: number; fuel: number };
  cash: number;
  dayDone: boolean;
  arrived: boolean;
  freeCases: string[];
  view: TrailView;
}

export interface TrailScratchResult {
  prize: TrailPrize;
  freeCases: string[];
  view: TrailView;
}
