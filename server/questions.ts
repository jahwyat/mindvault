import { pickedNote } from "./notes.ts";
// Question selection: target difficulty with nearest-tier fallback, never-seen first, then least-recently seen.
import type { DB } from "./db.ts";

export interface StoredQuestion {
  id: string;
  categoryId: string;
  difficulty: number;
  text: string;
  correct: string;
  incorrect: string[];
  explanation: string;
}

export interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export interface QuestionSource {
  /** Prefers questions none of `profileIds` has seen, then the ones they saw longest ago. */
  pick(opts: { profileIds: string[]; categories: string[]; difficulty: number; exclude: Set<string>; avoidCategory?: string }): StoredQuestion | null;
  markSeen(profileId: string, questionId: string): void;
  /** Why this wrong answer isn't it, if we can say. */
  note?(questionId: string, picked: string): string;
  category(id: string): CategoryRow;
}

/**
 * Rulers and politicians: Wikidata hands us tens of thousands of them (head-of-state, succession, royal
 * parents, politicians' birthdays), about two-thirds of History. Left to plain random they crowd out
 * battles, wars, treaties and inventions, so they're held to about one question in seven.
 */
const RULERS = `(q.id LIKE 'gen-wd-leaders-%' OR q.id LIKE 'gen-wd-succession-%' OR q.id LIKE 'gen-wd-parents-%'
  OR q.id LIKE 'gen-wd-people-history-%' OR q.id LIKE 'gen-wd-ce-ho%')`;
export const RULER_SHARE = 0.08;
/** Ruler questions never show below this target difficulty (user, 2026-12-12: too hard to start on). */
const RULER_MIN_DIFFICULTY = 3;
/** Anything about presidents, hand-written or generated, shares one small slot so runs don't feel samey. */
const PRESIDENTS = `(q.id LIKE 'gen-hist-president-%' OR q.text LIKE '%president%')`;
export const PRESIDENT_SHARE = 0.05;
/**
 * Hand-written story questions (Cleopatra's donkey-milk baths, Caesar and the library fire) are the
 * fun ones, but a few hundred would vanish among tens of thousands, so they get a fixed share. Every
 * pack named "stories" counts, whatever its category (content/packs/core/stories-*.json).
 */
export const STORY_SHARE = 0.3;
/** How long a question rests before it may come back rather than a far-off difficulty. */
export const REPEAT_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
type Kind = "stories" | "rulers" | "presidents" | "rest";
const KIND_SQL: Record<Kind, string> = {
  stories: `q.pack = 'stories' AND NOT ${PRESIDENTS}`,
  rulers: `q.pack != 'stories' AND ${RULERS}`,
  presidents: `${PRESIDENTS} AND (q.pack = 'stories' OR NOT ${RULERS})`,
  rest: `q.pack != 'stories' AND NOT ${RULERS} AND NOT ${PRESIDENTS}`,
};

const FALLBACK_ORDER = (d: number) => [d, d - 1, d + 1, d - 2, d + 2, d - 3, d + 3, d - 4, d + 4].filter((x) => x >= 1 && x <= 5);

export class SqliteQuestionSource implements QuestionSource {
  private categories = new Map<string, CategoryRow>();

  constructor(private db: DB) {
    for (const c of db.prepare("SELECT id, name, icon, color FROM categories").all() as unknown as CategoryRow[]) {
      this.categories.set(c.id, { ...c });
    }
  }

  category(id: string): CategoryRow {
    return this.categories.get(id) ?? { id, name: id, icon: "❓", color: "#888888" };
  }

