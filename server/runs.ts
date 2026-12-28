// Active runs live in memory; finished runs are persisted along with the player's stats.
import { randomUUID } from "node:crypto";
import { LADDER } from "../shared/ladder.ts";
import type { AnswerResult, QuestionView, RunSummary, StartRunResponse } from "../shared/types.ts";
import type { DB } from "./db.ts";
import { GameError, RunEngine } from "./engine.ts";
import type { QuestionSource } from "./questions.ts";
import { recordRun } from "./record.ts";
import { lifelineCounts, spendLifeline } from "./lifelines.ts";
import type { LifelineId, LifelineResponse } from "../shared/lifelines.ts";

const IDLE_ABANDON_MS = 15 * 60_000;

export class RunManager {
  private runs = new Map<string, RunEngine>();
  private byProfile = new Map<string, string>();
  private sweeper: NodeJS.Timeout;

  constructor(
    private db: DB,
    private source: QuestionSource,
  ) {
    this.sweeper = setInterval(() => this.sweep(), 5_000);
    this.sweeper.unref();
  }

  start(profileId: string, categories: string[]): StartRunResponse {
    // One active run per player; starting a new one resolves the old one fairly.
    const prev = this.byProfile.get(profileId);
    if (prev) this.resolveAbandoned(this.runs.get(prev)!);
    const engine = new RunEngine(randomUUID(), profileId, categories, this.source);
    const question = engine.start();
    this.runs.set(engine.id, engine);
    this.byProfile.set(profileId, engine.id);
    return { run: engine.view(), question };
  }

  /** Forget a run without saving it (the account is being deleted). */
  drop(profileId: string) {
    const id = this.byProfile.get(profileId);
    if (id) this.runs.delete(id);
    this.byProfile.delete(profileId);
  }

  answer(profileId: string, runId: string, choice: number | null): AnswerResult {
    const engine = this.get(profileId, runId);
    const result = engine.answer(choice);
    const summary = engine.status === "finished" ? this.complete(engine) : null;
    return { ...result, run: engine.view(), summary };
  }

  lifeline(profileId: string, runId: string, kind: LifelineId): LifelineResponse {
    const engine = this.get(profileId, runId);
    const effect = engine.lifeline(kind, () => spendLifeline(this.db, profileId, kind));
    return { effect, lifelines: lifelineCounts(this.db, profileId), runLeft: engine.view().lifelinesLeft };
  }

  next(profileId: string, runId: string): QuestionView {
    return this.get(profileId, runId).next();
  }

  private get(profileId: string, runId: string): RunEngine {
    const engine = this.runs.get(runId);
    if (!engine || engine.profileId !== profileId) throw new GameError("run not found", 404);
    return engine;
  }

  private resolveAbandoned(engine: RunEngine) {
    engine.abandon();
    this.complete(engine);
  }

  private sweep() {
    const now = Date.now();
    for (const engine of this.runs.values()) {
      // Removed from the admin CLI, which can't reach this process's memory.
      if (!this.db.prepare("SELECT 1 FROM profiles WHERE id = ?").get(engine.profileId)) {
        this.drop(engine.profileId);
        continue;
      }
      if (engine.questionExpired || now - engine.lastActivity > IDLE_ABANDON_MS) {
        // Give the client a few seconds to submit its own timeout first, so it gets a proper reveal.
        if (engine.status === "question" && now - engine.lastActivity < LADDER[engine.cleared].timeLimitMs + 10_000) continue;
        this.resolveAbandoned(engine);
      }
    }
  }

  private complete(engine: RunEngine): RunSummary {
    this.runs.delete(engine.id);
    if (this.byProfile.get(engine.profileId) === engine.id) this.byProfile.delete(engine.profileId);
    return recordRun(this.db, {
      runId: engine.id,
      profileId: engine.profileId,
      categories: engine.categories,
      startedAt: engine.startedAt,
      endedAt: engine.endedAt,
      outcome: engine.outcome!,
      cleared: engine.cleared,
      ladderWinnings: engine.ladderWinnings,
      speedBonus: engine.speedBonusTotal,
      answers: engine.log,
      bestLightningStreak: engine.bestLightningStreak,
      mode: "solo",
    });
  }
}
