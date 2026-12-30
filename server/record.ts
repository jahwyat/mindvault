// Persist a finished run for one player and update their lifetime stats.
// Shared by solo runs and co-op rooms so both count toward the same profile.
import type { RunOutcome, RunSummary } from "../shared/types.ts";
import { tx, type DB } from "./db.ts";
import type { AnswerLog } from "./engine.ts";
import { getProfile } from "./profiles.ts";
import { RANKS, rankTitleId } from "../shared/ranks.ts";
import { grantFreeCase } from "./shop.ts";
import { RUNS_PER_RANDOM_CASE, WINS_PER_FREE_CASE } from "../shared/cosmetics.ts";

export interface RunRecord {
  runId: string;
  profileId: string;
  categories: string[];
  startedAt: number;
  endedAt: number;
  outcome: RunOutcome;
  cleared: number;
  ladderWinnings: number;
  speedBonus: number;
  answers: AnswerLog[];
  bestLightningStreak: number;
  mode: "solo" | "coop";
  room?: string;
  /** Joined too late to be paid: nothing is written, the summary shows zero. */
  late?: boolean;
}

export function recordRun(db: DB, r: RunRecord): RunSummary {
  const lifetimeBefore = (db.prepare("SELECT lifetime_earnings AS v FROM profiles WHERE id = ?").get(r.profileId) as { v: number }).v;
  const prev = db
    .prepare("SELECT best_run, fastest_ms, best_lightning_streak FROM profiles WHERE id = ?")
    .get(r.profileId) as { best_run: number; fastest_ms: number | null; best_lightning_streak: number };
  const payout = r.late ? 0 : r.ladderWinnings + r.speedBonus;
  const freeCases: string[] = [];
  const correct = r.answers.filter((a) => a.correct);
  const fastestMs = correct.length ? Math.min(...correct.map((a) => a.elapsedMs)) : null;

  if (!r.late) tx(db, () => {
    db.prepare(
      `INSERT INTO runs (id, profile_id, categories, started_at, ended_at, outcome, cleared, ladder_winnings, speed_bonus, payout, mode, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(r.runId, r.profileId, JSON.stringify(r.categories), r.startedAt, r.endedAt, r.outcome, r.cleared, r.ladderWinnings, r.speedBonus, payout, r.mode, r.room ?? null);
    const insAnswer = db.prepare("INSERT INTO run_answers (run_id, idx, question_id, correct, timed_out, elapsed_ms) VALUES (?, ?, ?, ?, ?, ?)");
    const upCat = db.prepare(
      `INSERT INTO category_stats (profile_id, category_id, answered, correct) VALUES (?, ?, 1, ?)
       ON CONFLICT(profile_id, category_id) DO UPDATE SET answered = answered + 1, correct = correct + excluded.correct`,
    );
    r.answers.forEach((a, i) => {
      insAnswer.run(r.runId, i, a.questionId, a.correct ? 1 : 0, a.timedOut ? 1 : 0, a.elapsedMs);
      upCat.run(r.profileId, a.categoryId, a.correct ? 1 : 0);
    });
    db.prepare(
      `UPDATE profiles SET
         lifetime_earnings = lifetime_earnings + ?,
         balance = balance + ?,
         best_run = MAX(best_run, ?),
         runs_played = runs_played + 1,
         questions_answered = questions_answered + ?,
         questions_correct = questions_correct + ?,
         millionaires = millionaires + ?,
         highest_rung = MAX(highest_rung, ?),
         fastest_ms = CASE WHEN ? IS NOT NULL AND (fastest_ms IS NULL OR ? < fastest_ms) THEN ? ELSE fastest_ms END,
         best_lightning_streak = MAX(best_lightning_streak, ?)
       WHERE id = ?`,
    ).run(
      payout, payout, payout, r.answers.length, correct.length, r.outcome === "won" ? 1 : 0, r.cleared,
      fastestMs, fastestMs, fastestMs, r.bestLightningStreak, r.profileId,
    );
    const { runs_played } = db.prepare("SELECT runs_played FROM profiles WHERE id = ?").get(r.profileId) as { runs_played: number };
    if (runs_played % RUNS_PER_RANDOM_CASE === 0) freeCases.push(grantFreeCase(db, r.profileId));
    const after = lifetimeBefore + payout;
    // Rank titles: you own the title of every rank you've reached.
    for (const rank of RANKS)
      if (after >= rank.min)
        db.prepare("INSERT OR IGNORE INTO inventory (profile_id, item_id, acquired_at, source) VALUES (?, ?, ?, 'rank')").run(r.profileId, rankTitleId(rank), Date.now());
    // A free case for every new rank reached (divisions I-III don't count, only whole ranks).
    for (const rank of RANKS) if (rank.min > 0 && lifetimeBefore < rank.min && after >= rank.min) freeCases.push(grantFreeCase(db, r.profileId));
    if (r.outcome === "won") {
      const { millionaires } = db.prepare("SELECT millionaires FROM profiles WHERE id = ?").get(r.profileId) as { millionaires: number };
      if (millionaires % WINS_PER_FREE_CASE === 0) freeCases.push(grantFreeCase(db, r.profileId));
    }
  });

  const profile = getProfile(db, r.profileId)!;
  return {
    runId: r.runId,
    outcome: r.outcome,
    cleared: r.cleared,
    ladderWinnings: r.late ? 0 : r.ladderWinnings,
    speedBonusTotal: r.late ? 0 : r.speedBonus,
    late: r.late || undefined,
    payout,
    correctCount: correct.length,
    fastestMs,
    newBest: payout > prev.best_run && payout > 0,
    previousBest: prev.best_run,
    lightningStreak: r.bestLightningStreak,
    records: {
      // Only count records once there's something to beat, so a first run doesn't spam stamps.
      fastest: fastestMs !== null && prev.fastest_ms !== null && fastestMs < prev.fastest_ms,
      lightningStreak: r.bestLightningStreak >= 2 && r.bestLightningStreak > prev.best_lightning_streak,
    },
    lifetimeBefore,
    lifetimeAfter: profile.lifetimeEarnings,
    freeCases: freeCases.length ? freeCases : undefined,
    profile,
  };
}