  pick({ profileIds, categories, difficulty, exclude, avoidCategory }: Parameters<QuestionSource["pick"]>[0]): StoredQuestion | null {
    const ex = [...exclude];
    const exPh = ex.length ? `AND q.id NOT IN (${ex.map(() => "?").join(",")})` : "";
    const ids = profileIds.length ? profileIds : [""];
    const idPh = ids.map(() => "?").join(",");
    // "seen" = the most recent time anyone in the group saw it (0 = nobody has).
    const prepare = (kind: Kind, only = "") => this.db.prepare(
      `SELECT q.id, q.category_id, COALESCE(q.learned_difficulty, q.difficulty) AS difficulty, q.text, q.correct, q.incorrect, q.explanation,
              COALESCE((SELECT MAX(s.last_seen_at) FROM seen_questions s WHERE s.question_id = q.id AND s.profile_id IN (${idPh})), 0) AS seen
       FROM questions q
       WHERE q.status = 'approved' AND q.category_id = ? AND COALESCE(q.learned_difficulty, q.difficulty) = ? ${exPh} AND ${KIND_SQL[kind]} ${only}
       ORDER BY seen, random()
       LIMIT 1`,
    );
    // Prefer questions that can explain a miss. Only an imported question without a blurb is swapped, for an
    // unseen imported one with a blurb, so the imported/generated mix stays as it was.
    const query = (kind: Kind) => {
      const any = prepare(kind), blurbed = prepare(kind, "AND q.id NOT LIKE 'gen-%' AND q.explanation != ''");
      return {
        get: (...args: (string | number)[]) => {
          const r = any.get(...args);
          if (!r || r.explanation || r.seen !== 0) return r;
          const b = blurbed.get(...args);
          return b && b.seen === 0 ? b : r;
        },
      };
    };
    // Roll once for what kind of question this should be; if that kind has nothing new, the next one gets a turn.
    const roll = Math.random();
    const rulersAt = STORY_SHARE + PRESIDENT_SHARE;
    let order: Kind[] =
      roll < STORY_SHARE ? ["stories", "rest", "rulers", "presidents"]
      : roll < rulersAt ? ["presidents", "rest", "stories", "rulers"]
      : roll < rulersAt + RULER_SHARE ? ["rulers", "rest", "stories", "presidents"]
      : ["rest", "stories", "presidents", "rulers"];
    const easy = difficulty < RULER_MIN_DIFFICULTY;
    if (easy) order = order.filter((k) => k !== "rulers");
    // Kind beats exact difficulty: an unseen non-ruler one step off target wins over an unseen ruler on
    // target. Otherwise a regular whose easy non-ruler pool is used up gets nothing but rulers on the low
    // rungs (2026-12-12: every early History question was "head of state of which country?").
    const all = FALLBACK_ORDER(difficulty);
    const near = all.filter((d) => Math.abs(d - difficulty) <= 1);
    const stmts = new Map(order.map((k) => [k, query(k)]));
    const tryKinds = (diffs: number[], ok: (r: Record<string, string | number>) => boolean, kinds = order) => {
      for (const kind of kinds) {
        const r = this.pickKind(stmts.get(kind)!, ids, categories, diffs, ex, avoidCategory);
        if (r && ok(r)) return toStored(r);
      }
      return null;
    };
    // 0. Something new at exactly the rung's difficulty, so the stars climb with the ladder (user, 2026-12-29).
    // 1. Something new at about the right difficulty, of any kind.
    // 2. Else an old question at about the right difficulty that nobody here has seen for a couple of days.
    //    The player asked for this (2026-12-12): an easy repeat now and then beats ★4s on the first rungs.
    // 3. Else something new at any difficulty, and failing that the stalest repeat of all.
    const staleBefore = Date.now() - REPEAT_AFTER_MS;
    // Rulers only take part here on their own roll, so this doesn't raise their share.
    const exactKinds = order.filter((k) => k !== "rulers" || order[0] === "rulers");
    return tryKinds([difficulty], (r) => (r.seen as number) === 0, exactKinds)
      ?? tryKinds(near, (r) => (r.seen as number) === 0)
      ?? tryKinds(near, (r) => (r.seen as number) < staleBefore)
      ?? tryKinds(all, (r) => (r.seen as number) === 0)
      ?? tryKinds(all, () => true)
      // Last resort on easy rungs: nothing but ruler questions is left.
      ?? (easy ? toStoredOrNull(this.pickKind(query("rulers"), ids, categories, all, ex, avoidCategory)) : null);
  }

  /** First unseen question in `diffs` order; if every one has been seen, the stalest at the first difficulty that has any. */
  private pickKind(
    stmt: { get: (...args: (string | number)[]) => unknown },
    ids: string[], categories: string[], diffs: number[], ex: string[], avoidCategory?: string,
  ): Record<string, string | number> | null {
    let fallback: Record<string, string | number> | null = null;
    for (const d of diffs) {
      // Best candidate per category, so a multi-category run stays mixed even if one category is much bigger.
      const candidates = categories
        .map((cat) => stmt.get(...ids, cat, d, ...ex) as Record<string, string | number> | undefined)
        .filter((r) => r !== undefined);
      if (!candidates.length) continue;
      const key = (r: Record<string, string | number>) => [
        (r.seen as number) > 0 ? 1 : 0,
        r.category_id === avoidCategory ? 1 : 0,
        r.seen as number,
        Math.random(),
      ];
      const keys = new Map(candidates.map((c) => [c, key(c)]));
      candidates.sort((a, b) => {
        const ka = keys.get(a)!, kb = keys.get(b)!;
        for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
        return 0;
      });
      const best = candidates[0];
      if ((best.seen as number) === 0) return best;
      fallback ??= best; // everything here was seen: remember the stalest one at the closest difficulty
    }
    return fallback;
  }

