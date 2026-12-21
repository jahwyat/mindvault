import { afterEach, describe, expect, it, vi } from "vitest";
import { VS_EXPIRY_MS, VS_QUESTIONS } from "../shared/social.ts";
import { openDb } from "./db.ts";
import { friendRequest, friendRespond, friendsState } from "./friends.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { SqliteQuestionSource } from "./questions.ts";
import { answer, cancel, challenge, listMatches, nextQuestion, respond } from "./vs.ts";

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(Date.UTC(2026, 9, 9, 18)));
  const db = openDb(":memory:");
  db.prepare("INSERT INTO categories (id, name, icon, color, sort) VALUES ('science', 'Science', 'x', '#000', 0)").run();
  const ins = db.prepare(
    `INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, status, pack, norm_key, content_hash, created_at, updated_at)
     VALUES (?, 'science', ?, ?, 'right', '["w1","w2","w3"]', 'because', 'approved', 'test', ?, 'h', 0, 0)`,
  );
  for (let d = 1; d <= 5; d++) for (let i = 0; i < 4; i++) ins.run(`q${d}-${i}`, d, `Question ${d}.${i}?`, `k${d}-${i}`);
  const source = new SqliteQuestionSource(db);
  const josh = createProfile(db, "Josh", "1111", "PC").profile.id;
  const henry = createProfile(db, "Henry", "2222", "PC").profile.id;
  db.prepare("UPDATE profiles SET balance = 100000").run();
  return { db, source, josh, henry };
}
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "no error";
};

/** Play all 10: answer right after `ms` (or wrong), returning total points. */
function play(s: ReturnType<typeof setup>, who: string, id: string, ms: number, right = true) {
  let total = 0;
  for (let i = 0; i < VS_QUESTIONS; i++) {
    const q = nextQuestion(s.db, s.source, who, id)!;
    vi.setSystemTime(new Date(q.opensAt + ms));
    const pick = right ? q.question.answers.indexOf("right") : q.question.answers.findIndex((a) => a !== "right");
    total = answer(s.db, who, id, pick).totalPoints;
  }
  return total;
}

describe("friends", () => {
  it("request, accept, and compare", () => {
    const s = setup();
    friendRequest(s.db, s.josh, "henry");
    expect(friendsState(s.db, s.henry).incoming.map((p) => p.name)).toEqual(["Josh"]);
    friendRespond(s.db, s.henry, s.josh, true);
    const f = friendsState(s.db, s.josh);
    expect(f.friends.map((x) => x.name)).toEqual(["Henry"]);
    expect(f.friends[0].record).toEqual({ wins: 0, losses: 0, ties: 0 });
    expect(err(() => friendRequest(s.db, s.josh, "Nobody"))).toMatch(/No player/);
  });
});

describe("VS", () => {
  const friends = (s: ReturnType<typeof setup>) => (friendRequest(s.db, s.josh, "Henry"), friendRespond(s.db, s.henry, s.josh, true));

  it("only friends can be challenged", () => {
    const s = setup();
    expect(err(() => challenge(s.db, s.source, s.josh, s.henry, 0, []))).toMatch(/only challenge friends/);
  });

  it("a $50K wager: both stakes held, faster player takes the $100K pot", () => {
    const s = setup();
    friends(s);
    const m = challenge(s.db, s.source, s.josh, s.henry, 50_000, []);
    expect(getProfile(s.db, s.josh)!.balance).toBe(50_000);
    expect(m.status).toBe("pending");
    expect(err(() => nextQuestion(s.db, s.source, s.henry, m.id))).toMatch(/Accept the challenge first/);
    respond(s.db, s.henry, m.id, true);
    expect(getProfile(s.db, s.henry)!.balance).toBe(50_000);
    const joshPts = play(s, s.josh, m.id, 1_000);
    const henryPts = play(s, s.henry, m.id, 9_000);
    expect(joshPts).toBeGreaterThan(henryPts);
    const [done] = listMatches(s.db, s.josh);
    expect(done.status).toBe("done");
    expect(done.winner).toBe("you");
    expect(done.payout).toBe(100_000);
    expect(getProfile(s.db, s.josh)!.balance).toBe(150_000);
    expect(getProfile(s.db, s.henry)!.balance).toBe(50_000);
    expect(friendsState(s.db, s.josh).friends[0].record.wins).toBe(1);
  });

  it("the other score stays hidden until both have played", () => {
    const s = setup();
    friends(s);
    const m = challenge(s.db, s.source, s.josh, s.henry, 0, []);
    respond(s.db, s.henry, m.id, true);
    play(s, s.josh, m.id, 2_000);
    const henrysView = listMatches(s.db, s.henry)[0];
    expect(henrysView.them.finished).toBe(true);
    expect(henrysView.them.points).toBe(0);
    expect(henrysView.them.perQuestion).toBeNull();
  });

  it("declining or cancelling refunds; can't wager money you don't have", () => {
    const s = setup();
    friends(s);
    expect(err(() => challenge(s.db, s.source, s.josh, s.henry, 500_000, []))).toMatch(/Not enough money/);
    const a = challenge(s.db, s.source, s.josh, s.henry, 20_000, []);
    respond(s.db, s.henry, a.id, false);
    expect(getProfile(s.db, s.josh)!.balance).toBe(100_000);
    const b = challenge(s.db, s.source, s.josh, s.henry, 20_000, []);
    cancel(s.db, s.josh, b.id);
    expect(getProfile(s.db, s.josh)!.balance).toBe(100_000);
  });

  it("if only one player finishes before it expires, they win by forfeit", () => {
    const s = setup();
    friends(s);
    const m = challenge(s.db, s.source, s.josh, s.henry, 10_000, []);
    respond(s.db, s.henry, m.id, true);
    play(s, s.josh, m.id, 3_000, false);
    vi.setSystemTime(new Date(Date.now() + VS_EXPIRY_MS + 1000));
    const [done] = listMatches(s.db, s.josh);
    expect(done.winner).toBe("you");
    expect(getProfile(s.db, s.josh)!.balance).toBe(110_000);
  });
});
