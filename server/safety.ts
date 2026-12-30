import { removeAvatar, renameProfile } from "./profiles.ts";
import type { OpenReport, ReportAction } from "../shared/types.ts";
// Block, report, account deletion and the (deliberately light) name check.
// People can call themselves what they like; if others don't care for it, they block.
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { getProfile } from "./profiles.ts";

// Hard slurs only. Swearing and crude jokes are fine.
const SLURS = ["nigger", "nigga", "faggot", "kike", "wetback"];
const LOOKALIKE: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "@": "a", $: "s", "!": "i" };

export function nameAllowed(name: string): boolean {
  const plain = [...name.toLowerCase()].map((c) => LOOKALIKE[c] ?? c).join("").replace(/[^a-z]/g, "");
  return !SLURS.some((s) => plain.includes(s));
}

export const REPORT_REASONS = ["Name", "Picture", "Behavior"];

/** True if either one has blocked the other. */
export const isBlocked = (db: DB, a: string, b: string) =>
  !!db.prepare("SELECT 1 FROM blocks WHERE (blocker = ? AND blocked = ?) OR (blocker = ? AND blocked = ?)").get(a, b, b, a);

type Open = { id: string; challenger: string; opponent: string; wager: number; status: string };
const refund = (db: DB, who: string, amount: number) => db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(amount, who);

/** Hand back whatever each side has put into an unfinished match. */
function refundMatch(db: DB, m: Open) {
  if (m.status !== "pending" && m.status !== "active") return;
  refund(db, m.challenger, m.wager);
  if (m.status === "active") refund(db, m.opponent, m.wager);
}

const matchesOf = (db: DB, a: string) => db.prepare("SELECT * FROM vs_matches WHERE challenger = ? OR opponent = ?").all(a, a) as unknown as Open[];

export function blockPlayer(db: DB, me: string, them: string) {
  if (me === them || !getProfile(db, them)) throw new GameError("No such player.", 404);
  tx(db, () => {
    const friends = db.prepare("SELECT 1 FROM friends WHERE status = 'accepted' AND ((requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?))").get(me, them, them, me);
    db.prepare("INSERT OR IGNORE INTO blocks (blocker, blocked, was_friends) VALUES (?, ?, ?)").run(me, them, friends ? 1 : 0);
    db.prepare("DELETE FROM friends WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)").run(me, them, them, me);
    for (const m of matchesOf(db, me)) {
      // A match that's on, or one I've already played my side of, stands: blocking isn't a refund button.
      if ((m.challenger !== them && m.opponent !== them) || m.status !== "pending") continue;
      if (m.challenger === me && db.prepare("SELECT 1 FROM vs_answers WHERE match_id = ?").get(m.id)) continue;
      refundMatch(db, m);
      db.prepare("UPDATE vs_matches SET status = 'cancelled', finished_at = ? WHERE id = ?").run(Date.now(), m.id);
    }
  });
}

/** Undo a block. If they were friends before it, they are again. */
export function unblockPlayer(db: DB, me: string, them: string) {
  tx(db, () => {
    const row = db.prepare("SELECT was_friends FROM blocks WHERE blocker = ? AND blocked = ?").get(me, them) as { was_friends: number } | undefined;
    if (!row) return;
    db.prepare("DELETE FROM blocks WHERE blocker = ? AND blocked = ?").run(me, them);
    if (!row.was_friends) return;
    // They blocked me too: the friendship comes back when they unblock.
    if (isBlocked(db, me, them)) db.prepare("UPDATE blocks SET was_friends = 1 WHERE blocker = ? AND blocked = ?").run(them, me);
    else db.prepare("INSERT OR IGNORE INTO friends (requester, addressee, status, created_at) VALUES (?, ?, 'accepted', ?)").run(me, them, Date.now());
  });
}

export function blockedList(db: DB, me: string): { id: string; name: string }[] {
  return (db.prepare("SELECT blocked FROM blocks WHERE blocker = ?").all(me) as { blocked: string }[]).map((r) => ({ id: r.blocked, name: getProfile(db, r.blocked)!.name }));
}

