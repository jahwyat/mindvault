import { describe, expect, it, vi } from "vitest";
import { openDb } from "./db.ts";
import { authenticate, createProfile, loginWithPin, signOutOthers } from "./profiles.ts";
import { initPasskeys, listPasskeys } from "./passkeys.ts";
import { blockPlayer, blockedList, deleteAccount, isBlocked, nameAllowed, reportPlayer, setBanned, unblockPlayer } from "./safety.ts";
import { friendRequest, friendsState } from "./friends.ts";
import { cancel } from "./vs.ts";
import { RunManager } from "./runs.ts";
import { RoomManager } from "./coop.ts";

type DB = ReturnType<typeof openDb>;
const setup = () => {
  const db = openDb(":memory:");
  initPasskeys(db);
  const make = (n: string) => createProfile(db, n, "4821", "PC").profile.id;
  return { db, josh: make("Zebulon"), amy: make("Amy") };
};
const balance = (db: DB, id: string) => (db.prepare("SELECT balance FROM profiles WHERE id = ?").get(id) as { balance: number }).balance;
const match = (db: DB, id: string, challenger: string, opponent: string, status: string) =>
  db.prepare("INSERT INTO vs_matches (id, challenger, opponent, wager, categories, questions, status, created_at) VALUES (?, ?, ?, 5000, '[]', '[]', ?, 1)").run(id, challenger, opponent, status);

/** Every text cell of every table that mentions any of the needles. */
const mentions = (db: DB, needles: string[]) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).flatMap(({ name }) =>
    db
      .prepare(`SELECT * FROM "${name}"`)
      .all()
      .filter((row) => Object.values(row as object).some((v) => typeof v === "string" && needles.some((n) => v.includes(n))))
      .map(() => name),
  );

describe("names", () => {
  it("allows swearing and jokes, refuses only hard slurs however they're spaced", () => {
    for (const ok of ["shitlord", "Big Ass Larry", "Niger Explorer", "Dick", "fuck this quiz"]) expect(nameAllowed(ok)).toBe(true);
    for (const bad of ["nigger", "N1 gg3r", "F.a.g.g.o.t"]) expect(nameAllowed(bad)).toBe(false);
  });
});

describe("blocking", () => {
  it("gives the friendship back on unblock, once neither side is blocking", () => {
    const { db, josh, amy } = setup();
    db.prepare("INSERT INTO friends (requester, addressee, status, created_at) VALUES (?, ?, 'accepted', 1)").run(josh, amy);
    blockPlayer(db, josh, amy);
    blockPlayer(db, josh, amy); // a second tap mustn't forget they were friends
    blockPlayer(db, amy, josh);
    unblockPlayer(db, josh, amy);
    expect(friendsState(db, josh).friends).toEqual([]);
    unblockPlayer(db, amy, josh);
    expect(friendsState(db, josh).friends).toHaveLength(1);
    expect(friendsState(db, amy).friends).toHaveLength(1);
  });

  it("doesn't make friends of people who weren't", () => {
    const { db, josh, amy } = setup();
    blockPlayer(db, josh, amy);
    unblockPlayer(db, josh, amy);
    expect(friendsState(db, josh).friends).toEqual([]);
  });

  it("ends the friendship, refunds open wagers and stops new requests either way", () => {
    const { db, josh, amy } = setup();
    db.prepare("INSERT INTO friends (requester, addressee, status, created_at) VALUES (?, ?, 'accepted', 1)").run(josh, amy);
    match(db, "m1", amy, josh, "pending");
    blockPlayer(db, josh, amy);
    expect(isBlocked(db, amy, josh)).toBe(true);
    expect(balance(db, amy)).toBe(5000);
    expect(friendsState(db, josh).friends).toEqual([]);
    friendRequest(db, amy, "Zebulon");
    friendRequest(db, josh, "Amy");
    expect(friendsState(db, josh).incoming).toEqual([]);
    expect(friendsState(db, amy).incoming).toEqual([]);
    expect(blockedList(db, josh)).toEqual([{ id: amy, name: "Amy" }]);
    expect(blockedList(db, amy)).toEqual([]);
    unblockPlayer(db, josh, amy);
    expect(isBlocked(db, josh, amy)).toBe(false);
  });
});

