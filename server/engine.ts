// RunEngine: authoritative state machine for one ladder run. Knows nothing about HTTP or the DB,
// so the same engine can later be driven by a multiplayer room over WebSockets.
import { LADDER, LATE_GRACE_MS, ladderValue, readTimeMs, speedBonus, type SpeedTier } from "../shared/ladder.ts";
import type { QuestionView, RunOutcome, RunStatus, RunView } from "../shared/types.ts";
import { shuffle, type QuestionSource, type StoredQuestion } from "./questions.ts";
import { EXTRA_TIME_MS, LIFELINES_PER_RUN, type LifelineEffect, type LifelineId } from "../shared/lifelines.ts";
import { crowdPoll, makeHint } from "./lifelines.ts";

export class GameError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    /** Machine-readable reason for the client, e.g. "name_taken". */
    readonly code?: string,
  ) {
    super(message);
  }
}

interface CurrentQuestion {
  q: StoredQuestion;
  answers: string[];
  correctIndex: number;
  servedAt: number;
  /** Lifeline state for this question. */
  used: Set<LifelineId>;
  removed: Set<number>;
  extraMs: number;
  /** Double Dip armed and not yet spent on a wrong guess. */
  secondChance: boolean;
}

export interface AnswerLog {
  questionId: string;
  categoryId: string;
  correct: boolean;
  timedOut: boolean;
  elapsedMs: number;
}

export interface EngineAnswer {
  correct: boolean;
  timedOut: boolean;
  chosenIndex: number | null;
  correctIndex: number;
  explanation: string;
  /** Why the answer you picked is not it, when we can say. */
  pickedNote?: string;
  elapsedMs: number;
  speedBonus: number;
  speedTier: SpeedTier;
  /** Double Dip caught a wrong first guess: the question stays open for one more try. */
  retry?: boolean;
}

/**
 * Apply a lifeline to a question in play. Shared by solo runs and co-op rooms. `pay` takes it out of
 * the player's inventory and runs only after every check passes, so a lifeline is never wasted.
 */
export function applyLifeline(
  cur: { q: StoredQuestion; correctIndex: number; used: Set<LifelineId>; removed: Set<number>; extraMs: number; secondChance: boolean },
  kind: LifelineId,
  pay: () => void,
  skip: () => QuestionView,
): LifelineEffect {
  if (cur.used.has(kind)) throw new GameError("You've already used that one on this question.");
  const wrongLeft = [0, 1, 2, 3].filter((i) => i !== cur.correctIndex && !cur.removed.has(i));
  if (kind === "fifty" && wrongLeft.length < 3) throw new GameError("50/50 needs three wrong answers still showing.");
  if (kind === "remove" && wrongLeft.length < 2) throw new GameError("Only one wrong answer is left.");
  if (kind === "double" && wrongLeft.length < 1) throw new GameError("Nothing left to double dip on.");
  pay();
  if (kind === "skip") return { kind, question: skip() };
  cur.used.add(kind);
  switch (kind) {
    case "fifty":
    case "remove": {
      const out = shuffle(wrongLeft).slice(0, kind === "fifty" ? 2 : 1);
      for (const i of out) cur.removed.add(i);
      return { kind, removed: out };
    }
    case "hint":
      return { kind, hint: makeHint(cur.q) };
    case "time":
      cur.extraMs += EXTRA_TIME_MS;
      return { kind, extraMs: EXTRA_TIME_MS };
    case "crowd":
      return { kind, poll: crowdPoll(cur.q.difficulty, cur.correctIndex, cur.removed) };
    case "double":
      cur.secondChance = true;
      return { kind };
  }
}

export class RunEngine {
  status: RunStatus = "question";
  cleared = 0;
  speedBonusTotal = 0;
  outcome: RunOutcome | null = null;
  readonly log: AnswerLog[] = [];
  lightningStreak = 0;
  lifelinesUsed = 0;
  bestLightningStreak = 0;
  readonly startedAt: number;
  endedAt = 0;
  lastActivity: number;
  private current: CurrentQuestion | null = null;
  private used = new Set<string>();

  constructor(
    readonly id: string,
    readonly profileId: string,
    readonly categories: string[],
    private source: QuestionSource,
    private now: () => number = Date.now,
  ) {
    this.startedAt = this.lastActivity = now();
  }

  start(): QuestionView {
    return this.serve();
  }

  view(): RunView {
    return {
      id: this.id,
      categories: this.categories,
      cleared: this.cleared,
      speedBonusTotal: this.speedBonusTotal,
      status: this.status,
      lifelinesLeft: LIFELINES_PER_RUN - this.lifelinesUsed,
    };
  }

  /** All or nothing: the ladder only pays out if the run is won. */
  get ladderWinnings(): number {
    return this.outcome === "won" ? ladderValue(this.cleared) : 0;
  }

  get payout(): number {
    return this.ladderWinnings + this.speedBonusTotal;
  }

  /** True when the current question's clock has run out (used to resolve abandoned runs). */
  get questionExpired(): boolean {
    if (this.status !== "question" || !this.current) return false;
    return this.now() - this.current.servedAt > LADDER[this.cleared].timeLimitMs + this.current.extraMs + LATE_GRACE_MS;
  }

