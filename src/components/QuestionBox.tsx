// "Write a question" box in the corner of the main menu: collapsed to a small button, expands into a form.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Category } from "../../shared/types.ts";
import type { MySubmission } from "../../shared/submissions.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";

const LETTERS = ["A", "B", "C", "D"];
const STATUS = { pending: "⏳ In review", approved: "✅ In the game", rejected: "✗ Not used" };

export function QuestionBox({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState(0);
  const [difficulty, setDifficulty] = useState(3);
  const [explanation, setExplanation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<MySubmission[]>([]);

  useEffect(() => {
    if (open) api.mySubmissions().then(setMine, () => {});
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setMine(await api.submitQuestion({ categoryId, question, answers, correctIndex: correct, difficulty, explanation }));
      sfx.select();
      setSent(true);
      setQuestion("");
      setAnswers(["", "", "", ""]);
      setExplanation("");
      setCorrect(0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Portaled to the body so it's placed against the screen, level with the top-right icons on phones.
  if (!open)
    return createPortal(
      <button className="qbox-toggle" onClick={() => { sfx.click(); setOpen(true); setSent(false); }} title="Write your own question" aria-label="Write a question">
        ✍️ <span>Write a question</span>
      </button>,
      document.body,
    );

  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  return createPortal(
    <div className="qbox" role="dialog" aria-label="Write a question">
      <header className="qbox-head">
        <b>✍️ Write a question</b>
        <button className="btn ghost small" onClick={() => setOpen(false)} aria-label="Close">✕</button>
      </header>
      {sent ? (
        <div className="qbox-sent">
          <p>🎉 Sent! It goes into the game once it's been reviewed.</p>
          <button className="btn small primary" onClick={() => setSent(false)}>Write another</button>
        </div>
      ) : (
        <form onSubmit={submit} className="qbox-form">
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required aria-label="Category">
            <option value="" disabled>Pick a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
            ))}
          </select>
          <textarea value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Your question…" maxLength={220} rows={2} required />
          <div className="qbox-answers">
            {answers.map((a, i) => (
              <label key={i} className={`qbox-answer ${correct === i ? "right" : ""}`}>
                <input type="radio" name="correct" checked={correct === i} onChange={() => setCorrect(i)} aria-label={`Answer ${LETTERS[i]} is correct`} />
                <span className="qbox-letter">{LETTERS[i]}</span>
                <input value={a} onChange={(e) => setAnswers((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} placeholder={correct === i ? "Correct answer" : "Wrong answer"} maxLength={90} required />
              </label>
            ))}
          </div>
          <p className="fine">Tap the circle next to the right answer. They'll be shuffled in the game.</p>
          <div className="qbox-row">
            <span className="fine">Difficulty</span>
            {[1, 2, 3, 4, 5].map((d) => (
              <button type="button" key={d} className={`qbox-star ${d <= difficulty ? "on" : ""}`} onClick={() => setDifficulty(d)} aria-label={`${d} stars`}>★</button>
            ))}
          </div>
          <input value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Fun fact or explanation (optional)" maxLength={300} />
          {error && <p className="error small">{error}</p>}
          <button className="btn primary" disabled={busy}>Submit question</button>
        </form>
      )}
      {mine.length > 0 && (
        <div className="qbox-mine">
          <div className="fine">Your questions</div>
          {mine.slice(0, 5).map((m) => (
            <div key={m.id} className={`qbox-mine-row ${m.status}`} title={catName(m.categoryId)}>
              <span className="qbox-mine-q">{m.question}</span>
              <span className="qbox-mine-s">{STATUS[m.status]}</span>
            </div>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
