import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { createProfile } from "./profiles.ts";
import { approveSubmission, mySubmissions, pendingSubmissions, rejectSubmission, submitQuestion } from "./submissions.ts";
import { importContent } from "./content.ts";

const setup = () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO categories (id, name, icon, color, sort) VALUES ('history', 'History', 'x', '#000', 0)").run();
  const { profile } = createProfile(db, "Josh", "4821", "PC");
  return { db, id: profile.id };
};
const draft = { categoryId: "history", question: "Who was the first emperor of Rome", answers: ["Augustus", "Nero", "Caesar", "Trajan"], correctIndex: 0, difficulty: 2 };
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "no error";
};

describe("player-written questions", () => {
  it("checks the basics", () => {
    const { db, id } = setup();
    expect(err(() => submitQuestion(db, id, { ...draft, categoryId: "nope" }))).toMatch(/category/);
    expect(err(() => submitQuestion(db, id, { ...draft, answers: ["A", "a", "B", "C"] }))).toMatch(/different/);
    expect(err(() => submitQuestion(db, id, { ...draft, answers: ["A", "", "B", "C"] }))).toMatch(/all four/);
    const mine = submitQuestion(db, id, draft);
    expect(mine[0]).toMatchObject({ status: "pending", question: "Who was the first emperor of Rome?" });
  });

  it("approved questions go into the game credited to the writer, and survive a content re-import", () => {
    const { db, id } = setup();
    submitQuestion(db, id, draft);
    const [p] = pendingSubmissions(db);
    const qid = approveSubmission(db, p.id);
    const q = db.prepare("SELECT * FROM questions WHERE id = ?").get(qid) as { status: string; correct: string; explanation: string };
    expect(q).toMatchObject({ status: "approved", correct: "Augustus" });
    expect(q.explanation).toMatch(/Written by Josh/);
    expect(mySubmissions(db, id)[0].status).toBe("approved");
    importContent(db, { categories: [{ id: "history", name: "History", icon: "x", color: "#000" }], questions: [], issues: [] } as never);
    expect((db.prepare("SELECT status FROM questions WHERE id = ?").get(qid) as { status: string }).status).toBe("approved");
  });

  it("can be turned down", () => {
    const { db, id } = setup();
    submitQuestion(db, id, draft);
    rejectSubmission(db, pendingSubmissions(db)[0].id);
    expect(mySubmissions(db, id)[0].status).toBe("rejected");
  });
});
