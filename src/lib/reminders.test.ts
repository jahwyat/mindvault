import { describe, expect, it } from "vitest";
import { firstReminder, reminderPlan } from "./reminders.ts";

const morning = new Date(2026, 11, 30, 9);
const lateNight = new Date(2026, 11, 29, 23);

describe("reminders", () => {
  it("comes 12 hours after the app was last open, never at night", () => {
    expect(firstReminder(new Date(2026, 11, 30, 3))).toEqual(new Date(2026, 11, 30, 15));
    expect(firstReminder(lateNight)).toEqual(new Date(2026, 11, 30, 11));
    expect(firstReminder(new Date(2026, 11, 30, 10))).toEqual(new Date(2026, 11, 31, 10));
  });

  it("warns about a streak that's still waiting today", () => {
    const [today] = reminderPlan({ mysteryDone: false, trailDone: false, roadStreak: 5 }, new Date(2026, 11, 30, 3));
    expect(today.at).toEqual(new Date(2026, 11, 30, 15));
    expect(today.title).toContain("5-day road streak");
  });

  it("skips a reminder today once both dailies are done, and protects the streak tomorrow", () => {
    const plan = reminderPlan({ mysteryDone: true, trailDone: true, roadStreak: 6 }, new Date(2026, 11, 30, 3));
    expect(plan).toHaveLength(6);
    expect(plan[0].at).toEqual(new Date(2026, 11, 31, 15));
    expect(plan[0].title).toContain("6-day");
    expect(plan[1].title).not.toContain("streak");
  });

  it("warns tonight when 12 hours later would be after the streak has ended", () => {
    const [today, next] = reminderPlan({ mysteryDone: false, trailDone: false, roadStreak: 3 }, new Date(2026, 11, 30, 10));
    expect(today.at).toEqual(new Date(2026, 11, 30, 20, 30));
    expect(today.title).toContain("3-day");
    expect(next.at).toEqual(new Date(2026, 11, 31, 10));
  });

  it("never schedules in the past", () => {
    for (const now of [morning, lateNight]) expect(reminderPlan({ mysteryDone: false, trailDone: false, roadStreak: 0 }, now)[0].at > now).toBe(true);
  });
});
