// Shop: open cases (CS2-style odds), equip cosmetics. In-game money only.
import { randomInt } from "node:crypto";
import { CASES, COSMETIC_BY_ID, NO_COSMETICS, RARITIES, caseItems, type CaseResult, type Equipped, type Rarity, type ShopState, type Slot } from "../shared/cosmetics.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { MAX_STACK, addLifelines, buyLifeline, lifelineCounts } from "./lifelines.ts";
import { isLifeline } from "../shared/lifelines.ts";

export function buyLifelines(db: DB, profileId: string, kind: unknown, qty: unknown): ShopState {
  if (!isLifeline(kind)) throw new GameError("No such lifeline.", 404);
  buyLifeline(db, profileId, kind, Number(qty ?? 1));
  return shopState(db, profileId);
}

const SLOT_COLUMN: Record<Exclude<Slot, "drop">, string> = { name: "equip_name", title: "equip_title", frame: "equip_frame", icon: "equip_icon", fx: "equip_fx", answer: "equip_answer" };

export function equippedFor(db: DB, profileId: string): Equipped {
  const r = db.prepare("SELECT equip_name, equip_title, equip_frame, equip_icon, equip_fx, equip_answer, avatar_at FROM profiles WHERE id = ?").get(profileId) as
    | Record<string, string | null>
    | undefined;
  if (!r) return { ...NO_COSMETICS };
  return { name: r.equip_name, title: r.equip_title, frame: r.equip_frame, icon: r.equip_icon, fx: r.equip_fx, answer: r.equip_answer, picture: (r.avatar_at as unknown as number | null) ?? null };
}

export function shopState(db: DB, profileId: string): ShopState {
  const { balance } = db.prepare("SELECT balance FROM profiles WHERE id = ?").get(profileId) as { balance: number };
  const owned = (db.prepare("SELECT item_id FROM inventory WHERE profile_id = ? ORDER BY acquired_at").all(profileId) as { item_id: string }[]).map((r) => r.item_id);
  const free: Record<string, number> = {};
  for (const r of db.prepare("SELECT case_id, COUNT(*) AS n FROM case_tokens WHERE profile_id = ? GROUP BY case_id").all(profileId) as { case_id: string; n: number }[])
    free[r.case_id] = r.n;
  return { balance, owned, equipped: equippedFor(db, profileId), lifelines: lifelineCounts(db, profileId), freeCases: free };
}

function spend(db: DB, profileId: string, amount: number) {
  const { balance } = db.prepare("SELECT balance FROM profiles WHERE id = ?").get(profileId) as { balance: number };
  if (balance < amount) throw new GameError("Not enough money for that yet.", 402, "insufficient_funds");
  db.prepare("UPDATE profiles SET balance = balance - ? WHERE id = ?").run(amount, profileId);
}

const owns = (db: DB, profileId: string, itemId: string) => !!db.prepare("SELECT 1 FROM inventory WHERE profile_id = ? AND item_id = ?").get(profileId, itemId);

export function equip(db: DB, profileId: string, slot: Slot, itemId: string | null): ShopState {
  if (!Object.hasOwn(SLOT_COLUMN, slot)) throw new GameError("Unknown slot.");
  const column = SLOT_COLUMN[slot as Exclude<Slot, "drop">];
  if (itemId !== null) {
    const item = COSMETIC_BY_ID.get(itemId);
    if (!item || item.slot !== slot) throw new GameError("That doesn't go there.");
    if (!owns(db, profileId, itemId)) throw new GameError("You don't own that.", 403);
  }
  db.prepare(`UPDATE profiles SET ${column} = ? WHERE id = ?`).run(itemId, profileId);
  return shopState(db, profileId);
}

/**
 * The owner hands a player any item ("case:<id>" for a free case). Cosmetics land in the locker unequipped,
 * packs are used on the spot, and the player is told next time they're on the menu.
 */
