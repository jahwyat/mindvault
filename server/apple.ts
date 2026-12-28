// Sign in with Apple. The app gets a token from the iPhone; we check Apple really signed it.
// We ask Apple for no name or email: all we keep is its ID for this player in this app.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { SignJWT, createRemoteJWKSet, importPKCS8, jwtVerify, type CryptoKey, type JWTVerifyGetKey } from "jose";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { addDeviceToken, confirmPin, createAppleProfile, getProfile, loginWithPin, refuseBanned } from "./profiles.ts";
import type { CreatedProfile } from "../shared/types.ts";

export interface AppleConfig {
  /** The app's bundle ID (and later a Services ID for the website). */
  audience: string[];
  keys: CryptoKey | JWTVerifyGetKey;
}

export function appleFrom(audience: string | undefined): AppleConfig | null {
  const ids = audience?.split(",").map((s) => s.trim()).filter(Boolean);
  return ids?.length ? { audience: ids, keys: createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys")) } : null;
}

const TTL_MS = 10 * 60_000;
function shortLived<T>() {
  const map = new Map<string, { value: T; expires: number }>();
  return {
    put(key: string, value: T) {
      for (const [k, v] of map) if (v.expires < Date.now()) map.delete(k);
      map.set(key, { value, expires: Date.now() + TTL_MS });
    },
    peek: (key: string) => {
      const v = map.get(key);
      return v && v.expires >= Date.now() ? v.value : undefined;
    },
    drop: (key: string) => void map.delete(key),
  };
}
const nonces = shortLived<true>();
/** Apple IDs that signed in but aren't attached to a player yet. */
const tickets = shortLived<string>();

export function appleNonce(): string {
  const n = randomBytes(24).toString("base64url");
  nonces.put(n, true);
  return n;
}

const failed = () => new GameError("Apple sign-in didn't verify. Try again.", 401, "apple_failed");

/** The Apple ID inside a valid token. Each token is good once. */
export async function verifyAppleToken(token: string, cfg: AppleConfig): Promise<string> {
  const { payload } = await jwtVerify(String(token), cfg.keys as CryptoKey, { issuer: "https://appleid.apple.com", audience: cfg.audience }).catch(() => {
    throw failed();
  });
  const nonce = String(payload.nonce ?? "");
  if (!nonces.peek(nonce) || !payload.sub) throw failed();
  nonces.drop(nonce);
  return payload.sub;
}

const linkedTo = (db: DB, sub: string) => (db.prepare("SELECT profile_id FROM apple_ids WHERE sub = ?").get(sub) as { profile_id: string } | undefined)?.profile_id;
const signedIn = (db: DB, id: string, device: string): CreatedProfile => {
  refuseBanned(db, id);
  return { token: addDeviceToken(db, id, device || "iPhone"), profile: getProfile(db, id)! };
};

export async function appleSignIn(db: DB, token: string, device: string, cfg: AppleConfig): Promise<CreatedProfile | { ticket: string }> {
  const sub = await verifyAppleToken(token, cfg);
  const id = linkedTo(db, sub);
  if (id) return signedIn(db, id, device);
  const ticket = randomUUID();
  tickets.put(ticket, sub);
  return { ticket };
}

const ticketSub = (ticket: string) => {
  const sub = tickets.peek(String(ticket));
  if (!sub) throw new GameError("That took too long. Sign in with Apple again.", 400, "expired");
  return sub;
};

export function linkApple(db: DB, profileId: string, sub: string) {
  if (linkedTo(db, sub) && linkedTo(db, sub) !== profileId) throw new GameError("That Apple ID is already on another account.", 409, "apple_taken");
  const have = db.prepare("SELECT sub FROM apple_ids WHERE profile_id = ?").get(profileId) as { sub: string } | undefined;
  if (have && have.sub !== sub) throw new GameError("This account already has an Apple ID.", 409, "apple_taken");
  db.prepare("INSERT OR IGNORE INTO apple_ids (sub, profile_id, created_at) VALUES (?, ?, ?)").run(sub, profileId, Date.now());
}

export function appleCreate(db: DB, ticket: string, name: string, device: string): CreatedProfile {
  const sub = ticketSub(ticket);
  const id = tx(db, () => {
    const id = createAppleProfile(db, name);
    linkApple(db, id, sub);
    return id;
  });
  tickets.drop(ticket);
  return signedIn(db, id, device);
}

/** "I already play": prove it with name + PIN, and the Apple ID is attached. */
export function appleLinkExisting(db: DB, ticket: string, name: string, pin: string, device: string, from: string): CreatedProfile {
  const sub = ticketSub(ticket);
  const r = loginWithPin(db, name, pin, device, from);
  linkApple(db, r.profile.id, sub);
  tickets.drop(ticket);
  return { token: r.token, profile: getProfile(db, r.profile.id)! };
}

/** Deleting takes a fresh Apple sign-in (if linked) or the PIN. */
export async function confirmDelete(db: DB, id: string, proof: { pin?: unknown; token?: string }, from: string, cfg: AppleConfig | null) {
  const apple = db.prepare("SELECT sub FROM apple_ids WHERE profile_id = ?").get(id) as { sub: string } | undefined;
  if (apple && cfg && proof.token) {
    if ((await verifyAppleToken(proof.token, cfg)) !== apple.sub) throw failed();
    return;
  }
  const { pin_hash } = db.prepare("SELECT pin_hash FROM profiles WHERE id = ?").get(id) as { pin_hash: string | null };
  if (!pin_hash) throw new GameError("Confirm with Sign in with Apple.", 401, "need_apple");
  confirmPin(db, id, proof.pin, from);
}

/**
 * Apple requires telling it when a linked account is deleted. Needs the private key from the
 * developer account (APPLE_KEY_FILE, APPLE_KEY_ID, APPLE_TEAM_ID); without them this does nothing.
 */
export async function revokeApple(code: string | undefined, clientId: string) {
  const { APPLE_KEY_FILE: file, APPLE_KEY_ID: kid, APPLE_TEAM_ID: team } = process.env;
  if (!code || !file || !kid || !team) return;
  const secret = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid })
    .setIssuer(team)
    .setSubject(clientId)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(await importPKCS8(readFileSync(file, "utf8"), "ES256"));
  const post = (path: string, body: Record<string, string>) =>
    fetch(`https://appleid.apple.com/auth/${path}`, { method: "POST", body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...body }) });
  const res = await post("token", { code, grant_type: "authorization_code" });
  const { refresh_token } = (await res.json()) as { refresh_token?: string };
  const done = refresh_token && (await post("revoke", { token: refresh_token, token_type_hint: "refresh_token" }));
  if (!done || !done.ok) console.error("[apple] couldn't revoke a deleted account's token");
}
