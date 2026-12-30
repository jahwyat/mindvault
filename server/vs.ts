// 1v1 VS: both players answer the same 10 questions whenever suits them; higher score wins.
// Wagers are taken from each player's balance when they commit (challenger on sending, opponent on
// accepting) and the winner takes the pot. Ties, declines and expiries refund.
// Matches without a wager pay the winner a prize. The iPhone app has no wagers: it can't send or see them.
import { pickedNote } from "./notes.ts";
import { randomUUID } from "node:crypto";
import { LATE_GRACE_MS, readTimeMs } from "../shared/ladder.ts";
import { VS_BASE_POINTS, VS_EXPIRY_MS, VS_PRIZE_DAILY_CAP, VS_PRIZE_PER_CORRECT, VS_QUESTIONS, VS_TIME_MS, type VsAnswerResult, type VsMatch, type VsQuestion, type VsSide } from "../shared/social.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { isFriend, playerCard } from "./friends.ts";
import { shuffle, type QuestionSource, type StoredQuestion } from "./questions.ts";

const RAMP = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
const MIN_WAGER = 1_000;

interface MatchRow {
  id: string;
  challenger: string;
  opponent: string;
  wager: number;
  prize: number;
  categories: string;
  questions: string;
  status: VsMatch["status"];
  created_at: number;
  accepted_at: number | null;
  finished_at: number | null;
  winner: string | null;
}
interface AnswerRow {
  idx: number;
  question_id: string;
  answers: string;
  correct_index: number;
  opens_at: number;
  deadline: number;
  answered_at: number | null;
  choice: number | null;
  correct: number;
  points: number;
}

const row = (db: DB, id: string) => db.prepare("SELECT * FROM vs_matches WHERE id = ?").get(id) as MatchRow | undefined;
const answersOf = (db: DB, matchId: string, who: string) =>
  db.prepare("SELECT * FROM vs_answers WHERE match_id = ? AND profile_id = ? ORDER BY idx").all(matchId, who) as unknown as AnswerRow[];
const credit = (db: DB, who: string, amount: number) => amount && db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(amount, who);
function debit(db: DB, who: string, amount: number) {
  if (!amount) return;
  const { balance } = db.prepare("SELECT balance FROM profiles WHERE id = ?").get(who) as { balance: number };
  if (balance < amount) throw new GameError("Not enough money for that wager.", 402, "insufficient_funds");
  db.prepare("UPDATE profiles SET balance = balance - ? WHERE id = ?").run(amount, who);
}

function question(db: DB, id: string): StoredQuestion {
  const q = db.prepare("SELECT id, category_id, difficulty, text, correct, incorrect, explanation FROM questions WHERE id = ?").get(id) as Record<string, string | number>;
  return { id: q.id as string, categoryId: q.category_id as string, difficulty: q.difficulty as number, text: q.text as string, correct: q.correct as string, incorrect: JSON.parse(q.incorrect as string), explanation: q.explanation as string };
}

// ---------------------------------------------------------------- challenge lifecycle