export function reportPlayer(db: DB, me: string, them: string, reason: string) {
  const p = me === them ? null : getProfile(db, them);
  if (!p) throw new GameError("No such player.", 404);
  if (!REPORT_REASONS.includes(reason)) throw new GameError("Pick a reason.");
  db.prepare("INSERT OR IGNORE INTO player_reports (reporter, reported, reason, name_then, created_at) VALUES (?, ?, ?, ?, ?)").run(me, them, reason, p.name, Date.now());
}

/** Shut someone out without erasing them, so the name can't simply be registered again. */
export function setBanned(db: DB, id: string, banned: boolean) {
  db.prepare("UPDATE profiles SET banned_at = ? WHERE id = ?").run(banned ? Date.now() : null, id);
}

/** The name others see is replaced; the sign-in name stays, so they can still get in. */
export const resetName = (db: DB, id: string) => renameProfile(db, id, `Player ${id.slice(0, 6)}`);

export const isAdmin = (db: DB, id: string) => !!db.prepare("SELECT 1 FROM profiles WHERE id = ? AND is_admin = 1").get(id);

export function openReports(db: DB): OpenReport[] {
  return db
    .prepare(
      `SELECT p.id, COALESCE(p.display_name, p.name) name, group_concat(DISTINCT r.reason) reasons, COUNT(DISTINCT r.reporter) count
       FROM player_reports r JOIN profiles p ON p.id = r.reported GROUP BY p.id ORDER BY MIN(r.created_at)`,
    )
    .all() as unknown as OpenReport[];
}

/** Act on everything filed against one player, then clear it. */
export function resolveReport(db: DB, id: string, action: ReportAction) {
  if (!db.prepare("SELECT 1 FROM profiles WHERE id = ?").get(id)) throw new GameError("No such player.", 404);
  if (action === "picture") removeAvatar(db, id);
  else if (action === "name") resetName(db, id);
  else if (action === "ban") {
    if (isAdmin(db, id)) throw new GameError("That's the owner's account.");
    setBanned(db, id, true);
  } else if (action !== "dismiss") throw new GameError("Unknown action.");
  db.prepare("DELETE FROM player_reports WHERE reported = ?").run(id);
}

/** Everything tied to the account, for good. Needs initPasskeys to have run. */
export function deleteAccount(db: DB, id: string) {
  tx(db, () => {
    for (const m of matchesOf(db, id)) {
      // Only the other player's money matters; this account is going away.
      refundMatch(db, m);
      db.prepare("DELETE FROM vs_answers WHERE match_id = ?").run(m.id);
      db.prepare("DELETE FROM vs_matches WHERE id = ?").run(m.id);
    }
    // Their written questions leave the game, and the "Written by" credit goes with their name.
    const written = db.prepare("SELECT id FROM question_submissions WHERE profile_id = ?").all(id) as { id: number }[];
    for (const s of written) {
      const q = db.prepare("SELECT explanation FROM questions WHERE id = ?").get(`community-${s.id}`) as { explanation: string } | undefined;
      if (q) db.prepare("UPDATE questions SET status = 'retired', explanation = ? WHERE id = ?").run(q.explanation.replace(/\s*\(Written by .*\)\s*$/, ""), `community-${s.id}`);
    }
    db.prepare("DELETE FROM run_answers WHERE run_id IN (SELECT id FROM runs WHERE profile_id = ?)").run(id);
    for (const table of ["runs", "category_stats", "seen_questions", "question_reports", "profile_tokens", "inventory", "case_openings", "case_tokens", "avatars", "lifelines", "mystery_plays", "question_submissions", "trail_runs", "trail_stamps", "trail_streaks", "passkeys", "apple_ids", "push_tokens"])
      db.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).run(id);
    db.prepare("DELETE FROM friends WHERE requester = ? OR addressee = ?").run(id, id);
    db.prepare("DELETE FROM blocks WHERE blocker = ? OR blocked = ?").run(id, id);
    db.prepare("DELETE FROM player_reports WHERE reporter = ? OR reported = ?").run(id, id);
    db.prepare("DELETE FROM profiles WHERE id = ?").run(id);
  });
}
