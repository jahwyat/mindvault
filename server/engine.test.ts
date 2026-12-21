import { describe, expect, it } from "vitest";
import { LADDER, readTimeMs, speedBonus } from "../shared/ladder.ts";
import { RunEngine } from "./engine.ts";
import type { QuestionSource, StoredQuestion } from "./questions.ts";

function fakeSource(perDifficulty = 5): QuestionSource {
  const pool: StoredQuestion[] = [];
  for (let d = 1; d <= 5; d++)
    for (let i = 0; i < perDifficulty; i++)
      pool.push({ id: `q${d}-${i}`, categoryId: "science", difficulty: d, text: `Q${d}.${i}?`, correct: "right", incorrect: ["w1", "w2", "w3"], explanation: "because" });
  return {
    pick: ({ difficulty, exclude }) => pool.find((q) => q.difficulty === difficulty && !exclude.has(q.id)) ?? null,
    markSeen: () => {},
    category: (id) => ({ id, name: id, icon: "x", color: "#000000" }),
  };
}

function setup() {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms: number) => (t += ms) };
  const engine = new RunEngine("run", "p", ["science"], fakeSource(), clock.now);
  let q = engine.start();
  const correctIdx = () => q.answers.indexOf("right");
  const wrongIdx = () => q.answers.findIndex((a) => a !== "right");
  return {
    engine,
    clock,
    // `ms` counts from when the answers appear, after the reading time.
    answerRight(ms = 1000) {
      clock.advance(readTimeMs(q.text) + ms);
      return engine.answer(correctIdx());
    },
    answerWrong(ms = 1000) {
      clock.advance(readTimeMs(q.text) + ms);
      return engine.answer(wrongIdx());
    },
    next() {
      q = engine.next();
      return q;
    },
    get q() {
      return q;
    },
  };
}

describe("ladder math", () => {
  it("speed bonus is full when fast and zero at the buzzer", () => {
    expect(speedBonus(0, 500)).toEqual({ amount: 10, tier: "lightning" });
    expect(speedBonus(0, LADDER[0].timeLimitMs).amount).toBe(0);
    expect(speedBonus(10, 1000).amount).toBe(20_000);
  });

  it("speed bonus stays small next to the ladder", () => {
    const maxBonus = LADDER.reduce((sum, _r, i) => sum + speedBonus(i, 0).amount, 0);
    expect(maxBonus).toBeLessThan(LADDER.at(-1)!.prize * 0.05);
  });
});

describe("RunEngine", () => {
  it("never leaks the correct answer before answering and shuffles 4 options", () => {
    const { q } = setup();
    expect(q.answers).toHaveLength(4);
    expect(JSON.stringify(q)).not.toContain("correct");
  });

  it("wins the million with a perfect run", () => {
    const s = setup();
    for (let i = 0; i < LADDER.length; i++) {
      const r = s.answerRight(1000);
      expect(r.correct).toBe(true);
      if (i < LADDER.length - 1) s.next();
    }
    expect(s.engine.outcome).toBe("won");
    expect(s.engine.ladderWinnings).toBe(1_000_000);
    expect(s.engine.payout).toBeGreaterThan(1_000_000);
  });

  it("all or nothing: a wrong answer forfeits the ladder but keeps speed bonuses", () => {
    const s = setup();
    for (let i = 0; i < 9; i++) {
      s.answerRight();
      s.next();
    }
    const bonus = s.engine.speedBonusTotal;
    expect(bonus).toBeGreaterThan(0);
    s.answerWrong();
    expect(s.engine.outcome).toBe("wrong");
    expect(s.engine.ladderWinnings).toBe(0);
    expect(s.engine.payout).toBe(bonus);
  });

  it("treats a late answer as a timeout even if correct", () => {
    const s = setup();
    const r = s.answerRight(LADDER[0].timeLimitMs + 5_000);
    expect(r.correct).toBe(false);
    expect(r.timedOut).toBe(true);
    expect(s.engine.outcome).toBe("timeout");
  });

  it("has no way to walk away or use lifelines", () => {
    const s = setup();
    expect("cashOut" in s.engine).toBe(false);
    expect("useFifty" in s.engine).toBe(false);
    expect(s.engine.view()).not.toHaveProperty("lifelines");
  });

  it("tracks the longest run of consecutive lightning answers", () => {
    const s = setup();
    for (const ms of [500, 500, 500, 9_000, 500]) {
      s.answerRight(ms);
      s.next();
    }
    expect(s.engine.bestLightningStreak).toBe(3);
    expect(s.engine.lightningStreak).toBe(1);
  });

  it("abandoning a run at any point forfeits the ladder", () => {
    const a = setup();
    a.answerRight();
    a.engine.abandon();
    expect(a.engine.outcome).toBe("timeout");
    expect(a.engine.ladderWinnings).toBe(0);

    const b = setup();
    b.engine.abandon();
    expect(b.engine.outcome).toBe("timeout");
  });
});

describe("reading time", () => {
  it("gives 1-3 seconds to read, and the clock only starts after it", () => {
    expect(readTimeMs("Short?")).toBe(1000);
    expect(readTimeMs("x".repeat(400))).toBe(3000);
    let t = 0;
    const engine = new RunEngine("r", "p", ["science"], fakeSource(), () => t);
    const q = engine.start();
    expect(() => engine.answer(0)).toThrow(/aren't open yet/);
    t += readTimeMs(q.text) + LADDER[0].timeLimitMs - 100; // nearly the whole answer clock, after reading
    expect(engine.answer(q.answers.indexOf("right")).timedOut).toBe(false);
  });
});
