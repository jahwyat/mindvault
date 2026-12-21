import { describe, expect, it } from "vitest";
import { LADDER, readTimeMs } from "../shared/ladder.ts";
import { openDb } from "./db.ts";
import { RunEngine } from "./engine.ts";
import { buyLifeline, crowdPoll, lifelineCounts, pickClue, spendLifeline } from "./lifelines.ts";
import { createProfile } from "./profiles.ts";
import type { QuestionSource, StoredQuestion } from "./questions.ts";

function fakeSource(): QuestionSource {
  const pool: StoredQuestion[] = [];
  for (let d = 1; d <= 5; d++)
    for (let i = 0; i < 5; i++)
      pool.push({ id: `q${d}-${i}`, categoryId: "science", difficulty: d, text: `Q${d}.${i}?`, correct: "right", incorrect: ["w1", "w2", "w3"], explanation: "because" });
  return {
    pick: ({ difficulty, exclude }) => pool.find((q) => q.difficulty === difficulty && !exclude.has(q.id)) ?? null,
    markSeen: () => {},
    category: (id) => ({ id, name: id, icon: "x", color: "#000000" }),
  };
}
const free = () => {};
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "no error";
};

describe("lifelines in a run", () => {
  const setup = () => {
    let t = 1_000_000;
    const clock = { now: () => t, advance: (ms: number) => (t += ms) };
    const engine = new RunEngine("run", "p", ["science"], fakeSource(), clock.now);
    const q = engine.start();
    clock.advance(readTimeMs(q.text)); // past the reading time: answers are open
    return { engine, clock, q, right: q.answers.indexOf("right") };
  };

  it("50/50 only ever takes out wrong answers", () => {
    const { engine, right } = setup();
    const a = engine.lifeline("fifty", free);
    expect(a.removed).toHaveLength(2);
    expect(a.removed).not.toContain(right);
  });

  it("solo allows one lifeline per question", () => {
    const { engine } = setup();
    engine.lifeline("hint", free);
    expect(err(() => engine.lifeline("remove", free))).toMatch(/One lifeline per question/);
    expect(err(() => engine.lifeline("hint", free))).toMatch(/One lifeline per question/);
  });

  it("allows three lifelines per run", () => {
    let { engine, clock, q } = setup();
    for (let i = 0; i < 3; i++) {
      engine.lifeline("time", free);
      expect(engine.answer(q.answers.indexOf("right")).correct).toBe(true);
      q = engine.next();
      clock.advance(readTimeMs(q.text));
    }
    expect(engine.view().lifelinesLeft).toBe(0);
    expect(err(() => engine.lifeline("hint", free))).toMatch(/all 3 lifelines/);
  });

  it("doesn't charge you when the lifeline can't be used", () => {
    const { engine } = setup();
    let paid = 0;
    engine.lifeline("remove", () => paid++);
    expect(err(() => engine.lifeline("time", () => paid++))).toMatch(/One lifeline per question/);
    expect(paid).toBe(1);
  });

  it("Extra Time really extends the clock", () => {
    const { engine, clock, right } = setup();
    engine.lifeline("time", free);
    clock.advance(LADDER[0].timeLimitMs + 20_000);
    expect(engine.answer(right).correct).toBe(true);
  });

  it("Double Dip turns a wrong first guess into a second try", () => {
    const { engine, q, right } = setup();
    engine.lifeline("double", free);
    const wrong = q.answers.findIndex((x) => x !== "right");
    const first = engine.answer(wrong);
    expect(first.retry).toBe(true);
    expect(engine.status).toBe("question");
    expect(err(() => engine.answer(wrong))).toMatch(/invalid answer/);
    expect(engine.answer(right).correct).toBe(true);
  });

  it("Skip serves a different question at the same rung", () => {
    const { engine, q } = setup();
    const e = engine.lifeline("skip", free);
    expect(e.question!.id).not.toBe(q.id);
    expect(e.question!.rungIndex).toBe(0);
    expect(engine.lifeline("hint", free).hint).toBeTruthy(); // the new question gets its own lifeline
  });
});

describe("hints and the crowd", () => {
  const q = (correct: string, text = "Q?", incorrect = ["Oslo", "Rome", "Lima"]): StoredQuestion => ({ id: "x", categoryId: "c", difficulty: 3, text, correct, incorrect, explanation: "" });
  const cases: [string, string, string[]][] = [
    ["1743", "In what year was Thomas Jefferson born?", ["1735", "1751", "1762"]],
    ["April 13, 1743", "When was he born?", ["May 2, 1745", "October 9, 1743", "January 30, 1760"]],
    ["Paris", "Capital of France?", ["Oslo", "Rome", "Lima"]],
    ["Paris", "Capital of France?", ["Prague", "Rome", "Lima"]],
    ["Canberra", "Capital of Australia?", ["Sydney", "Melbourne", "Perth"]],
    ["331 BC", "In what year was the battle?", ["333 BC", "301 BC", "479 BC"]],
    ["206", "How many bones are in the adult human body?", ["212", "198", "230"]],
    ["The Great Gatsby", "Which novel?", ["Moby-Dick", "Ulysses", "Middlemarch"]],
  ];
  it("always fits a wrong answer too, so it never hands the answer over", () => {
    for (const [correct, text, incorrect] of cases) {
      for (let i = 0; i < 25; i++) {
        const clue = pickClue(q(correct, text, incorrect), () => i / 25);
        const left = [correct, ...incorrect].filter((o) => clue.fits(o));
        expect(clue.fits(correct), clue.text).toBe(true);
        expect(left.length, `${correct}: ${clue.text}`).toBeGreaterThanOrEqual(2);
        expect(clue.text).not.toContain(correct);
      }
    }
  });
  it("leaves exactly one decoy when it can", () => {
    // Paris shares its first letter with Prague (and nothing else): a fair 50/50, not a giveaway.
    const fair = Array.from({ length: 25 }, (_, i) => pickClue(q("Paris", "Q?", ["Prague", "Rome", "Lima"]), () => i / 25));
    for (const h of fair) expect(["Paris", "Prague", "Rome", "Lima"].filter((o) => h.fits(o)).length).toBe(2);
    // Here only Paris starts with P, so that clue is off the table.
    const solo = Array.from({ length: 25 }, (_, i) => pickClue(q("Paris", "Q?", ["Oslo", "Rome", "Lima"]), () => i / 25).text);
    expect(solo).not.toContain('It starts with "P".');
  });
  it("crowd votes add up to 100 and skip removed answers", () => {
    const poll = crowdPoll(2, 1, new Set([3]));
    expect(poll.reduce((s, v) => s + v, 0)).toBe(100);
    expect(poll[3]).toBe(0);
  });
});

describe("lifeline inventory", () => {
  it("buys with balance and spends one at a time", () => {
    const db = openDb(":memory:");
    const { profile } = createProfile(db, "Josh", "4821", "PC");
    db.prepare("UPDATE profiles SET balance = 300000 WHERE id = ?").run(profile.id);
    buyLifeline(db, profile.id, "fifty", 2);
    expect(lifelineCounts(db, profile.id).fifty).toBe(2);
    expect(err(() => buyLifeline(db, profile.id, "fifty", 1))).toMatch(/Not enough money/);
    spendLifeline(db, profile.id, "fifty");
    spendLifeline(db, profile.id, "fifty");
    expect(err(() => spendLifeline(db, profile.id, "fifty"))).toMatch(/don't have/);
  });
});
