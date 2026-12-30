import { afterEach, describe, expect, it, vi } from "vitest";
import { VS_EXPIRY_MS, VS_QUESTIONS } from "../shared/social.ts";
import { openDb } from "./db.ts";
import { friendRequest, friendRespond, friendsState } from "./friends.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { SqliteQuestionSource } from "./questions.ts";
import { answer, cancel, challenge, listMatches, nextQuestion, respond, vsInbox } from "./vs.ts";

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

  it("the winner earns $50K per correct answer and the loser loses nothing", () => {
    const s = setup();
    friends(s);
    const m = challenge(s.db, s.source, s.josh, s.henry, 0, []);
    expect(err(() => nextQuestion(s.db, s.source, s.henry, m.id))).toMatch(/Accept the challenge first/);
    respond(s.db, s.henry, m.id, true);
    const joshPts = play(s, s.josh, m.id, 1_000);
    const henryPts = play(s, s.henry, m.id, 9_000);
    expect(joshPts).toBeGreaterThan(henryPts);
    const [done] = listMatches(s.db, s.josh);
    expect(done.status).toBe("done");
    expect(done.winner).toBe("you");
    expect(done.prize).toBe(500_000);
    expect(listMatches(s.db, s.henry)[0].prize).toBe(0);
    expect(getProfile(s.db, s.josh)!.balance).toBe(600_000);
    expect(getProfile(s.db, s.henry)!.balance).toBe(100_000);
    expect(friendsState(s.db, s.josh).friends[0].record.wins).toBe(1);
  });

  it("prizes stop at $1.5M in 24 hours, then start again", () => {
    const s = setup();
    friends(s);
    const win = () => {
      const m = challenge(s.db, s.source, s.josh, s.henry, 0, []);
      respond(s.db, s.henry, m.id, true);
      play(s, s.josh, m.id, 1_000);
      play(s, s.henry, m.id, 1_000, false);
      return listMatches(s.db, s.josh).find((x) => x.id === m.id)!.prize;
    };
    expect([win(), win(), win(), win()]).toEqual([500_000, 500_000, 500_000, 0]);
    vi.setSystemTime(new Date(Date.now() + 86_400_000 + 1000));
    expect(win()).toBe(500_000);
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

  it("declined and cancelled challenges pay nobody", () => {
    const s = setup();
    friends(s);
    respond(s.db, s.henry, challenge(s.db, s.source, s.josh, s.henry, 0, []).id, false);
    cancel(s.db, s.josh, challenge(s.db, s.source, s.josh, s.henry, 0, []).id);
    expect(listMatches(s.db, s.josh).map((m) => m.status).sort()).toEqual(["cancelled", "declined"]);
    expect(getProfile(s.db, s.josh)!.balance).toBe(100_000);
  });

  it("website wagers pay the pot and no prize; the app never sends or sees them", () => {
    const s = setup();
    friends(s);
    expect(challenge(s.db, s.source, s.josh, s.henry, 50_000, [], true).wager).toBe(0);
    const m = challenge(s.db, s.source, s.josh, s.henry, 50_000, []);
    expect(listMatches(s.db, s.henry, true).map((x) => x.wager)).toEqual([0]);
    expect([vsInbox(s.db, s.henry), vsInbox(s.db, s.henry, true)]).toEqual([2, 1]);
    respond(s.db, s.henry, m.id, true);
    play(s, s.josh, m.id, 1_000);
    play(s, s.henry, m.id, 1_000, false);
    const done = listMatches(s.db, s.josh).find((x) => x.id === m.id)!;
    expect([done.payout, done.prize]).toEqual([100_000, 0]);
    expect(getProfile(s.db, s.josh)!.balance).toBe(150_000);
  });

  it("if only one player finishes before it expires, they win by forfeit", () => {
    const s = setup();
    friends(s);
    const m = challenge(s.db, s.source, s.josh, s.henry, 0, []);
    respond(s.db, s.henry, m.id, true);
    play(s, s.josh, m.id, 3_000);
    vi.setSystemTime(new Date(Date.now() + VS_EXPIRY_MS + 1000));
    const [done] = listMatches(s.db, s.josh);
    expect(done.winner).toBe("you");
    expect(getProfile(s.db, s.josh)!.balance).toBe(600_000);
  });
});
