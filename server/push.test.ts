import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { pushTo, removePushToken, savePushToken } from "./push.ts";

const A = "a".repeat(64), B = "b".repeat(64);
function setup() {
  const db = openDb(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  const tokens = () => (db.prepare("SELECT token, profile_id FROM push_tokens ORDER BY token").all() as { token: string; profile_id: string }[]).map((r) => `${r.profile_id}:${r.token[0]}`);
  return { db, tokens };
}
const alert = { title: "t", body: "b", room: "ABCD" };

describe("push tokens", () => {
  it("moves a phone to whoever signed in last, and only its owner can remove it", () => {
    const { db, tokens } = setup();
    savePushToken(db, "amy", A);
    savePushToken(db, "bo", A);
    expect(tokens()).toEqual(["bo:a"]);
    removePushToken(db, "amy", A);
    expect(tokens()).toEqual(["bo:a"]);
    removePushToken(db, "bo", A);
    expect(tokens()).toEqual([]);
    expect(() => savePushToken(db, "bo", "../nope")).toThrow();
  });

  it("forgets phones Apple says are gone, and survives a failed send", async () => {
    const { db, tokens } = setup();
    savePushToken(db, "amy", A);
    savePushToken(db, "amy", B);
    await pushTo(db, async (t) => { if (t === B) throw new Error("down"); return { status: 410, reason: "Unregistered" }; }, "amy", alert);
    expect(tokens()).toEqual(["amy:b"]);
    await pushTo(db, null, "amy", alert);
  });
});
