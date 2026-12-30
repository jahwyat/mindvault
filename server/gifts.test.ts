import { describe, expect, it } from "vitest";
import { COSMETICS, byRarity } from "../shared/cosmetics.ts";
import { openDb } from "./db.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { giftItem, markGiftsSeen, shopState } from "./shop.ts";

describe("gifts", () => {
  it("gives any item once, tells the player until they've seen it", async () => {
    const db = openDb(":memory:");
    const { id } = createProfile(db, "Friend", "2468", "test").profile;
    giftItem(db, id, "frame-archivist");
    giftItem(db, id, "case:heist");
    expect(shopState(db, id).owned).toContain("frame-archivist");
    expect(shopState(db, id).freeCases.heist).toBe(1);
    expect(() => giftItem(db, id, "frame-archivist")).toThrow("already");
    expect(() => giftItem(db, id, "nonsense")).toThrow();
    const gifts = getProfile(db, id)!.gifts;
    expect(gifts.map((g) => g.item)).toEqual(["frame-archivist", "case:heist"]);
    markGiftsSeen(db, id, gifts.map((g) => g.id));
    expect(getProfile(db, id)!.gifts).toEqual([]);
  });

  it("sorts Admin first, then gold down to blue", () => {
    const sorted = [...COSMETICS].sort(byRarity);
    expect(sorted[0].exclusive).toBe(true);
    expect(sorted.findIndex((c) => c.rarity === "gold")).toBeLessThan(sorted.findIndex((c) => c.rarity === "blue"));
  });
});
