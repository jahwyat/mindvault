import { describe, expect, it } from "vitest";
import { reminderPlan } from "./reminders.ts";

const morning = new Date(2026, 11, 30, 9);

describe("reminders", () => {
  it("warns about a streak that's still waiting today", () => {
    const [today] = reminderPlan({ mysteryDone: false, trailDone: false, roadStreak: 5 }, morning);
    expect(today.at).toEqual(new Date(2026, 11, 30, 18));
    expect(today.title).toContain("5-day road streak");
  });

  it("skips today once both dailies are done, and protects the streak tomorrow", () => {
    const plan = reminderPlan({ mysteryDone: true, trailDone: true, roadStreak: 6 }, morning);
    expect(plan).toHaveLength(6);
    expect(plan[0].at).toEqual(new Date(2026, 11, 31, 18));
    expect(plan[0].title).toContain("6-day");
    expect(plan[1].title).not.toContain("streak");
  });

  it("doesn't schedule in the past", () => {
    expect(reminderPlan({ mysteryDone: false, trailDone: false, roadStreak: 0 }, new Date(2026, 11, 30, 19))[0].id).toBe(2);
  });
});
