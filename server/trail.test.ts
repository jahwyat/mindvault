import { afterEach, describe, expect, it, vi } from "vitest";
import { openDb } from "./db.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { answerTrail, calendar, DAYS, joinTrail, questionsFor, roadStreak, routeFor, scratchTrail, setOut, towTrail, trailView } from "./trail.ts";
import { TRIP_COUNTRIES } from "./trail-world.ts";

const COUNTRY = new Map(TRIP_COUNTRIES.map((c) => [c.name, c]));
/** 1 p.m. Central on the given October 2026 day. */
const at = (day: number) => vi.setSystemTime(new Date(Date.UTC(2026, 9, day, 18)));
const setup = () => {
  const db = openDb(":memory:");
  const { profile } = createProfile(db, "Josh", "4821", "PC");
  return { db, id: profile.id };
};
/** Play today's leg, getting `right` of the five questions right. */
function playDay(db: ReturnType<typeof openDb>, id: string, right = 5) {
  const { week, day } = calendar();
  setOut(db, id);
  const qs = questionsFor(week, day);
  let last;
  for (let i = 0; i < 5; i++) last = answerTrail(db, id, i < right ? qs[i].correct : (qs[i].correct + 1) % 4);
  return last!;
}

afterEach(() => vi.useRealTimers());

describe("road trip data", () => {
  it("borders are real countries and go both ways", () => {
    for (const c of TRIP_COUNTRIES)
      for (const b of c.borders) {
        expect(COUNTRY.has(b), `${c.name} → ${b}`).toBe(true);
        expect(COUNTRY.get(b)!.borders, `${b} should border ${c.name}`).toContain(c.name);
      }
  });
  it("names are unique, and a road sign never names its own country", () => {
    expect(new Set(TRIP_COUNTRIES.map((c) => c.name)).size).toBe(TRIP_COUNTRIES.length);
    const people = TRIP_COUNTRIES.flatMap((c) => c.people.map((p) => p.name));
    expect(new Set(people).size).toBe(people.length);
    for (const c of TRIP_COUNTRIES) expect(c.fact.toLowerCase(), c.name).not.toContain(c.name.toLowerCase());
  });
});

