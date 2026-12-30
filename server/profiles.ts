// Identity: your name is your account, protected by a 4-digit PIN. Each signed-in device holds its
// own secret key, so you stay signed in and only need name + PIN on a new device.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { playedToday } from "./mystery.ts";
import { roadStreak, trailDoneToday } from "./trail.ts";
import { pendingFriendRequests } from "./friends.ts";
import { vsInbox } from "./vs.ts";
import type { CreatedProfile, PlayerCard, PlayerLookup, Profile, RecentRun } from "../shared/types.ts";

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");

/** Wrong PINs allowed per (account, connection) before that connection must wait. */
export const PIN_MAX_FAILURES = 5;
/** Each lockout of the same connection lasts longer. */
const PIN_LOCKS_MS = [15, 60, 24 * 60].map((m) => m * 60_000);
/** Wrong PINs per account per day across all connections: stops guessing spread over many addresses. */
export const ACCOUNT_MAX_FAILURES = 40;
const accountGuesses = new Map<string, { failures: number; resetAt: number }>();

// Lockouts are keyed by account AND the guesser's address, never by account alone: someone spamming
// wrong PINs for your name only locks themselves out, and you can still sign in from your own devices.
const pinGuesses = new Map<string, { failures: number; lockedUntil: number; locks: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, g] of pinGuesses) if (g.lockedUntil < now - 86_400_000 && g.failures === 0) pinGuesses.delete(k);
}, 60 * 60_000).unref();

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Invisible and direction-flipping characters make blank names and look-alikes of other people.
  const name = raw.normalize("NFC").replace(/[\u0000-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 20 && /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : null;
}

export function cleanPin(raw: unknown): string | null {
  const pin = String(raw ?? "");
  return /^\d{4}$/.test(pin) ? pin : null;
}

function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

function pinMatches(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(pin, salt, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Case-insensitive name lookup: names are how players find their account again. */
export function findProfileByName(db: DB, name: string): { id: string; name: string } | null {
  const r = db.prepare("SELECT id, name FROM profiles WHERE name = ? COLLATE NOCASE").get(name) as { id: string; name: string } | undefined;
  return r ? { ...r } : null;
}

/** First step of the welcome screen: is this a new name or an existing account? */
export function lookupPlayer(db: DB, name: string): PlayerLookup {
  const r = db.prepare("SELECT name, pin_hash FROM profiles WHERE name = ? COLLATE NOCASE").get(name) as { name: string; pin_hash: string | null } | undefined;
  return r ? { exists: true, name: r.name, hasPin: !!r.pin_hash } : { exists: false, name, hasPin: false };
}

export function addDeviceToken(db: DB, profileId: string, label: string): string {
  const token = newToken();
  db.prepare("INSERT INTO profile_tokens (token_hash, profile_id, label, created_at) VALUES (?, ?, ?, ?)").run(hashToken(token), profileId, label.slice(0, 60), Date.now());
  return token;
}

export function createProfile(db: DB, name: string, pin: string, device: string): CreatedProfile {
  if (findProfileByName(db, name)) throw new GameError(`There's already a player called ${name}.`, 409, "name_taken");
  const id = randomUUID();
  const now = Date.now();
  // profiles.token_hash is a legacy column (pre multi-device); device keys live in profile_tokens.
  db.prepare("INSERT INTO profiles (id, token_hash, name, created_at, last_seen_at, pin_hash) VALUES (?, '', ?, ?, ?, ?)").run(id, name, now, now, hashPin(pin));
  const token = addDeviceToken(db, id, device || "first device");
  return { profile: getProfile(db, id)!, token };
}

/** Throws unless the PIN is right. Every place that asks for a PIN shares these limits. */
function checkPin(id: string, stored: string, pin: string, from: string) {
  const key = `${id}|${from}`;
  const now = Date.now();
  const g = pinGuesses.get(key) ?? { failures: 0, lockedUntil: 0, locks: 0 };
  if (g.lockedUntil > now) {
    const mins = Math.ceil((g.lockedUntil - now) / 60_000);
    throw new GameError(`Too many wrong PINs from this device. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`, 423, "locked");
  }
  let all = accountGuesses.get(id);
  if (!all || all.resetAt < now) accountGuesses.set(id, (all = { failures: 0, resetAt: now + 86_400_000 }));
  if (all.failures >= ACCOUNT_MAX_FAILURES) throw new GameError("Too many wrong PINs for this account. PIN sign-in is paused until tomorrow.", 423, "locked");
  if (!pinMatches(pin, stored)) {
    all.failures++;
    g.failures++;
    if (g.failures >= PIN_MAX_FAILURES) {
      const wait = PIN_LOCKS_MS[Math.min(g.locks, PIN_LOCKS_MS.length - 1)];
      pinGuesses.set(key, { failures: 0, lockedUntil: now + wait, locks: g.locks + 1 });
      throw new GameError("Too many wrong PINs from this device. Wait a while and try again.", 423, "locked");
    }
    pinGuesses.set(key, g);
    const left = PIN_MAX_FAILURES - g.failures;
    throw new GameError(`Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`, 401, "wrong_pin");
  }
  pinGuesses.delete(key);
}

/** For things a borrowed, signed-in phone shouldn't be able to do. Accounts without a PIN pass. */
export function confirmPin(db: DB, id: string, pin: unknown, from: string) {
  const r = db.prepare("SELECT pin_hash FROM profiles WHERE id = ?").get(id) as { pin_hash: string | null };
  if (r.pin_hash) checkPin(id, r.pin_hash, String(pin ?? ""), from);
}

export function refuseBanned(db: DB, id: string) {
  if (db.prepare("SELECT 1 FROM profiles WHERE id = ? AND banned_at IS NOT NULL").get(id)) throw new GameError("This account has been suspended.", 403, "banned");
}

/** A player who signs in with Apple: no PIN unless they set one. */
export function createAppleProfile(db: DB, name: string): string {
  if (findProfileByName(db, name)) throw new GameError(`There's already a player called ${name}.`, 409, "name_taken");
  const id = randomUUID();
  const now = Date.now();
  db.prepare("INSERT INTO profiles (id, token_hash, name, created_at, last_seen_at) VALUES (?, '', ?, ?, ?)").run(id, name, now, now);
  return id;
}

/** Sign in on a new device with name + PIN. `from` identifies the guesser (their IP) for lockouts. */
export function loginWithPin(db: DB, name: string, pin: string, device: string, from: string): CreatedProfile {
  const r = db.prepare("SELECT id, pin_hash FROM profiles WHERE name = ? COLLATE NOCASE").get(name) as { id: string; pin_hash: string | null } | undefined;
  if (!r) throw new GameError(`No player called ${name}.`, 404, "no_such_player");
  if (!r.pin_hash) throw new GameError("This account doesn't have a PIN yet. Open Mindvault on the device you played on before to create one.", 409, "no_pin");
  checkPin(r.id, r.pin_hash, pin, from);
  refuseBanned(db, r.id);
  const token = addDeviceToken(db, r.id, device || "another device");
  return { profile: getProfile(db, r.id)!, token };
}

/** Set or change the PIN from a device that's already signed in. */
export function setPin(db: DB, profileId: string, pin: string) {
  db.prepare("UPDATE profiles SET pin_hash = ? WHERE id = ?").run(hashPin(pin), profileId);
}

export function authenticate(db: DB, id: string | undefined, token: string | undefined): string | null {
  if (!id || !token) return null;
  const row = db.prepare("SELECT profile_id FROM profile_tokens WHERE token_hash = ?").get(hashToken(token)) as { profile_id: string } | undefined;
  if (!row || row.profile_id !== id) return null;
  if (db.prepare("SELECT 1 FROM profiles WHERE id = ? AND banned_at IS NOT NULL").get(id)) return null;
  db.prepare("UPDATE profiles SET last_seen_at = ? WHERE id = ?").run(Date.now(), id);
  return id;
}

/** Sign this device out: its key stops working; other devices are unaffected. */
export function forgetDevice(db: DB, token: string) {
  db.prepare("DELETE FROM profile_tokens WHERE token_hash = ?").run(hashToken(token));
}

/** For "someone else got into my account": every other device and passkey stops working. */
export function signOutOthers(db: DB, profileId: string, keepToken: string, keepPasskey: string | null) {
  db.prepare("DELETE FROM profile_tokens WHERE profile_id = ? AND token_hash != ?").run(profileId, hashToken(keepToken));
  db.prepare("DELETE FROM passkeys WHERE profile_id = ? AND id != ?").run(profileId, keepPasskey ?? "");
}

/** Changes the display name only. The sign-in name stays what the account was created with. */
export function renameProfile(db: DB, id: string, name: string) {
  db.prepare("UPDATE profiles SET display_name = ? WHERE id = ?").run(name, id);
}

const IMAGE_TYPES: [string, (b: Buffer) => boolean][] = [
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ["image/webp", (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"],
];
export const AVATAR_MAX_BYTES = 300_000;

/** Save a profile picture sent as a data URL. The type comes from the file's own bytes, not the claim. */
export function setAvatar(db: DB, id: string, dataUrl: string) {
  const m = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new GameError("That doesn't look like an image.");
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > AVATAR_MAX_BYTES) throw new GameError("That picture is too big.", 413);
  const mime = IMAGE_TYPES.find(([, test]) => test(bytes))?.[0];
  if (!mime) throw new GameError("Use a JPEG, PNG or WebP picture.");
  tx(db, () => {
    db.prepare("INSERT INTO avatars (profile_id, mime, data) VALUES (?, ?, ?) ON CONFLICT(profile_id) DO UPDATE SET mime = excluded.mime, data = excluded.data").run(id, mime, bytes);
    // A new picture should actually show, so take off any case icon covering it.
    db.prepare("UPDATE profiles SET avatar_at = ?, equip_icon = NULL WHERE id = ?").run(Date.now(), id);
  });
}

export function removeAvatar(db: DB, id: string) {
  tx(db, () => {
    db.prepare("DELETE FROM avatars WHERE profile_id = ?").run(id);
    db.prepare("UPDATE profiles SET avatar_at = NULL WHERE id = ?").run(id);
  });
}

export function getAvatar(db: DB, id: string) {
  return db.prepare("SELECT mime, data FROM avatars WHERE profile_id = ?").get(id) as { mime: string; data: Uint8Array } | undefined;
}

export function recentRuns(db: DB, id: string, n = 15): RecentRun[] {
  return db
    .prepare(
      `SELECT id, ended_at AS endedAt, outcome, cleared, payout, mode, categories FROM runs
       WHERE profile_id = ? ORDER BY ended_at DESC LIMIT ?`,
    )
    .all(id, n)
    .map((r) => {
      const row = r as Record<string, string | number>;
      return { ...row, categories: JSON.parse(row.categories as string) } as unknown as RecentRun;
    });
}

export function getProfile(db: DB, id: string): Profile | null {
  const r = db.prepare("SELECT * FROM profiles WHERE id = ?").get(id) as Record<string, number | string | null> | undefined;
  if (!r) return null;
  const stats = db
    .prepare("SELECT category_id AS categoryId, answered, correct FROM category_stats WHERE profile_id = ? ORDER BY answered DESC")
    .all(id) as unknown as Profile["categoryStats"];
  return {
    id: r.id as string,
    name: ((r.display_name as string | null) ?? r.name) as string,
    accountName: r.name as string,
    createdAt: r.created_at as number,
    lifetimeEarnings: r.lifetime_earnings as number,
    bestRun: r.best_run as number,
    runsPlayed: r.runs_played as number,
    questionsAnswered: r.questions_answered as number,
    questionsCorrect: r.questions_correct as number,
    millionaires: r.millionaires as number,
    deepRuns: (r.deep_runs as number) ?? 0,
    freeCases: (db.prepare("SELECT COUNT(*) AS n FROM case_tokens WHERE profile_id = ?").get(id) as { n: number }).n,
    mysteryDone: playedToday(db, id),
    trailDone: trailDoneToday(db, id),
    roadStreak: roadStreak(db, id).current,
    inbox: { friends: pendingFriendRequests(db, id), vs: vsInbox(db, id) },
    highestRung: r.highest_rung as number,
    fastestMs: (r.fastest_ms as number | null) ?? null,
    bestLightningStreak: r.best_lightning_streak as number,
    hasPin: !!r.pin_hash,
    hasApple: !!db.prepare("SELECT 1 FROM apple_ids WHERE profile_id = ?").get(id),
    reports: r.is_admin ? (db.prepare("SELECT COUNT(DISTINCT reported) n FROM player_reports").get() as { n: number }).n : undefined,
    canRate: canRate(r.name as string),
    gifts: db.prepare("SELECT id, item_id AS item FROM gifts WHERE profile_id = ? AND seen = 0 ORDER BY id").all(id) as unknown as { id: number; item: string }[],
    balance: r.balance as number,
    cosmetics: {
      name: r.equip_name as string | null,
      title: r.equip_title as string | null,
      frame: r.equip_frame as string | null,
      icon: r.equip_icon as string | null,
      fx: r.equip_fx as string | null,
      answer: r.equip_answer as string | null,
      picture: (r.avatar_at as number | null) ?? null,
    },
    categoryStats: stats.map((s) => ({ ...s })),
  };
}

/** Players trusted to set question ratings by hand (MINDVAULT_RATERS, comma-separated; default Jah). */
export function canRate(name: string): boolean {
  const raters = (process.env.MINDVAULT_RATERS ?? "Jah").split(",").map((n) => n.trim().toLowerCase());
  return raters.includes(name.toLowerCase());
}

/** Someone's public card, as `me` sees it (the friend button depends on where you stand). */
export function playerCard(db: DB, me: string, id: string): PlayerCard {
  const p = getProfile(db, id);
  if (!p) throw new GameError("No such player.", 404);
  const link = db.prepare("SELECT requester, status FROM friends WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)").get(me, id, id, me) as
    | { requester: string; status: string }
    | undefined;
  const relation: PlayerCard["relation"] =
    id === me ? "self" : !link ? "none" : link.status === "accepted" ? "friend" : link.requester === me ? "sent" : "received";
  const stamps = (db.prepare("SELECT COUNT(*) AS n FROM trail_stamps WHERE profile_id = ?").get(id) as { n: number }).n;
  return {
    id,
    name: p.name,
    cosmetics: p.cosmetics,
    createdAt: p.createdAt,
    lifetimeEarnings: p.lifetimeEarnings,
    millionaires: p.millionaires,
    runsPlayed: p.runsPlayed,
    questionsAnswered: p.questionsAnswered,
    questionsCorrect: p.questionsCorrect,
    highestRung: p.highestRung,
    bestLightningStreak: p.bestLightningStreak,
    roadStreak: p.roadStreak,
    stamps,
    relation,
  };
}
