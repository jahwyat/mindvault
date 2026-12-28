// Friends: requests, accepting, and side-by-side stats.
import type { CompareStats, Friend, FriendsState, PlayerCard } from "../shared/social.ts";
import { rankFor } from "../shared/ranks.ts";
import type { DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { getProfile } from "./profiles.ts";
import { isBlocked } from "./safety.ts";

const ONLINE_MS = 3 * 60_000;

export function playerCard(db: DB, id: string): PlayerCard {
  const p = getProfile(db, id);
  if (!p) throw new GameError("No such player.", 404);
  const r = rankFor(p.lifetimeEarnings);
  const seen = (db.prepare("SELECT last_seen_at FROM profiles WHERE id = ?").get(id) as { last_seen_at: number }).last_seen_at;
  return { id, name: p.name, cosmetics: p.cosmetics, rank: r.label, rankIcon: r.rank.icon, online: Date.now() - seen < ONLINE_MS };
}

export function compareStats(db: DB, id: string): CompareStats {
  const p = getProfile(db, id)!;
  return {
    lifetimeEarnings: p.lifetimeEarnings,
    bestRun: p.bestRun,
    millionaires: p.millionaires,
    runsPlayed: p.runsPlayed,
    accuracy: p.questionsAnswered ? Math.round((100 * p.questionsCorrect) / p.questionsAnswered) : null,
    fastestMs: p.fastestMs,
    bestLightningStreak: p.bestLightningStreak,
    highestRung: p.highestRung,
  };
}

/** Find a player by sign-in name first, then by display name (if that's unambiguous). */
export function findPlayer(db: DB, name: string): string {
  const n = name.trim();
  if (!n) throw new GameError("Type a name.");
  const byAccount = db.prepare("SELECT id FROM profiles WHERE name = ? COLLATE NOCASE").get(n) as { id: string } | undefined;
  if (byAccount) return byAccount.id;
  const byDisplay = db.prepare("SELECT id FROM profiles WHERE display_name = ? COLLATE NOCASE").all(n) as { id: string }[];
  if (byDisplay.length === 1) return byDisplay[0].id;
  throw new GameError(byDisplay.length ? `More than one player goes by "${n}". Use their sign-in name.` : `No player called "${n}".`, 404);
}

const areFriends = (db: DB, a: string, b: string) =>
  !!db.prepare("SELECT 1 FROM friends WHERE status = 'accepted' AND ((requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?))").get(a, b, b, a);
export const isFriend = areFriends;

export function friendRequest(db: DB, me: string, name: string, id?: string): FriendsState {
  const them = id && getProfile(db, id) ? id : findPlayer(db, name);
  if (them === me) throw new GameError("That's you!");
  // Blocked either way: quietly do nothing, so nobody learns they were blocked.
  if (isBlocked(db, me, them)) return friendsState(db, me);
  if (areFriends(db, me, them)) throw new GameError("You're already friends.");
  // They already asked you? Then this just accepts it.
  const reverse = db.prepare("SELECT 1 FROM friends WHERE requester = ? AND addressee = ? AND status = 'pending'").get(them, me);
  if (reverse) db.prepare("UPDATE friends SET status = 'accepted' WHERE requester = ? AND addressee = ?").run(them, me);
  else db.prepare("INSERT OR IGNORE INTO friends (requester, addressee, status, created_at) VALUES (?, ?, 'pending', ?)").run(me, them, Date.now());
  return friendsState(db, me);
}

export function friendRespond(db: DB, me: string, them: string, accept: boolean): FriendsState {
  const r = accept
    ? db.prepare("UPDATE friends SET status = 'accepted' WHERE requester = ? AND addressee = ? AND status = 'pending'").run(them, me)
    : db.prepare("DELETE FROM friends WHERE requester = ? AND addressee = ? AND status = 'pending'").run(them, me);
  if (!r.changes) throw new GameError("That request is gone.", 404);
  return friendsState(db, me);
}

/** Unfriend, or withdraw a request you sent. */
export function friendRemove(db: DB, me: string, them: string): FriendsState {
  db.prepare("DELETE FROM friends WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)").run(me, them, them, me);
  return friendsState(db, me);
}

function record(db: DB, me: string, them: string) {
  const rows = db
    .prepare(
      `SELECT winner FROM vs_matches WHERE status = 'done'
       AND ((challenger = ? AND opponent = ?) OR (challenger = ? AND opponent = ?))`,
    )
    .all(me, them, them, me) as { winner: string | null }[];
  return {
    wins: rows.filter((r) => r.winner === me).length,
    losses: rows.filter((r) => r.winner === them).length,
    ties: rows.filter((r) => r.winner === null).length,
  };
}

export function friendsState(db: DB, me: string): FriendsState {
  const rows = db.prepare("SELECT requester, addressee, status FROM friends WHERE requester = ? OR addressee = ?").all(me, me) as {
    requester: string;
    addressee: string;
    status: string;
  }[];
  const friends: Friend[] = [];
  const incoming: PlayerCard[] = [];
  const outgoing: PlayerCard[] = [];
  for (const r of rows) {
    const other = r.requester === me ? r.addressee : r.requester;
    if (!getProfile(db, other)) continue;
    if (r.status === "accepted") friends.push({ ...playerCard(db, other), stats: compareStats(db, other), record: record(db, me, other) });
    else if (r.addressee === me) incoming.push(playerCard(db, other));
    else outgoing.push(playerCard(db, other));
  }
  friends.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  return { friends, incoming, outgoing, me: compareStats(db, me) };
}

export const pendingFriendRequests = (db: DB, me: string) =>
  (db.prepare("SELECT COUNT(*) AS n FROM friends WHERE addressee = ? AND status = 'pending'").get(me) as { n: number }).n;
