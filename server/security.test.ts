import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { mysteryDay } from "./mystery.ts";
import { cleanName, createProfile } from "./profiles.ts";
import { equip } from "./shop.ts";

describe("cheating", () => {
  it("refuses blank, hidden-character and look-alike names", () => {
    expect(cleanName("\u200b\u200b")).toBeNull();
    expect(cleanName("Jah\u200b")).toBe("Jah");
    expect(cleanName("\u202eJah")).toBe("Jah");
    expect(cleanName("Zoë 🧠")).toBe("Zoë 🧠");
  });
  it("only takes a real spelling of a date for the daily puzzle", () => {
    const db = openDb(":memory:");
    const { id } = createProfile(db, "Friend", "2468", "test").profile;
    for (const day of ["2026-11-31", "2026-12-99", "2030-01-01"]) expect(() => mysteryDay(db, id, day)).toThrow();
  });
  it("has no hidden slots to equip", () => {
    const db = openDb(":memory:");
    const { id } = createProfile(db, "Friend", "2468", "test").profile;
    expect(() => equip(db, id, "toString" as never, null)).toThrow("Unknown slot");
  });
});