  /** Use a lifeline on the current question; `pay` charges the player's inventory once checks pass. */
  lifeline(kind: LifelineId, pay: () => void): LifelineEffect {
    this.require("question");
    this.lastActivity = this.now();
    if (this.lifelinesUsed >= LIFELINES_PER_RUN) throw new GameError(`You've used all ${LIFELINES_PER_RUN} lifelines this run.`);
    if (this.current!.used.size) throw new GameError("One lifeline per question.");
    const effect = applyLifeline(this.current!, kind, pay, () => this.serve());
    this.lifelinesUsed++;
    return effect;
  }

  answer(choice: number | null): EngineAnswer {
    this.require("question");
    const cur = this.current!;
    const rung = LADDER[this.cleared];
    if (choice !== null && (!Number.isInteger(choice) || choice < 0 || choice > 3 || cur.removed.has(choice))) {
      throw new GameError("invalid answer");
    }
    // A tiny allowance for clock jitter; answering before the answers are even shown isn't possible.
    if (choice !== null && this.now() < cur.servedAt - 250) throw new GameError("The answers aren't open yet.");
    const elapsedMs = Math.max(0, this.now() - cur.servedAt);
    const timedOut = choice === null || elapsedMs > rung.timeLimitMs + cur.extraMs + LATE_GRACE_MS;
    const correct = !timedOut && choice === cur.correctIndex;
    let bonus = { amount: 0, tier: null as SpeedTier };

    // Double Dip: a wrong first guess just knocks that answer out.
    if (!correct && !timedOut && cur.secondChance) {
      cur.secondChance = false;
      cur.removed.add(choice!);
      this.lastActivity = this.now();
      return { correct: false, timedOut: false, chosenIndex: choice, correctIndex: -1, explanation: "", elapsedMs, speedBonus: 0, speedTier: null, retry: true };
    }

    this.log.push({ questionId: cur.q.id, categoryId: cur.q.categoryId, correct, timedOut, elapsedMs });
    this.lastActivity = this.now();

    if (correct) {
      bonus = speedBonus(this.cleared, elapsedMs);
      this.speedBonusTotal += bonus.amount;
      this.lightningStreak = bonus.tier === "lightning" ? this.lightningStreak + 1 : 0;
      this.bestLightningStreak = Math.max(this.bestLightningStreak, this.lightningStreak);
      this.cleared++;
      if (this.cleared === LADDER.length) this.finish("won");
      else this.status = "reveal";
    } else {
      this.finish(timedOut ? "timeout" : "wrong");
    }

    return {
      correct,
      timedOut,
      chosenIndex: timedOut ? null : choice,
      correctIndex: cur.correctIndex,
      explanation: cur.q.explanation,
      pickedNote: !correct && !timedOut ? this.source.note?.(cur.q.id, cur.answers[choice!]) : undefined,
      elapsedMs,
      speedBonus: bonus.amount,
      speedTier: bonus.tier,
    };
  }

  next(): QuestionView {
    this.require("reveal");
    return this.serve();
  }

  /** Resolve a run the player abandoned. There's no walking away: leaving mid-run loses the ladder. */
  abandon() {
    if (this.status === "finished") return;
    if (this.status === "question" && this.current) {
      const q = this.current.q;
      this.log.push({ questionId: q.id, categoryId: q.categoryId, correct: false, timedOut: true, elapsedMs: LADDER[this.cleared].timeLimitMs });
    }
    this.finish("timeout");
  }

  private finish(outcome: RunOutcome) {
    this.outcome = outcome;
    this.status = "finished";
    this.endedAt = this.now();
    this.current = null;
  }

  private require(status: RunStatus) {
    if (this.status !== status) throw new GameError(this.status === "finished" ? "run is over" : `cannot do that during ${this.status}`);
  }

  private pickQuestion(): StoredQuestion | null {
    return this.source.pick({
      profileIds: [this.profileId],
      categories: this.categories,
      difficulty: LADDER[this.cleared].difficulty,
      exclude: this.used,
      avoidCategory: this.log.at(-1)?.categoryId,
    });
  }

  private serve(): QuestionView {
    const q = this.pickQuestion();
    if (!q) throw new GameError("no questions available for these categories", 409);
    this.used.add(q.id);
    this.source.markSeen(this.profileId, q.id);
    const answers = shuffle([q.correct, ...q.incorrect]);
    // servedAt is when the answers appear: after the reading time.
    this.current = { q, answers, correctIndex: answers.indexOf(q.correct), servedAt: this.now() + readTimeMs(q.text), used: new Set(), removed: new Set(), extraMs: 0, secondChance: false };
    this.status = "question";
    this.lastActivity = this.now();
    const cat = this.source.category(q.categoryId);
    return {
      id: q.id,
      rungIndex: this.cleared,
      category: { id: cat.id, name: cat.name, icon: cat.icon, color: cat.color },
      difficulty: q.difficulty,
      text: q.text,
      answers,
      timeLimitMs: LADDER[this.cleared].timeLimitMs,
    };
  }
}
