import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { recordRun } from "./record.ts";
import { Room } from "./coop.ts";

describe("late co-op joiner", () => {
  it("is paid nothing and keeps no win, record or free case", () => {
    const db = openDb(":memory:");
    const { id } = createProfile(db, "Late", "2468", "test").profile;
    const before = getProfile(db, id)!;
    const s = recordRun(db, {
      runId: "r1", profileId: id, categories: [], startedAt: 0, endedAt: 1, outcome: "won", cleared: 11,
      ladderWinnings: 1_000_000, speedBonus: 500, answers: [], bestLightningStreak: 0, mode: "coop", late: true,
    });
    expect([s.payout, s.ladderWinnings, s.speedBonusTotal, s.late, s.freeCases]).toEqual([0, 0, 0, true, undefined]);
    expect(getProfile(db, id)).toEqual(before);
  });
});

describe("who counts as late", () => {
  it("is someone first in after the $10,000 question, not someone coming back", () => {
    const db = openDb(":memory:");
    const ids = ["Host", "Early", "Late"].map((n) => createProfile(db, n, "2468", "test").profile.id);
    const room = new Room("ABCD", ids[0], [], db, {} as never);
    const state = room as unknown as { status: string; cleared: number; members: Map<string, { late: boolean }> };
    const socket = () => ({ readyState: 0, OPEN: 1, send() {}, close() {} }) as never;
    room.join(ids[0], socket());
    state.status = "question";
    state.cleared = 4; // on the $10,000 question
    const early = socket();
    room.join(ids[1], early);
    state.cleared = 5;
    room.leave(ids[1], early);
    room.join(ids[1], socket());
    room.join(ids[2], socket());
    expect(ids.map((id) => state.members.get(id)!.late)).toEqual([false, false, true]);
  });
});
