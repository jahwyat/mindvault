import { describe, expect, it } from "vitest";
import { CASES, COSMETICS, RARITIES, caseItems } from "../shared/cosmetics.ts";
import { openDb } from "./db.ts";
import { createProfile, getProfile } from "./profiles.ts";
import { equip, grantFreeCase, openCase, rollRarity, shopState } from "./shop.ts";
import { recordRun } from "./record.ts";

const setup = (balance: number) => {
  const db = openDb(":memory:");
  const { profile } = createProfile(db, "Josh", "4821", "PC");
  db.prepare("UPDATE profiles SET balance = ?, lifetime_earnings = ? WHERE id = ?").run(balance, balance, profile.id);
  return { db, id: profile.id };
};
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string; message: string }).code ?? (e as Error).message;
  }
  return "no error";
};

describe("shop", () => {
  it("rolls rarities with the CS2 split, in basis points", () => {
    const counts: Record<string, number> = {};
    for (let roll = 0; roll < 10_000; roll++) counts[rollRarity(roll)] = (counts[rollRarity(roll)] ?? 0) + 1;
    for (const r of RARITIES) expect(counts[r.id] / 100).toBeCloseTo(r.odds, 1);
  });

  it("name colors aren't sold directly any more, only in cases", () => {
    expect(COSMETICS.some((c) => "price" in c)).toBe(false);
  });

  it("only equips what you own, in the right slot", () => {
    const { db, id } = setup(30_000);
    expect(code(() => equip(db, id, "name", "name-emerald"))).toBe("You don't own that.");
    db.prepare("INSERT INTO inventory (profile_id, item_id, acquired_at, source) VALUES (?, ?, 0, 'case')").run(id, "name-emerald");
    expect(code(() => equip(db, id, "title", "name-emerald"))).toBe("That doesn't go there.");
    expect(equip(db, id, "name", "name-emerald").equipped.name).toBe("name-emerald");
    expect(getProfile(db, id)!.cosmetics.name).toBe("name-emerald");
    expect(equip(db, id, "name", null).equipped.name).toBeNull();
  });

  it("opening a case costs $100K, puts the prize at the marker, and refunds duplicates", () => {
    const { db, id } = setup(100_000_000);
    const seen = new Set<string>();
    let spent = 0;
    for (let i = 0; i < 60; i++) {
      const before = shopState(db, id).balance;
      const r = openCase(db, id, "vault");
      expect(r.reel[r.prizeIndex]).toBe(r.item.id);
      expect(r.shop.balance).toBe(before - 100_000 + r.refund);
      spent += 100_000 - r.refund;
      if (r.item.slot === "drop") continue; // lifeline packs and cash are used up on the spot, never duplicates
      expect(r.duplicate).toBe(seen.has(r.item.id));
      seen.add(r.item.id);
    }
    expect(shopState(db, id).balance).toBe(100_000_000 - spent);
    expect(shopState(db, id).owned.length).toBe(seen.size);
  });

  it("can't open a case you can't afford", () => {
    const { db, id } = setup(99_999);
    expect(code(() => openCase(db, id, "vault"))).toBe("insufficient_funds");
    expect(shopState(db, id).balance).toBe(99_999);
  });
});

