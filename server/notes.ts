// "Why was my pick wrong?" A hand-written note if there is one. Otherwise the game looks for a question of the
// same shape whose right answer is what you picked, and shows that fact: it's what your pick IS the answer to.
import type { DB } from "./db.ts";

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** How alike two question wordings are, 0–1. Template questions differ only in the subject. */
function alike(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

export function pickedNote(db: DB, questionId: string, picked: string): string {
  const q = db.prepare("SELECT category_id, text, correct, wrong_notes FROM questions WHERE id = ?").get(questionId) as
    | { category_id: string; text: string; correct: string; wrong_notes: string }
    | undefined;
  if (!q || picked === q.correct) return "";
  if (q.wrong_notes) {
    const written = (JSON.parse(q.wrong_notes) as Record<string, string>)[picked];
    if (written) return written;
  }
  // A year is best explained by how far off it was, not by whatever else happened in it.
  const year = /^\d{3,4}$/;
  if (year.test(picked) && year.test(q.correct)) {
    const off = Number(picked) - Number(q.correct);
    return `${picked} is ${Math.abs(off)} ${Math.abs(off) === 1 ? "year" : "years"} too ${off > 0 ? "late" : "early"}.`;
  }
  const rows = db
    .prepare("SELECT text, explanation FROM questions WHERE status = 'approved' AND category_id = ? AND correct = ? AND explanation != '' LIMIT 300")
    .all(q.category_id, picked) as { text: string; explanation: string }[];
  const mine = words(q.text);
  let best = "";
  let bestScore = 0.5; // below this it's a different kind of question, and its fact would be beside the point
  for (const r of rows) {
    // Identical wording ("Which of these is landlocked?") would mean the pick was right too: say nothing.
    if (r.text === q.text || !r.explanation.toLowerCase().includes(picked.toLowerCase())) continue;
    const score = alike(mine, words(r.text));
    if (score > bestScore) [best, bestScore] = [r.explanation, score];
  }
  return best;
}