export function giftItem(db: DB, profileId: string, itemId: string) {
  if (!db.prepare("SELECT 1 FROM profiles WHERE id = ?").get(profileId)) throw new GameError("No such player.", 404);
  const caseId = itemId.startsWith("case:") ? itemId.slice(5) : null;
  const item = COSMETIC_BY_ID.get(itemId);
  if (caseId ? !CASES.some((c) => c.id === caseId) : !item) throw new GameError("No such item.");
  if (item && item.slot !== "drop" && owns(db, profileId, itemId)) throw new GameError("They already have that.");
  tx(db, () => {
    if (caseId) grantFreeCase(db, profileId, caseId);
    else if (item!.slot !== "drop") db.prepare("INSERT INTO inventory (profile_id, item_id, acquired_at, source) VALUES (?, ?, ?, 'gift')").run(profileId, itemId, Date.now());
    else {
      if (item!.grant?.cash) db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(item!.grant.cash, profileId);
      for (const [kind, n] of Object.entries(item!.grant?.lifelines ?? {})) addLifelines(db, profileId, kind, n as number);
    }
    db.prepare("INSERT INTO gifts (profile_id, item_id, created_at) VALUES (?, ?, ?)").run(profileId, itemId, Date.now());
  });
}

export function markGiftsSeen(db: DB, profileId: string, ids: number[]) {
  const mark = db.prepare("UPDATE gifts SET seen = 1 WHERE id = ? AND profile_id = ?");
  for (const id of ids.slice(0, 100)) mark.run(Number(id), profileId);
}

/** Roll a rarity with the published odds, using basis points and a crypto RNG. */
export function rollRarity(roll = randomInt(0, 10_000)): Rarity {
  let acc = 0;
  for (const r of RARITIES) {
    acc += Math.round(r.odds * 100);
    if (roll < acc) return r.id;
  }
  return "blue";
}

const REEL_LENGTH = 48;
const PRIZE_INDEX = 40;

/** Give a free case: `caseId`, or a random one. Returns the case id. */
export function grantFreeCase(db: DB, profileId: string, caseId?: string): string {
  const id = caseId ?? CASES[randomInt(0, CASES.length)].id;
  db.prepare("INSERT INTO case_tokens (profile_id, case_id, granted_at) VALUES (?, ?, ?)").run(profileId, id, Date.now());
  return id;
}

export function openCase(db: DB, profileId: string, caseId: string, free = false): CaseResult {
  const def = CASES.find((c) => c.id === caseId);
  if (!def) throw new GameError("No such case.", 404);
  const items = caseItems(caseId);
  const rarity = rollRarity();
  const pool = items.filter((i) => i.rarity === rarity);
  const item = pool[randomInt(0, pool.length)];
  const refundFor = RARITIES.find((r) => r.id === rarity)!.duplicateRefund;

  let duplicate = false;
  tx(db, () => {
    if (free) {
      const token = db.prepare("SELECT id FROM case_tokens WHERE profile_id = ? AND case_id = ? ORDER BY id LIMIT 1").get(profileId, caseId) as { id: number } | undefined;
      if (!token) throw new GameError("You don't have a free one of those.", 404);
      db.prepare("DELETE FROM case_tokens WHERE id = ?").run(token.id);
    } else spend(db, profileId, def.price);
    if (item.grant) {
      // Lifeline packs and cash land straight away; they can't be duplicates.
      if (item.grant.cash) db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(item.grant.cash, profileId);
      for (const [kind, n] of Object.entries(item.grant.lifelines ?? {}))
        db.prepare(
          `INSERT INTO lifelines (profile_id, kind, count) VALUES (?, ?, ?)
           ON CONFLICT(profile_id, kind) DO UPDATE SET count = MIN(?, count + excluded.count)`,
        ).run(profileId, kind, n, MAX_STACK);
    } else {
      duplicate = owns(db, profileId, item.id);
      if (duplicate) db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(refundFor, profileId);
      else db.prepare("INSERT INTO inventory (profile_id, item_id, acquired_at, source) VALUES (?, ?, ?, 'case')").run(profileId, item.id, Date.now());
    }
    db.prepare("INSERT INTO case_openings (profile_id, case_id, item_id, rarity, duplicate, opened_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      profileId,
      caseId,
      item.id,
      rarity,
      duplicate ? 1 : 0,
      Date.now(),
    );
  });

  // Filler for the spinning reel, drawn with the same odds so it looks like the real thing.
  const reel = Array.from({ length: REEL_LENGTH }, (_, i) => {
    if (i === PRIZE_INDEX) return item.id;
    const want = rollRarity(); // one roll per slot, not one per item compared
    const p = items.filter((x) => x.rarity === want);
    return p[randomInt(0, p.length)].id;
  });
  return { caseId, item, rarity, duplicate, refund: duplicate ? refundFor : 0, reel, prizeIndex: PRIZE_INDEX, shop: shopState(db, profileId) };
}
