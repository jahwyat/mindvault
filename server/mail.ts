// Emails the owner when a player reports a broken question or writes a new one. Off until MAIL_USER and MAIL_PASS
// (a Gmail app password) are set; deploy/pi/set-mail.sh sets them. Both are saved either way.
import nodemailer from "nodemailer";
import type { DB } from "./db.ts";

/** "Too easy" / "Too hard" are difficulty votes that adjust on their own, so they don't email. */
const PROBLEMS = new Set(["Wrong answer", "Unclear", "Typo"]);
const DAY = 24 * 60 * 60_000;
/** A flood of reports must not become a flood of email (or get the account suspended). */
const DAILY_CAP = 30;

export type Send = (subject: string, text: string) => Promise<unknown>;

export function gmailSender(env = process.env): Send | null {
  const user = env.MAIL_USER;
  const pass = env.MAIL_PASS;
  if (!user || !pass) return null;
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass }, connectionTimeout: 20_000, socketTimeout: 30_000 });
  return (subject, text) => transport.sendMail({ from: user, to: env.MAIL_TO || user, subject, text });
}

export function reportMailer(db: DB, send: Send | null, now = Date.now) {
  /** When each question + reason was last emailed. */
  const sent = new Map<string, number>();
  return async (questionId: string, reason: string): Promise<void> => {
    if (!send || !PROBLEMS.has(reason)) return;
    const at = now();
    for (const [k, t] of sent) if (at - t >= DAY) sent.delete(k);
    const key = `${questionId}\n${reason}`;
    if (sent.has(key) || sent.size >= DAILY_CAP) return;
    const q = db.prepare("SELECT category_id, text, correct, incorrect, explanation FROM questions WHERE id = ?").get(questionId) as
      | { category_id: string; text: string; correct: string; incorrect: string; explanation: string | null }
      | undefined;
    if (!q) return;
    sent.set(key, at);
    const lines = [
      `A player reported this question: ${reason}`,
      "",
      q.text,
      "",
      `  ✔ ${q.correct}   (marked correct)`,
      ...(JSON.parse(q.incorrect) as string[]).map((a) => `  ✘ ${a}`),
      "",
      `Explanation: ${q.explanation || "(none)"}`,
      `Category: ${q.category_id}`,
      `Id: ${questionId}`,
    ];
    try {
      await send(`Mindvault report: ${reason}: ${q.text.slice(0, 80)}`, lines.join("\n"));
    } catch (err) {
      sent.delete(key); // let the next report try again
      console.error("[mail] report email failed:", (err as Error).message);
    }
  };
}

/** A player-written question is waiting for review. Capped like reports, counted separately. */
export function submissionMailer(db: DB, send: Send | null, now = Date.now) {
  let times: number[] = [];
  return async (profileId: string): Promise<void> => {
    if (!send) return;
    const at = now();
    times = times.filter((t) => at - t < DAY);
    if (times.length >= DAILY_CAP) return;
    const r = db
      .prepare(
        `SELECT s.id, s.category_id, s.text, s.correct, s.incorrect, s.explanation, s.difficulty, COALESCE(p.display_name, p.name) AS author
         FROM question_submissions s LEFT JOIN profiles p ON p.id = s.profile_id WHERE s.profile_id = ? ORDER BY s.id DESC LIMIT 1`,
      )
      .get(profileId) as { id: number; category_id: string; text: string; correct: string; incorrect: string; explanation: string; difficulty: number; author: string } | undefined;
    if (!r) return;
    times.push(at);
    const lines = [
      `${r.author} wrote a question. It is not in the game until you approve it.`,
      "",
      r.text,
      "",
      `  ✔ ${r.correct}   (marked correct)`,
      ...(JSON.parse(r.incorrect) as string[]).map((a) => `  ✘ ${a}`),
      "",
      `Explanation: ${r.explanation || "(none)"}`,
      `Category: ${r.category_id}   Difficulty: ${r.difficulty} of 5`,
      `Submission #${r.id}. To decide, on the server: npm run admin -- approve ${r.id}   (or reject ${r.id})`,
    ];
    try {
      await send(`Mindvault new question from ${r.author}: ${r.text.slice(0, 80)}`, lines.join("\n"));
    } catch (err) {
      console.error("[mail] submission email failed:", (err as Error).message);
    }
  };
}