  note(questionId: string, picked: string) {
    return pickedNote(this.db, questionId, picked);
  }

  markSeen(profileId: string, questionId: string) {
    this.db
      .prepare(
        `INSERT INTO seen_questions (profile_id, question_id, last_seen_at) VALUES (?, ?, ?)
         ON CONFLICT(profile_id, question_id) DO UPDATE SET last_seen_at = excluded.last_seen_at, times_seen = times_seen + 1`,
      )
      .run(profileId, questionId, Date.now());
  }
}

function toStoredOrNull(r: Record<string, string | number> | null): StoredQuestion | null {
  return r ? toStored(r) : null;
}

function toStored(r: Record<string, string | number>): StoredQuestion {
  return {
    id: r.id as string,
    categoryId: r.category_id as string,
    difficulty: r.difficulty as number,
    text: r.text as string,
    correct: r.correct as string,
    incorrect: JSON.parse(r.incorrect as string),
    explanation: r.explanation as string,
  };
}

export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Answers needed before play starts to move a question's difficulty, and before it fully decides it. */
const LEARN_MIN = 4;
const LEARN_FULL = 8;

/**
 * Re-rate questions from real play: the share of players who got each one right.
 * 85%+ right → ★1 … under 30% → ★5. With few answers, blend with the authored rating.
 */
/** Set a question's stars by hand (trusted raters only). */
export function rateQuestion(db: DB, questionId: string, stars: number): boolean {
  const d = Math.min(5, Math.max(1, Math.round(stars)));
  return db.prepare("UPDATE questions SET rated_difficulty = ?, learned_difficulty = ? WHERE id = ?").run(d, d, questionId).changes > 0;
}

export function relearnDifficulty(db: DB): number {
  const rows = db
    .prepare(
      `SELECT a.question_id AS id, COUNT(*) AS n, SUM(a.correct) AS c, q.difficulty AS authored
       FROM run_answers a JOIN questions q ON q.id = a.question_id
       GROUP BY a.question_id HAVING n >= ?`,
    )
    .all(LEARN_MIN) as { id: string; n: number; c: number; authored: number }[];
  const update = db.prepare("UPDATE questions SET learned_difficulty = ? WHERE id = ?");
  const learned = new Map<string, number>();
  for (const r of rows) {
    const rate = r.c / r.n;
    const observed = rate >= 0.85 ? 1 : rate >= 0.7 ? 2 : rate >= 0.5 ? 3 : rate >= 0.3 ? 4 : 5;
    const weight = Math.min(1, (r.n - LEARN_MIN + 1) / (LEARN_FULL - LEARN_MIN + 1));
    learned.set(r.id, Math.round(r.authored + (observed - r.authored) * weight));
  }
  // Players' "Too easy" / "Too hard" votes: each net vote moves the rating a star (at most two).
  const votes = db
    .prepare(
      `SELECT r.question_id AS id, q.difficulty AS authored,
              SUM(CASE r.reason WHEN 'Too hard' THEN 1 WHEN 'Too easy' THEN -1 ELSE 0 END) AS net
       FROM question_reports r JOIN questions q ON q.id = r.question_id
       WHERE r.reason IN ('Too easy', 'Too hard') GROUP BY r.question_id`,
    )
    .all() as { id: string; authored: number; net: number }[];
  for (const v of votes) {
    const base = learned.get(v.id) ?? v.authored;
    learned.set(v.id, Math.min(5, Math.max(1, base + Math.max(-2, Math.min(2, v.net)))));
  }
  db.exec("BEGIN");
  for (const [id, d] of learned) update.run(d, id);
  // Hand ratings always win.
  db.exec("UPDATE questions SET learned_difficulty = rated_difficulty WHERE rated_difficulty IS NOT NULL");
  db.exec("COMMIT");
  return learned.size;
}
