import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { pickedNote } from "./notes.ts";

function setup() {
  const db = openDb(":memory:");
  db.exec("INSERT INTO categories (id, name, icon, color, sort) VALUES ('m','M','x','#000',1)");
  const add = (id: string, text: string, correct: string, explanation: string, notes = "") =>
    db
      .prepare(
        "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, status, pack, norm_key, content_hash, wrong_notes, created_at, updated_at) VALUES (?,'m',1,?,?,'[]',?,'approved','p',?,?,?,0,0)",
      )
      .run(id, text, correct, explanation, id, id, notes);
  add("q1", "In mythology, who is the mother of Nut?", "Tefnut", "Nut's mother is Tefnut.");
  add("q2", "In mythology, who is the mother of Ares?", "Hera", "Ares's mother is Hera.");
  add("q3", "Which of these is landlocked?", "Chad", "Chad has no coastline.");
  add("q4", "Which of these is landlocked?", "Mali", "Mali has no coastline.");
  add("q5", "Who led the Argonauts?", "Jason", "Jason led them.", JSON.stringify({ Castor: "Castor sailed, but didn't lead." }));
  return db;
}

describe("pickedNote", () => {
  const db = setup();
  it("says what the wrong pick is the answer to", () => expect(pickedNote(db, "q1", "Hera")).toBe("Ares's mother is Hera."));
  it("says how far off a year was", () => {
    db.exec("UPDATE questions SET correct = '1969', text = 'When?' WHERE id = 'q2'");
    expect(pickedNote(db, "q2", "1971")).toBe("1971 is 2 years too late.");
  });
  it("prefers a written note", () => expect(pickedNote(db, "q5", "Castor")).toBe("Castor sailed, but didn't lead."));
  it("says nothing when an identical question makes the pick look right", () => expect(pickedNote(db, "q3", "Mali")).toBe(""));
  it("says nothing for the right answer or an unknown pick", () => {
    expect(pickedNote(db, "q1", "Tefnut")).toBe("");
    expect(pickedNote(db, "q1", "Isis")).toBe("");
  });
});
