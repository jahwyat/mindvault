// Player-written questions: anyone can submit one; they go live once approved (npm run admin -- review).
import { createHash } from "node:crypto";
import type { MySubmission, QuestionDraft } from "../shared/submissions.ts";
import { normalize } from "./content.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { getProfile } from "./profiles.ts";

const PER_DAY = 20;
const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function submitQuestion(db: DB, profileId: string, d: QuestionDraft): MySubmission[] {
  const category = clean(d.categoryId, 40);
  if (!db.prepare("SELECT 1 FROM categories WHERE id = ?").get(category)) throw new GameError("Pick a category.");
  let text = clean(d.question, 220);
  if (text.length < 10) throw new GameError("The question needs to be at least 10 characters.");
  if (!/[?.!]$/.test(text)) text += "?";
  const answers = (Array.isArray(d.answers) ? d.answers : []).map((a) => clean(a, 90));
  if (answers.length !== 4 || answers.some((a) => !a)) throw new GameError("Fill in all four answers.");
  if (new Set(answers.map((a) => a.toLowerCase())).size !== 4) throw new GameError("The four answers need to be different.");
  const correct = Number(d.correctIndex);
  if (!Number.isInteger(correct) || correct < 0 || correct > 3) throw new GameError("Mark which answer is right.");
  const difficulty = Math.min(5, Math.max(1, Math.round(Number(d.difficulty) || 3)));
  const explanation = clean(d.explanation, 300);
  const today = (db.prepare("SELECT COUNT(*) AS n FROM question_submissions WHERE profile_id = ? AND created_at > ?").get(profileId, Date.now() - 86_400_000) as { n: number }).n;
  if (today >= PER_DAY) throw new GameError(`That's ${PER_DAY} today. Thanks! Try again tomorrow.`);
  db.prepare(
    `INSERT INTO question_submissions (profile_id, category_id, text, correct, incorrect, explanation, difficulty, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(profileId, category, text, answers[correct], JSON.stringify(answers.filter((_, i) => i !== correct)), explanation, difficulty, Date.now());
  return mySubmissions(db, profileId);
}

export function mySubmissions(db: DB, profileId: string): MySubmission[] {
  return (
    db.prepare("SELECT id, category_id, text, status, created_at FROM question_submissions WHERE profile_id = ? ORDER BY id DESC LIMIT 15").all(profileId) as {
      id: number;
      category_id: string;
      text: string;
      status: MySubmission["status"];
      created_at: number;
    }[]
  ).map((r) => ({ id: r.id, categoryId: r.category_id, question: r.text, status: r.status, createdAt: r.created_at }));
}

// ---------------------------------------------------------------- review (admin CLI)

interface Row {
  id: number;
  profile_id: string;
  category_id: string;
  text: string;
  correct: string;
  incorrect: string;
  explanation: string;
  difficulty: number;
}

export function pendingSubmissions(db: DB): (Row & { author: string })[] {
  return (db.prepare("SELECT * FROM question_submissions WHERE status = 'pending' ORDER BY id").all() as unknown as Row[]).map((r) => ({
    ...r,
    author: getProfile(db, r.profile_id)?.name ?? "?",
  }));
}

/** Put a submission into the game. Credits the author in the explanation. */
export function approveSubmission(db: DB, id: number): string {
  const r = db.prepare("SELECT * FROM question_submissions WHERE id = ? AND status = 'pending'").get(id) as unknown as Row | undefined;
  if (!r) throw new Error(`No pending submission #${id}.`);
  const author = getProfile(db, r.profile_id)?.name ?? "a player";
  const normKey = `${normalize(r.text)}|${normalize(r.correct)}`;
  if (db.prepare("SELECT 1 FROM questions WHERE norm_key = ? AND status = 'approved'").get(normKey)) {
    db.prepare("UPDATE question_submissions SET status = 'rejected' WHERE id = ?").run(id);
    throw new Error(`#${id} duplicates a question already in the game; marked rejected.`);
  }
  const explanation = `${r.explanation ? r.explanation + " " : ""}(Written by ${author}.)`;
  const qid = `community-${id}`;
  const now = Date.now();
  tx(db, () => {
    db.prepare(
      `INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, status, pack, norm_key, content_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', 'community', ?, ?, ?, ?)`,
    ).run(qid, r.category_id, r.difficulty, r.text, r.correct, r.incorrect, explanation, normKey, createHash("sha1").update(qid).digest("hex"), now, now);
    db.prepare("UPDATE question_submissions SET status = 'approved' WHERE id = ?").run(id);
  });
  return qid;
}

export function rejectSubmission(db: DB, id: number) {
  const r = db.prepare("UPDATE question_submissions SET status = 'rejected' WHERE id = ? AND status = 'pending'").run(id);
  if (!r.changes) throw new Error(`No pending submission #${id}.`);
}