describe("reports", () => {
  it("keeps the name as it was, once per reason", () => {
    const { db, josh, amy } = setup();
    reportPlayer(db, josh, amy, "Name");
    reportPlayer(db, josh, amy, "Name");
    expect(db.prepare("SELECT reason, name_then FROM player_reports").all().map((r) => ({ ...r }))).toEqual([{ reason: "Name", name_then: "Amy" }]);
    expect(() => reportPlayer(db, josh, josh, "Name")).toThrow();
  });
});

describe("deleting an account", () => {
  it("leaves no trace and returns the other player's stake", () => {
    const { db, josh, amy } = setup();
    db.prepare("INSERT INTO categories (id, name, icon, color) VALUES ('c', 'C', 'x', '#000')").run();
    db.prepare("INSERT INTO friends (requester, addressee, status, created_at) VALUES (?, ?, 'accepted', 1)").run(josh, amy);
    match(db, "m1", amy, josh, "pending");
    match(db, "m2", josh, amy, "active");
    db.prepare("INSERT INTO vs_answers (match_id, profile_id, idx, question_id, answers, correct_index, opens_at, deadline) VALUES ('m2', ?, 0, 'q', '[]', 0, 1, 2)").run(amy);
    db.prepare("INSERT INTO runs VALUES ('r', ?, '[]', 1, 2, 'lost', 0, 0, 0, 0, 'solo', NULL)").run(josh);
    db.prepare("INSERT INTO run_answers VALUES ('r', 0, 'q', 1, 0, 9)").run();
    db.prepare("INSERT INTO seen_questions VALUES (?, 'q', 1, 1)").run(josh);
    db.prepare("INSERT INTO question_reports (question_id, profile_id, reason, created_at) VALUES ('q', ?, 'wrong', 1)").run(josh);
    db.prepare("INSERT INTO question_submissions (profile_id, category_id, text, correct, incorrect, status, created_at) VALUES (?, 'c', 't?', 'a', '[]', 'approved', 1)").run(josh);
    db.prepare(
      "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, pack, norm_key, content_hash, created_at, updated_at) VALUES ('community-1', 'c', 1, 't?', 'a', '[]', 'Because. (Written by Zebulon.)', 'community', 'k', 'h', 1, 1)",
    ).run();
    reportPlayer(db, josh, amy, "Name");
    reportPlayer(db, amy, josh, "Picture");
    blockPlayer(db, amy, josh);
    deleteAccount(db, josh);
    expect(mentions(db, [josh, "Zebulon"])).toEqual([]);
    expect(balance(db, amy)).toBeGreaterThanOrEqual(5000);
    expect(db.prepare("SELECT status, explanation FROM questions WHERE id = 'community-1'").get()).toMatchObject({ status: "retired", explanation: "Because." });
  });
});

describe("gaming the wagers", () => {
  const answered = (db: DB, matchId: string, who: string) =>
    db.prepare("INSERT INTO vs_answers (match_id, profile_id, idx, question_id, answers, correct_index, opens_at, deadline) VALUES (?, ?, 0, 'q', '[]', 0, 1, 2)").run(matchId, who);
  const status = (db: DB, id: string) => (db.prepare("SELECT status FROM vs_matches WHERE id = ?").get(id) as { status: string }).status;

  it("blocking doesn't get you out of a match that's on", () => {
    const { db, josh, amy } = setup();
    match(db, "live", amy, josh, "active");
    match(db, "played", josh, amy, "pending");
    answered(db, "played", josh);
    blockPlayer(db, josh, amy);
    expect([status(db, "live"), status(db, "played")]).toEqual(["active", "pending"]);
    expect(balance(db, josh)).toBe(0);
  });

  it("you can't play first and then take the challenge back", () => {
    const { db, josh, amy } = setup();
    match(db, "played", josh, amy, "pending");
    answered(db, "played", josh);
    expect(() => cancel(db, josh, "played")).toThrow();
  });
});