describe("free cases and new drops", () => {
  const run = (db: ReturnType<typeof openDb>, id: string, cleared: number, outcome: "won" | "wrong" = "wrong") =>
    recordRun(db, { runId: `r${Math.random()}`, profileId: id, categories: ["science"], startedAt: 0, endedAt: 1, outcome, cleared, ladderWinnings: 0, speedBonus: 0, answers: [], bestLightningStreak: 0, mode: "solo" });

  it("runs past $10K no longer drop free cases on their own", () => {
    const { db, id } = setup(0);
    for (let i = 0; i < 20; i++) expect(run(db, id, 7).freeCases).toBeUndefined();
  });

  it("every 10th million-dollar win drops a free case", () => {
    const { db, id } = setup(0);
    let got: string[] | undefined;
    for (let i = 0; i < 10; i++) got = run(db, id, 11, "won").freeCases;
    expect(got).toHaveLength(1);
    expect(CASES.map((c) => c.id)).toContain(got![0]);
  });

  it("opening a free case costs nothing and uses the token up", () => {
    const { db, id } = setup(0);
    grantFreeCase(db, id, "names");
    const r = openCase(db, id, "names", true);
    expect(r.item.case).toBe("names");
    expect(shopState(db, id).freeCases.names).toBeUndefined();
    expect(code(() => openCase(db, id, "names", true))).toMatch(/don't have a free one/);
  });

  it("each case only drops its own items, with every rarity filled", () => {
    for (const c of CASES.map((x) => x.id)) {
      const items = caseItems(c);
      for (const r of RARITIES) expect(items.some((i) => i.rarity === r.id), `${c} has ${r.id}`).toBe(true);
      expect(items.every((i) => (i.case ?? "vault") === c)).toBe(true);
    }
  });

  it("every case mixes item types like a CS2 case, and lifelines are never rarer than purple", () => {
    for (const { id } of CASES) {
      const items = caseItems(id);
      const kinds = new Set(items.map((i) => (i.slot === "answer" ? "fx" : i.slot)));
      expect(kinds.size, id).toBeGreaterThanOrEqual(5);
      for (const r of ["blue", "purple", "pink", "red", "gold"]) {
        const tier = items.filter((i) => i.rarity === r);
        const most = Math.max(...[...kinds].map((k) => tier.filter((i) => (i.slot === "answer" ? "fx" : i.slot) === k).length));
        if (r !== "purple" && r !== "red") expect(most, `${id} ${r}`).toBeLessThan(tier.length);
      }
    }
    for (const c of COSMETICS) if (c.grant?.lifelines) expect(["blue", "purple"], c.id).toContain(c.rarity);
  });

  it("every case has 7 blue, 5 purple, 3 pink, 2 red and 1-3 gold", () => {
    for (const { id } of CASES) {
      const n = (r: string) => caseItems(id).filter((i) => i.rarity === r).length;
      expect([n("blue"), n("purple"), n("pink"), n("red")], id).toEqual([7, 5, 3, 2]);
      expect(n("gold"), id).toBeGreaterThanOrEqual(1);
      expect(n("gold"), id).toBeLessThanOrEqual(3);
    }
  });
});

describe("playing a lot", () => {
  it("every 100th run played drops a free random case, however it went", () => {
    const db = openDb(":memory:");
    const { profile } = createProfile(db, "Pat", "1234", "PC");
    let got: string[] | undefined;
    for (let i = 0; i < 100; i++)
      got = recordRun(db, { runId: `x${i}`, profileId: profile.id, categories: ["science"], startedAt: 0, endedAt: 1, outcome: "wrong", cleared: 0, ladderWinnings: 0, speedBonus: 0, answers: [], bestLightningStreak: 0, mode: "solo" }).freeCases;
    expect(got).toHaveLength(1);
    expect(CASES.map((x) => x.id)).toContain(got![0]);
  });
});

describe("ranking up", () => {
  it("each new rank reached drops a free case", () => {
    const db = openDb(":memory:");
    const { profile } = createProfile(db, "Rae", "1234", "PC");
    const win = (amount: number) =>
      recordRun(db, { runId: `w${Math.random()}`, profileId: profile.id, categories: ["science"], startedAt: 0, endedAt: 1, outcome: "wrong", cleared: 0, ladderWinnings: 0, speedBonus: amount, answers: [], bestLightningStreak: 0, mode: "solo" }).freeCases ?? [];
    expect(win(400_000)).toEqual([]); // still a Novice
    const up = win(200_000); // 600K: Quick Study
    expect(up).toHaveLength(1);
    expect(CASES.map((x) => x.id)).toContain(up[0]);
    expect(win(500_000)).toHaveLength(1); // 1.1M: Scholar
    expect(win(30_000_000)).toHaveLength(2); // a huge jump (only possible in tests) pays a case per rank: Savant, Polymath
    // ...and each rank reached comes with its title
    expect(shopState(db, profile.id).owned).toEqual(expect.arrayContaining(["title-rank-novice", "title-rank-quick-study", "title-rank-scholar", "title-rank-savant", "title-rank-polymath"]));
    expect(shopState(db, profile.id).owned).not.toContain("title-rank-sage");
  });
});

describe("rank divisions", () => {
  it("splits each rank into I, II and III", async () => {
    const { rankFor } = await import("../shared/ranks.ts");
    expect(rankFor(0).label).toBe("Novice I");
    expect(rankFor(200_000).label).toBe("Novice II");
    expect(rankFor(400_000).label).toBe("Novice III");
    expect(rankFor(400_000).next).toEqual({ label: "Quick Study I", icon: "📖", min: 500_000 });
    expect(rankFor(1_131_180).label).toBe("Scholar I");
    expect(rankFor(1_000_000_000).label).toBe("Mindvault Royalty");
    expect(rankFor(1_000_000_000).next).toBeNull();
  });
});
