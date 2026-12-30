import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { reportMailer } from "./mail.ts";

function setup() {
  const db = openDb(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  db.prepare(
    "INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, status, pack, norm_key, content_hash, created_at, updated_at) VALUES ('q1', 'music', 1, 'Who sang it?', 'Ann', ?, '', 'approved', 'p', 'k', 'h', 0, 0)",
  ).run(JSON.stringify(["Bo", "Cy", "Di"]));
  const mails: string[] = [];
  let time = 0;
  let fail = false;
  const mail = reportMailer(db, async (s, t) => { if (fail) throw new Error("down"); mails.push(`${s}\n${t}`); }, () => time);
  return { mail, mails, tick: (ms: number) => (time += ms), fail: (f: boolean) => (fail = f) };
}

describe("report email", () => {
  it("sends the question and answers once a day per problem", async () => {
    const { mail, mails, tick } = setup();
    await mail("q1", "Typo");
    await mail("q1", "Typo");
    expect(mails).toHaveLength(1);
    expect(mails[0]).toContain("Who sang it?");
    expect(mails[0]).toContain("✔ Ann");
    expect(mails[0]).toContain("✘ Di");
    tick(24 * 60 * 60_000);
    await mail("q1", "Typo");
    expect(mails).toHaveLength(2);
  });

  it("ignores difficulty votes, made-up reasons and unknown questions", async () => {
    const { mail, mails } = setup();
    await mail("q1", "Too hard");
    await mail("q1", "buy my stuff");
    await mail("nope", "Typo");
    expect(mails).toHaveLength(0);
  });

  it("tries again after a failed send", async () => {
    const { mail, mails, fail } = setup();
    fail(true);
    await mail("q1", "Unclear");
    fail(false);
    await mail("q1", "Unclear");
    expect(mails).toHaveLength(1);
  });

  it("does nothing when mail isn't set up", async () => {
    await reportMailer(openDb(":memory:"), null)("q1", "Typo");
  });
});
