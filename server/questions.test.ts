import { describe, expect, it, vi } from "vitest";
import { openDb } from "./db.ts";
import { SqliteQuestionSource, rateQuestion, relearnDifficulty } from "./questions.ts";

function setup(perTier: Record<number, number>) {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO categories (id, name, icon, color) VALUES ('history', 'History', 'x', '#000000')").run();
  const ins = db.prepare(
    "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, pack, norm_key, content_hash, created_at, updated_at) VALUES (?, 'history', ?, ?, 'a', '[\"b\",\"c\",\"d\"]', '', 't', ?, '', 0, 0)",
  );
  for (const [d, n] of Object.entries(perTier)) for (let i = 0; i < n; i++) ins.run(`q${d}-${i}`, Number(d), `Q${d}-${i}?`, `q${d}-${i}`);
  return new SqliteQuestionSource(db);
}

describe("difficulty learned from play", () => {
  it("re-rates questions players keep missing (and ones everyone gets)", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO categories (id, name, icon, color) VALUES ('history', 'History', 'x', '#000000')").run();
    const ins = db.prepare(
      "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, pack, norm_key, content_hash, created_at, updated_at) VALUES (?, 'history', 3, ?, 'a', '[\"b\",\"c\",\"d\"]', '', 't', ?, '', 0, 0)",
    );
    for (const id of ["hard", "easy", "new"]) ins.run(id, id + "?", id);
    db.prepare("INSERT INTO profiles (id, token_hash, name, created_at, last_seen_at) VALUES ('p', '', 'P', 0, 0)").run();
    db.prepare("INSERT INTO runs (id, profile_id, categories, started_at, ended_at, outcome, cleared, ladder_winnings, speed_bonus, payout) VALUES ('r', 'p', '[]', 0, 0, 'wrong', 0, 0, 0, 0)").run();
    const ans = db.prepare("INSERT INTO run_answers (run_id, idx, question_id, correct, timed_out, elapsed_ms) VALUES ('r', ?, ?, ?, 0, 1000)");
    let i = 0;
    for (let k = 0; k < 10; k++) ans.run(i++, "hard", k < 1 ? 1 : 0); // 10% right
    for (let k = 0; k < 10; k++) ans.run(i++, "easy", 1); // 100% right
    ans.run(i++, "new", 0); // too few answers to judge
    expect(relearnDifficulty(db)).toBe(2);
    const d = (id: string) => (db.prepare("SELECT learned_difficulty AS d FROM questions WHERE id = ?").get(id) as { d: number | null }).d;
    expect(d("hard")).toBe(5);
    expect(d("easy")).toBe(1);
    expect(d("new")).toBeNull();
    // A hand rating beats what play says, and survives re-learning.
    expect(rateQuestion(db, "hard", 3)).toBe(true);
    relearnDifficulty(db);
    expect(d("hard")).toBe(3);
    expect(rateQuestion(db, "missing", 2)).toBe(false);
  });
});