export function challenge(db: DB, source: QuestionSource, me: string, opponent: string, wager: number, categories: string[], fromApp = false): VsMatch {
  if (fromApp) wager = 0;
  if (opponent === me) throw new GameError("You can't challenge yourself.");
  if (!isFriend(db, me, opponent)) throw new GameError("You can only challenge friends.");
  const stake = Math.floor(Number(wager) || 0);
  if (stake < 0 || (stake > 0 && stake < MIN_WAGER)) throw new GameError(`Wagers start at $${MIN_WAGER.toLocaleString()}.`);
  let cats = (Array.isArray(categories) ? categories : []).filter((c) => typeof c === "string");
  // No pick means everything (the classic mix).
  if (!cats.length) cats = (db.prepare("SELECT id FROM categories").all() as { id: string }[]).map((c) => c.id);
  const used = new Set<string>();
  const ids: string[] = [];
  for (const d of RAMP) {
    const q = source.pick({ profileIds: [me, opponent], categories: cats, difficulty: d, exclude: used, avoidCategory: ids.length ? question(db, ids.at(-1)!).categoryId : undefined });
    if (!q) throw new GameError("Not enough questions in those categories.", 409);
    used.add(q.id);
    ids.push(q.id);
  }
  const id = randomUUID();
  tx(db, () => {
    debit(db, me, stake);
    db.prepare(
      `INSERT INTO vs_matches (id, challenger, opponent, wager, categories, questions, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    ).run(id, me, opponent, stake, JSON.stringify(cats), JSON.stringify(ids), Date.now());
  });
  return view(db, me, row(db, id)!);
}

export function respond(db: DB, me: string, id: string, accept: boolean): VsMatch {
  const m = row(db, id);
  if (!m || m.opponent !== me) throw new GameError("No such challenge.", 404);
  if (m.status !== "pending") throw new GameError("That challenge is no longer open.");
  tx(db, () => {
    if (accept) {
      debit(db, me, m.wager);
      db.prepare("UPDATE vs_matches SET status = 'active', accepted_at = ? WHERE id = ?").run(Date.now(), id);
    } else {
      credit(db, m.challenger, m.wager);
      db.prepare("UPDATE vs_matches SET status = 'declined', finished_at = ? WHERE id = ?").run(Date.now(), id);
    }
  });
  return view(db, me, row(db, id)!);
}

/** The challenger can take back a challenge nobody has accepted yet. */
export function cancel(db: DB, me: string, id: string): VsMatch {
  const m = row(db, id);
  if (!m || m.challenger !== me) throw new GameError("No such challenge.", 404);
  if (m.status !== "pending") throw new GameError("They already accepted.");
  // Otherwise you could play first and withdraw any challenge you scored badly on.
  if (answersOf(db, id, me).length) throw new GameError("You've started playing it, so it stands.");
  tx(db, () => {
    credit(db, me, m.wager);
    db.prepare("UPDATE vs_matches SET status = 'cancelled', finished_at = ? WHERE id = ?").run(Date.now(), id);
  });
  return view(db, me, row(db, id)!);
}

// ---------------------------------------------------------------- playing

function canPlay(m: MatchRow, me: string) {
  if (m.challenger !== me && m.opponent !== me) throw new GameError("No such match.", 404);
  // The challenger can get their questions in straight away; the opponent plays once they accept.
  if (m.status === "active") return;
  if (m.status === "pending" && m.challenger === me) return;
  throw new GameError(m.status === "pending" ? "Accept the challenge first." : "This match is over.");
}

/** Close out a question whose time ran out without an answer. */
function expireIfLate(db: DB, matchId: string, me: string, a: AnswerRow) {
  if (a.answered_at === null && Date.now() > a.deadline + LATE_GRACE_MS)
    db.prepare("UPDATE vs_answers SET answered_at = ?, correct = 0, points = 0 WHERE match_id = ? AND profile_id = ? AND idx = ?").run(a.deadline, matchId, me, a.idx);
}

export function nextQuestion(db: DB, source: QuestionSource, me: string, id: string): VsQuestion | null {
  const m = row(db, id);
  if (!m) throw new GameError("No such match.", 404);
  canPlay(m, me);
  let mine = answersOf(db, id, me);
  const open = mine.find((a) => a.answered_at === null);
  if (open) {
    expireIfLate(db, id, me, open);
    mine = answersOf(db, id, me);
  }
  const current = mine.find((a) => a.answered_at === null);
  const idx = current ? current.idx : mine.length;
  if (idx >= VS_QUESTIONS) return null;
  const q = question(db, (JSON.parse(m.questions) as string[])[idx]);
  let a = current;
  if (!a) {
    const answers = shuffle([q.correct, ...q.incorrect]);
    const opensAt = Date.now() + readTimeMs(q.text);
    db.prepare(
      `INSERT INTO vs_answers (match_id, profile_id, idx, question_id, answers, correct_index, opens_at, deadline, correct, points)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    ).run(id, me, idx, q.id, JSON.stringify(answers), answers.indexOf(q.correct), opensAt, opensAt + VS_TIME_MS);
    source.markSeen(me, q.id);
    a = answersOf(db, id, me).find((x) => x.idx === idx)!;
  }
  const cat = source.category(q.categoryId);
  return {
    index: idx,
    question: {
      id: q.id,
      rungIndex: idx,
      category: { id: cat.id, name: cat.name, icon: cat.icon, color: cat.color },
      difficulty: q.difficulty,
      text: q.text,
      answers: JSON.parse(a.answers),
      timeLimitMs: VS_TIME_MS,
    },
    opensAt: a.opens_at,
    deadline: a.deadline,
    serverNow: Date.now(),
    points: mine.reduce((s, x) => s + x.points, 0),
  };
}

export function answer(db: DB, me: string, id: string, choice: number | null): VsAnswerResult {
  const m = row(db, id);
  if (!m) throw new GameError("No such match.", 404);
  canPlay(m, me);
  const a = answersOf(db, id, me).find((x) => x.answered_at === null);
  if (!a) throw new GameError("No question waiting.");
  const now = Date.now();
  if (choice !== null && (!Number.isInteger(choice) || choice < 0 || choice > 3)) throw new GameError("invalid answer");
  if (choice !== null && now < a.opens_at - 250) throw new GameError("The answers aren't open yet.");
  const elapsed = Math.max(0, now - a.opens_at);
  const timedOut = choice === null || now > a.deadline + LATE_GRACE_MS;
  const correct = !timedOut && choice === a.correct_index;
  const points = correct ? VS_BASE_POINTS + Math.round(VS_BASE_POINTS * Math.max(0, 1 - elapsed / VS_TIME_MS)) : 0;
  db.prepare("UPDATE vs_answers SET answered_at = ?, choice = ?, correct = ?, points = ? WHERE match_id = ? AND profile_id = ? AND idx = ?").run(
    now,
    timedOut ? null : choice,
    correct ? 1 : 0,
    points,
    id,
    me,
    a.idx,
  );
  settleIfDone(db, id);
  const after = answersOf(db, id, me);
  const q = question(db, a.question_id);
  return {
    correct,
    timedOut,
    correctIndex: a.correct_index,
    explanation: q.explanation,
    pickedNote: !correct && !timedOut ? pickedNote(db, a.question_id, JSON.parse(a.answers)[choice!]) : undefined,
    points,
    totalPoints: after.reduce((s, x) => s + x.points, 0),
    done: after.length >= VS_QUESTIONS && after.every((x) => x.answered_at !== null),
    match: view(db, me, row(db, id)!),
  };
}

const finished = (db: DB, matchId: string, who: string) => {
  const a = answersOf(db, matchId, who);
  return a.length >= VS_QUESTIONS && a.every((x) => x.answered_at !== null);
};
const total = (db: DB, matchId: string, who: string) => answersOf(db, matchId, who).reduce((s, x) => s + x.points, 0);

/** What the winner of a regular match earns: per correct answer, within what's left of their 24-hour cap. */
function prizeFor(db: DB, matchId: string, winner: string) {
  const correct = answersOf(db, matchId, winner).filter((a) => a.correct).length;
  const { won } = db.prepare("SELECT COALESCE(SUM(prize), 0) won FROM vs_matches WHERE winner = ? AND finished_at > ?").get(winner, Date.now() - 86_400_000) as { won: number };
  return Math.max(0, Math.min(correct * VS_PRIZE_PER_CORRECT, VS_PRIZE_DAILY_CAP - won));
}

function settle(db: DB, m: MatchRow, winner: string | null) {
  tx(db, () => {
    const pot = m.wager * 2;
    const prize = winner && !m.wager ? prizeFor(db, m.id, winner) : 0;
    if (winner) credit(db, winner, pot + prize);
    else (credit(db, m.challenger, m.wager), credit(db, m.opponent, m.wager));
    db.prepare("UPDATE vs_matches SET status = 'done', winner = ?, prize = ?, finished_at = ? WHERE id = ?").run(winner, prize, Date.now(), m.id);
  });
}

function settleIfDone(db: DB, id: string) {
  const m = row(db, id)!;
  if (m.status !== "active" || !finished(db, id, m.challenger) || !finished(db, id, m.opponent)) return;
  const a = total(db, id, m.challenger);
  const b = total(db, id, m.opponent);
  settle(db, m, a === b ? null : a > b ? m.challenger : m.opponent);
}

/** Challenges nobody acted on in time: refund, or the player who finished wins by forfeit. */
export function sweepExpired(db: DB) {
  const now = Date.now();
  const stale = db.prepare("SELECT * FROM vs_matches WHERE status IN ('pending', 'active')").all() as unknown as MatchRow[];
  for (const m of stale) {
    if (m.status === "pending" && now - m.created_at > VS_EXPIRY_MS) {
      tx(db, () => {
        credit(db, m.challenger, m.wager);
        db.prepare("UPDATE vs_matches SET status = 'cancelled', finished_at = ? WHERE id = ?").run(now, m.id);
      });
    } else if (m.status === "active" && now - (m.accepted_at ?? m.created_at) > VS_EXPIRY_MS) {
      const a = finished(db, m.id, m.challenger);
      const b = finished(db, m.id, m.opponent);
      settle(db, m, a && !b ? m.challenger : b && !a ? m.opponent : null);
    }
  }
}

// ---------------------------------------------------------------- views

function side(db: DB, m: MatchRow, who: string, reveal: boolean): VsSide {
  const a = answersOf(db, m.id, who);
  const done = a.length >= VS_QUESTIONS && a.every((x) => x.answered_at !== null);
  return {
    player: playerCard(db, who),
    answered: a.filter((x) => x.answered_at !== null).length,
    points: reveal ? a.reduce((s, x) => s + x.points, 0) : 0,
    finished: done,
    perQuestion: reveal ? a.map((x) => x.points) : null,
  };
}

export function view(db: DB, me: string, m: MatchRow): VsMatch {
  const them = m.challenger === me ? m.opponent : m.challenger;
  const over = m.status === "done";
  const winner = !over ? null : m.winner === null ? "tie" : m.winner === me ? "you" : "them";
  return {
    id: m.id,
    status: m.status,
    wager: m.wager,
    prize: winner === "you" ? m.prize : 0,
    categories: JSON.parse(m.categories),
    createdAt: m.created_at,
    expiresAt: (m.accepted_at ?? m.created_at) + VS_EXPIRY_MS,
    you: side(db, m, me, true),
    // Their score stays hidden until the match is over, so nobody plays to a known target.
    them: side(db, m, them, over),
    challenged: m.opponent === me,
    winner,
    payout: !over || !m.wager ? 0 : winner === "you" ? m.wager * 2 : winner === "tie" ? m.wager : 0,
  };
}

export function getMatch(db: DB, me: string, id: string): VsMatch {
  sweepExpired(db);
  const m = row(db, id);
  if (!m || (m.challenger !== me && m.opponent !== me)) throw new GameError("No such match.", 404);
  return view(db, me, m);
}

export function listMatches(db: DB, me: string, fromApp = false): VsMatch[] {
  sweepExpired(db);
  const rows = db
    .prepare(
      `SELECT * FROM vs_matches WHERE challenger = ? OR opponent = ?
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, COALESCE(finished_at, created_at) DESC LIMIT 30`,
    )
    .all(me, me) as unknown as MatchRow[];
  return rows.filter((m) => !(fromApp && m.wager)).map((m) => view(db, me, m));
}

/** For the menu badge: challenges to answer, and matches waiting on you to play. */
export function vsInbox(db: DB, me: string, fromApp = false): number {
  const rows = db.prepare("SELECT * FROM vs_matches WHERE (challenger = ? OR opponent = ?) AND status IN ('pending', 'active')").all(me, me) as unknown as MatchRow[];
  return rows.filter((m) => !(fromApp && m.wager) && (m.status === "pending" ? m.opponent === me : !finished(db, m.id, me))).length;
}