describe("mystery road trip", () => {
  it("runs Monday to Sunday, Central time", () => {
    expect(calendar(new Date(Date.UTC(2026, 9, 12, 18)))).toMatchObject({ week: 0, day: 0 });
    expect(calendar(new Date(Date.UTC(2026, 9, 18, 18)))).toMatchObject({ week: 0, day: 6 });
    expect(calendar(new Date(Date.UTC(2026, 9, 19, 18)))).toMatchObject({ week: 1, day: 0 });
    // 11 p.m. Sunday Central is still Sunday.
    expect(calendar(new Date(Date.UTC(2026, 9, 19, 4)))).toMatchObject({ week: 0, day: 6 });
  });

  it("builds a week-long route of neighboring countries", () => {
    for (let w = 0; w < 60; w++) {
      const r = routeFor(w);
      expect(r).toHaveLength(DAYS + 1);
      expect(new Set(r).size).toBe(r.length);
      for (let i = 1; i < r.length; i++) expect(COUNTRY.get(r[i - 1])!.borders).toContain(r[i]);
    }
  });

  it("asks five fair questions a day: four distinct answers, one right", () => {
    for (let w = 0; w < 80; w++)
      for (let d = 0; d < DAYS; d++) {
        const qs = questionsFor(w, d);
        expect(new Set(qs.map((q) => q.text)).size).toBe(5);
        expect(qs).toHaveLength(5);
        for (const q of qs) {
          expect(new Set(q.answers).size).toBe(4);
          expect(q.answers.every(Boolean)).toBe(true);
          expect(q.correct).toBeGreaterThanOrEqual(0);
        }
        // The road sign is about the next country on the route.
        expect(qs[4].answers[qs[4].correct]).toBe(routeFor(w)[d + 1]);
      }
  });

  it("a perfect day restocks and pays (with streak and stamp bonuses); one missed day is survivable, two are not", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    at(12); // Monday
    joinTrail(db, id);
    const mon = playDay(db, id, 5);
    expect(mon.view.run!.food).toBe(10);
    expect(mon.view.run!.fuel).toBe(10);
    // Answers + perfect day + a 1-day streak + a first-time passport stamp.
    expect(getProfile(db, id)!.balance).toBe(5 * 5_000 + 10_000 + 2_000 + 10_000);
    expect(mon.view.known).toHaveLength(2); // the next country is revealed
    expect(mon.view.passport.stamps).toEqual([routeFor(0)[0]]);
    expect(roadStreak(db, id).current).toBe(1);

    at(14); // skipped Tuesday
    expect(trailView(db, id).run!.food).toBeLessThanOrEqual(7); // Tuesday's leg was paid without foraging (events can nudge it)
    expect(trailView(db, id).run!.status).toBe("alive");

    at(16); // skipped Wednesday and Thursday too (now Friday)
    const v = trailView(db, id);
    expect(v.run!.status).toBe("dead");
    expect(v.run!.diedIn).toBeTruthy();
    expect(v.roadStreak.current).toBe(0); // missing days broke the streak
    expect(() => setOut(db, id)).not.toThrow();
    expect(trailView(db, id).run!.today).toBe("over");

    // A tow truck gets you back on the road, once.
    expect(v.run!.canTow).toBe(true);
    db.prepare("UPDATE profiles SET balance = 1000000 WHERE id = ?").run(id);
    const towed = towTrail(db, id);
    expect(towed.run!.status).toBe("alive");
    expect(towed.run!.today).toBe("ready");
    expect(towed.known.at(-1)).toBe(routeFor(0)[4]); // towed to today's stop (Friday)
    expect(getProfile(db, id)!.balance).toBe(1_000_000 - 150_000);
    playDay(db, id, 5);
    expect(trailView(db, id).run!.status).toBe("alive");
  });

  it("bad answers starve you even if you show up", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    let dead = false;
    for (let d = 12; d <= 18 && !dead; d++) {
      at(d);
      if (d === 12) joinTrail(db, id);
      setOut(db, id);
      const v = trailView(db, id);
      if (v.run!.status === "dead") dead = true;
      else playDay(db, id, 0);
    }
    expect(dead).toBe(true);
  });

  it("reaching the destination pays out and grants a free case", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    let last;
    for (let d = 12; d <= 18; d++) {
      at(d);
      if (d === 12) joinTrail(db, id);
      last = playDay(db, id, 5);
    }
    expect(last!.arrived).toBe(true);
    expect(last!.freeCases).toHaveLength(2); // one for arriving, one for a 7-day streak
    expect(last!.view.run!.status).toBe("arrived");
    expect(last!.view.known).toEqual(routeFor(0));
    expect(last!.view.run!.streak).toBe(1);
    // 7 perfect days, a growing streak bonus, 7 new stamps, the arrival bonus and $5K for each of 20 supply points left.
    const streakBonus = 2_000 * (1 + 2 + 3 + 4 + 5 + 6 + 7);
    expect(getProfile(db, id)!.balance).toBe(7 * 35_000 + streakBonus + 7 * 10_000 + 100_000 + 20 * 5_000);
    expect(getProfile(db, id)!.freeCases).toBe(2);
    expect(last!.view.passport.stamps).toHaveLength(new Set(routeFor(0)).size);
  });

  it("joining after Monday arrives without the arrival bonus or its case", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    let last;
    for (let d = 13; d <= 18; d++) {
      at(d);
      if (d === 13) joinTrail(db, id);
      last = playDay(db, id, 5);
    }
    expect(last!.arrived).toBe(true);
    expect(last!.freeCases).toHaveLength(0);
    const streakBonus = 2_000 * (1 + 2 + 3 + 4 + 5 + 6);
    expect(getProfile(db, id)!.balance).toBeLessThan(6 * 35_000 + streakBonus + 6 * 10_000 + 100_000);
  });

  it("the streak carries into next week, and each finished leg gets one scratch card", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    at(18); // Sunday
    joinTrail(db, id);
    playDay(db, id, 5);
    const before = getProfile(db, id)!;
    const s = scratchTrail(db, id);
    expect(s.prize.scratched).toBe(true);
    const after = getProfile(db, id)!;
    if (s.prize.kind === "cash") expect(after.balance - before.balance).toBe(s.prize.amount);
    if (s.prize.kind === "case") expect(after.freeCases).toBe(before.freeCases + 1);
    expect(() => scratchTrail(db, id)).toThrow();

    at(19); // Monday, a new week
    expect(roadStreak(db, id)).toMatchObject({ current: 1, atRisk: true, nextBonus: 4_000 });
    joinTrail(db, id);
    playDay(db, id, 3);
    expect(roadStreak(db, id)).toMatchObject({ current: 2, atRisk: false });
    at(21); // skipped Tuesday
    expect(roadStreak(db, id).current).toBe(0);
  });

  it("a late answer counts as wrong", () => {
    vi.useFakeTimers();
    const { db, id } = setup();
    at(12);
    joinTrail(db, id);
    setOut(db, id);
    vi.advanceTimersByTime(30_000);
    const r = answerTrail(db, id, questionsFor(0, 0)[0].correct);
    expect(r.correct).toBe(false);
    expect(r.timedOut).toBe(true);
  });
});