describe("question picking", () => {
  it("takes an unseen question from a neighbouring tier before repeating", () => {
    const src = setup({ 2: 1, 1: 3 });
    const pick = () => src.pick({ profileIds: ["me"], categories: ["history"], difficulty: 2, exclude: new Set() })!;
    const first = pick();
    expect(first.difficulty).toBe(2);
    src.markSeen("me", first.id);
    // The only ★2 is seen; unseen ★1s exist, so no repeat yet.
    for (let i = 0; i < 3; i++) {
      const q = pick();
      expect(q.id).not.toBe(first.id);
      src.markSeen("me", q.id);
    }
    // Now everything is seen: repeat the closest tier rather than give up.
    expect(pick().difficulty).toBe(2);
  });

  it("on easy rungs, brings back an easy question from days ago before jumping to a hard one", () => {
    const src = setup({ 1: 1, 4: 1 });
    const db = (src as unknown as { db: import("node:sqlite").DatabaseSync }).db;
    const pick = () => src.pick({ profileIds: ["me"], categories: ["history"], difficulty: 1, exclude: new Set() })!;
    const seenAgo = (ms: number) =>
      db.prepare("INSERT OR REPLACE INTO seen_questions (profile_id, question_id, last_seen_at) VALUES ('me', 'q1-0', ?)").run(Date.now() - ms);
    seenAgo(60 * 60 * 1000); // seen an hour ago: too soon, so the unseen ★4 comes up
    expect(pick().id).toBe("q4-0");
    seenAgo(3 * 24 * 60 * 60 * 1000); // seen three days ago: the easy repeat wins
    expect(pick().id).toBe("q1-0");
  });

  it("keeps rulers capped even when the easy non-ruler pool is used up", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO categories (id, name, icon, color) VALUES ('history', 'History', 'x', '#000000')").run();
    const ins = db.prepare(
      "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, pack, norm_key, content_hash, created_at, updated_at) VALUES (?, 'history', ?, ?, 'a', '[\"b\",\"c\",\"d\"]', '', 't', ?, '', 0, 0)",
    );
    ins.run("gen-wd-leaders-history-country-x", 3, "X led which country?", "ruler");
    ins.run("battle-3", 4, "Battle?", "battle");
    const src = new SqliteQuestionSource(db);
    const pick = () => src.pick({ profileIds: ["me"], categories: ["history"], difficulty: 3, exclude: new Set() })!;
    const spy = vi.spyOn(Math, "random");
    try {
      spy.mockReturnValue(0.9); // roll says "regular question"
      expect(pick().id).toBe("battle-3"); // one tier up beats an on-tier ruler
      spy.mockReturnValue(0.38); // roll says "ruler"
      expect(pick().id).toBe("gen-wd-leaders-history-country-x");
      // Easy rungs never get a ruler, even on a "ruler" roll.
      expect(src.pick({ profileIds: ["me"], categories: ["history"], difficulty: 2, exclude: new Set() })!.id).toBe("battle-3");
    } finally {
      spy.mockRestore();
    }
  });

  it("in a group, avoids questions ANY player has seen", () => {
    const src = setup({ 1: 2 });
    const a = src.pick({ profileIds: ["amy"], categories: ["history"], difficulty: 1, exclude: new Set() })!;
    src.markSeen("amy", a.id);
    for (let i = 0; i < 10; i++) {
      expect(src.pick({ profileIds: ["josh", "amy"], categories: ["history"], difficulty: 1, exclude: new Set() })!.id).not.toBe(a.id);
    }
  });
});

describe("questions that give away their answer", () => {
  it("catches the answer spelled out in the question", async () => {
    const { givesAwayAnswer } = await import("./content.ts");
    expect(givesAwayAnswer("In what year did the Gothic War of 376–382 end?", "382")).toBe(true);
    expect(givesAwayAnswer("Andorra la Vella is the capital of which country?", "Andorra")).toBe(true);
    expect(givesAwayAnswer("What is the capital of France?", "Paris")).toBe(false);
  });
  it("catches a shared name the wrong answers don't have", async () => {
    const { sharedNameWords, hasWords } = await import("./content.ts");
    const shared = sharedNameWords("Who was the father of Frederik IX of Denmark?", "Christian X of Denmark");
    expect(shared).toEqual(["denmark"]);
    expect(hasWords("Frederick VIII of Denmark", shared)).toBe(true);
    expect(hasWords("Louis XV of France", shared)).toBe(false);
    // Everyday words like "city" don't count.
    expect(sharedNameWords("In which city was Lana Del Rey born?", "New York City")).toEqual([]);
  });
});

describe("blurbed questions", () => {
  it("swaps an unblurbed imported pick for a blurbed one, never for a generated one", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO categories (id, name, icon, color) VALUES ('history', 'History', 'x', '#000000')").run();
    const add = db.prepare(
      "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, pack, norm_key, content_hash, created_at, updated_at) VALUES (?, 'history', 2, ?, 'a', '[\"b\",\"c\",\"d\"]', ?, 't', ?, '', 0, 0)",
    );
    for (let i = 0; i < 5; i++) add.run(`bare-${i}`, `bare ${i}`, "", `bare${i}`);
    add.run("blurbed", "blurbed", "because", "blurbed");
    const src = new SqliteQuestionSource(db);
    for (let i = 0; i < 20; i++) expect(src.pick({ profileIds: [], categories: ["history"], difficulty: 2, exclude: new Set() })?.id).toBe("blurbed");
  });
});
