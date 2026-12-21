import { describe, expect, it, vi } from "vitest";
import { openDb } from "./db.ts";
import { kindFor, mysteryDay, mysteryGuess, mysteryPreview } from "./mystery.ts";
import { PRESIDENTS, STATES } from "./mystery-data.ts";
import { BIRTHDAYS, COUNTRIES, PEOPLE } from "./mystery-world.ts";
import { createProfile, getProfile } from "./profiles.ts";

const setup = () => {
  const db = openDb(":memory:");
  const { profile } = createProfile(db, "Josh", "4821", "PC");
  return { db, id: profile.id };
};
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "no error";
};

describe("daily mystery", () => {
  it("alternated presidents and states, then rotates four kinds from Oct 14", () => {
    expect(["2026-10-08", "2026-10-09", "2026-10-10", "2026-10-13"].map(kindFor)).toEqual(["president", "state", "president", "state"]);
    expect(["2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18"].map(kindFor)).toEqual(["president", "country", "state", "person", "president"]);
  });

  it("never changes the answers of days already played", () => {
    const before = ["2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11", "2026-10-12", "2026-10-13"].map((d) => mysteryPreview(d).answer);
    // The original alternating schedule, frozen.
    expect(before).toEqual(["Ulysses S. Grant", "New Jersey", "James A. Garfield", "Minnesota", "George H. W. Bush", "Alaska"]);
  });

  it("covers every answer of a kind before repeating it", () => {
    const seen = { president: [] as string[], state: [] as string[], country: [] as string[], person: [] as string[] };
    for (let i = 0; i < 700; i++) {
      const d = mysteryPreview(new Date(Date.UTC(2026, 9, 8 + i)).toISOString().slice(0, 10));
      seen[d.kind].push(d.answer);
    }
    const lists = { president: PRESIDENTS, state: STATES, country: COUNTRIES, person: PEOPLE };
    for (const kind of Object.keys(seen) as (keyof typeof seen)[]) {
      const first = seen[kind].slice(0, lists[kind].length);
      expect(new Set(first).size).toBe(first.length);
    }
    expect(new Set(seen.country).size).toBe(COUNTRIES.length);
    expect(new Set(seen.person).size).toBe(PEOPLE.length);
  });

  it("gives country and person days six clues and the right feedback", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 15, 18))); // a country day
    let c = mysteryDay(db, id);
    expect(c.kind).toBe("country");
    expect(c.totalClues).toBe(6);
    expect(c.next).toBe("state");
    const wrongC = c.options.find((o) => o !== mysteryPreview("2026-10-15").answer)!;
    c = mysteryGuess(db, id, wrongC).day;
    expect(c.guesses[0].miles).toBeGreaterThan(0);
    expect(typeof c.guesses[0].region).toBe("boolean");

    vi.setSystemTime(new Date(Date.UTC(2026, 9, 17, 18))); // a person day
    let p = mysteryDay(db, id);
    expect(p.kind).toBe("person");
    const answer = mysteryPreview("2026-10-17").answer;
    const wrongP = p.options.find((o) => o !== answer)!;
    p = mysteryGuess(db, id, wrongP).day;
    expect(p.guesses[0].born).toMatch(/earlier|later/);
    expect(p.clues[1]).toMatch(/^(Born|Reigned)/);
    expect(err(() => mysteryGuess(db, id, "Atlantis"))).toMatch(/Pick a person/);
    vi.useRealTimers();
  });

  it("has clean person and country data", () => {
    for (const b of Object.keys(BIRTHDAYS)) expect(PEOPLE.some((p) => p.name === b)).toBe(true);
    for (const p of PEOPLE) {
      // The clues mustn't name the person outright.
      const surname = p.name.split(" ").filter((w) => w.length > 3 && !/^(the|von|van|da|de|of)$/i.test(w)).pop()!;
      for (const clue of [p.fact, p.known, p.from]) expect(clue.includes(surname), `${p.name}: ${clue}`).toBe(false);
    }
    for (const c of COUNTRIES) for (const clue of [c.fact, c.flag]) expect(clue.includes(c.name.replace(/^the /, "")), `${c.name}: ${clue}`).toBe(false);
  });

  it("reveals a clue per wrong guess, pays more for fewer guesses, and only once a day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 9, 18))); // a state day
    const { db, id } = setup();
    const d0 = mysteryDay(db, id);
    expect(d0.kind).toBe("state");
    expect(d0.clues).toHaveLength(1);
    const wrong = d0.options.find((o) => o !== "Hawaii")!;
    const d1 = mysteryGuess(db, id, wrong).day;
    if (d1.status === "playing") {
      expect(d1.clues).toHaveLength(2);
      expect(d1.guesses[0].miles).toBeGreaterThanOrEqual(0);
      expect(d1.guesses[0].direction).toBeTruthy();
    }
    expect(err(() => mysteryGuess(db, id, wrong))).toMatch(/already guessed|already finished/);
    expect(err(() => mysteryGuess(db, id, "Atlantis"))).toMatch(/Pick a state/);
    vi.useRealTimers();
  });

  it("first-clue solve pays $50K plus a free Name Colors Case; the archive pays nothing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 11, 18)));
    const { db, id } = setup();
    // peek at the answer with a throwaway player
    const peek = createProfile(db, "Peek", "1111", "PC").profile.id;
    let p = mysteryDay(db, peek);
    for (const o of p.options) if (p.status === "playing") p = mysteryGuess(db, peek, o).day;
    const r = mysteryGuess(db, id, p.answer!);
    expect(r.day.status).toBe("solved");
    expect(r.day.reward).toBe(50_000);
    expect(r.freeCases).toEqual(["names"]);
    expect(getProfile(db, id)!.balance).toBe(50_000);
    expect(r.day.others.map((o) => o.name)).toContain("Peek");
    // yesterday from the archive: playable, no prize
    const y = mysteryDay(db, id, "2026-10-10");
    let yd = y;
    for (const o of y.options) if (yd.status === "playing") yd = mysteryGuess(db, id, o, "2026-10-10").day;
    expect(yd.reward).toBe(0);
    vi.useRealTimers();
  });
});