describe("an account removed while its run is going", () => {
  it("doesn't crash the sweep that tidies runs up", () => {
    vi.useFakeTimers();
    const { db, josh } = setup();
    const q = { id: "q", categoryId: "c", difficulty: 1, text: "Which?", correct: "a", incorrect: ["b", "c", "d"], explanation: "" };
    const source = { pick: () => q, markSeen: () => {}, category: () => ({ id: "c", name: "C", icon: "x", color: "#000" }) };
    new RunManager(db, source as never).start(josh, ["c"]);
    deleteAccount(db, josh);
    expect(() => vi.advanceTimersByTime(20 * 60_000)).not.toThrow();
    vi.useRealTimers();
  });
});

describe("the game's live connection", () => {
  const fake = () => {
    const on: Record<string, ((x?: unknown) => void)[]> = {};
    const s = { OPEN: 1, readyState: 1, closed: false, send: () => {}, ping: () => {}, close: () => void (s.closed = true), on: (e: string, f: (x?: unknown) => void) => void (on[e] ??= []).push(f) };
    return { s, say: (m: unknown) => on.message.forEach((f) => f(JSON.stringify(m))) };
  };
  const rooms = () => new RoomManager(setup().db, {} as never);

  it("hangs up on a wrong room code, so codes can't be tried one after another", () => {
    const { s, say } = fake();
    const { db, josh } = setup();
    const token = createProfile(db, "Guesser", "1111", "x").token;
    const id = (db.prepare("SELECT id FROM profiles WHERE name = 'Guesser'").get() as { id: string }).id;
    new RoomManager(db, {} as never).attach(s as never);
    say({ type: "hello", id, token, room: "ZZZZ" });
    expect(s.closed).toBe(true);
    expect(josh).toBeTruthy();
  });

  it("hangs up on a socket that never says who it is, or that floods", () => {
    vi.useFakeTimers();
    const silent = fake(), loud = fake();
    const r = rooms();
    r.attach(silent.s as never);
    r.attach(loud.s as never);
    for (let i = 0; i < 100; i++) loud.say({ type: "noise" });
    expect(loud.s.closed).toBe(true);
    expect(silent.s.closed).toBe(false);
    vi.advanceTimersByTime(11_000);
    expect(silent.s.closed).toBe(true);
    vi.useRealTimers();
  });
});

describe("banning and signing out other devices", () => {
  it("shuts a banned player out of their session and their PIN, and keeps the name taken", () => {
    const { db } = setup();
    const eve = createProfile(db, "Eve", "2222", "x");
    setBanned(db, eve.profile.id, true);
    expect(authenticate(db, eve.profile.id, eve.token)).toBeNull();
    expect(() => loginWithPin(db, "Eve", "2222", "x", "1.2.3.4")).toThrow(/suspended/);
    expect(() => createProfile(db, "eve", "1111", "x")).toThrow();
    setBanned(db, eve.profile.id, false);
    expect(authenticate(db, eve.profile.id, eve.token)).toBe(eve.profile.id);
  });

  it("keeps only this device's key and passkey", () => {
    const { db } = setup();
    const mine = createProfile(db, "Kit", "3333", "phone");
    const theirs = loginWithPin(db, "Kit", "3333", "stranger", "5.5.5.5");
    for (const id of ["keep", "drop"]) db.prepare("INSERT INTO passkeys VALUES (?, ?, x'01', 0, '[]', 'd', 1)").run(id, mine.profile.id);
    signOutOthers(db, mine.profile.id, mine.token, "keep");
    expect(authenticate(db, mine.profile.id, mine.token)).toBe(mine.profile.id);
    expect(authenticate(db, mine.profile.id, theirs.token)).toBeNull();
    expect(listPasskeys(db, mine.profile.id).map((k) => k.id)).toEqual(["keep"]);
  });
});
