// Passkeys: Face ID / Windows Hello as a second way to sign in. Name + PIN keeps working.
// The device keeps the private key; we store only the public one.
import { randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type WebAuthnCredential,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { addDeviceToken, getProfile, refuseBanned } from "./profiles.ts";
import type { CreatedProfile, PasskeyInfo } from "../shared/types.ts";

export interface RelyingParty {
  id: string;
  origin: string;
}

/** Passkeys are tied to a domain name, so they're off when the public address is a bare IP. */
export function rpFrom(publicUrl: string | null): RelyingParty | null {
  if (!publicUrl) return { id: "localhost", origin: "http://localhost:5173" };
  const u = new URL(publicUrl);
  return /^[\d.]+$|:/.test(u.hostname) ? null : { id: u.hostname, origin: u.origin };
}

// Deliberately not a numbered migration in db.ts, so this table can't get out of step with them.
export function initPasskeys(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
}

const TTL_MS = 5 * 60_000;
const challenges = new Map<string, { challenge: string; expires: number }>();

function remember(key: string, challenge: string) {
  const now = Date.now();
  for (const [k, c] of challenges) if (c.expires < now) challenges.delete(k);
  challenges.set(key, { challenge, expires: now + TTL_MS });
}

/** Each challenge can be answered once. */
function take(key: string): string {
  const c = challenges.get(key);
  challenges.delete(key);
  if (!c || c.expires < Date.now()) throw new GameError("That took too long. Try again.", 400, "expired");
  return c.challenge;
}

const failed = () => new GameError("That didn't verify. Try again.", 400, "bad_passkey");

export async function registerOptions(db: DB, profileId: string, rp: RelyingParty) {
  const p = getProfile(db, profileId)!;
  const have = db.prepare("SELECT id FROM passkeys WHERE profile_id = ?").all(profileId) as { id: string }[];
  const options = await generateRegistrationOptions({
    rpName: "Mindvault",
    rpID: rp.id,
    userID: new TextEncoder().encode(profileId),
    userName: p.accountName,
    excludeCredentials: have.map((c) => ({ id: c.id })),
    // "platform": only this device's own Face ID / Hello, no QR code or security key screens.
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
  remember(`reg:${profileId}`, options.challenge);
  return options;
}

export async function registerFinish(db: DB, profileId: string, response: RegistrationResponseJSON, label: string, rp: RelyingParty) {
  const expectedChallenge = take(`reg:${profileId}`);
  const result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true }).catch(() => {
    throw failed();
  });
  if (!result.verified) throw failed();
  const c = result.registrationInfo.credential;
  db.prepare("INSERT INTO passkeys (id, profile_id, public_key, counter, transports, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    c.id, profileId, c.publicKey, c.counter, JSON.stringify(c.transports ?? []), label.slice(0, 60) || "device", Date.now(),
  );
}

export async function loginOptions(rp: RelyingParty) {
  // No allowCredentials: the device offers whichever Mindvault passkey it holds, so no name is typed.
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
  const id = randomUUID();
  remember(`login:${id}`, options.challenge);
  return { id, options };
}

export async function loginFinish(db: DB, id: string, response: AuthenticationResponseJSON, device: string, rp: RelyingParty): Promise<CreatedProfile> {
  const expectedChallenge = take(`login:${id}`);
  const row = db.prepare("SELECT * FROM passkeys WHERE id = ?").get(String(response?.id)) as
    | { id: string; profile_id: string; public_key: Uint8Array; counter: number; transports: string }
    | undefined;
  if (!row) throw new GameError("That passkey isn't set up here any more. Sign in with your name and PIN.", 404, "unknown_passkey");
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
    credential: { id: row.id, publicKey: new Uint8Array(row.public_key), counter: row.counter, transports: JSON.parse(row.transports) as WebAuthnCredential["transports"] },
  }).catch(() => {
    throw failed();
  });
  if (!result.verified) throw failed();
  db.prepare("UPDATE passkeys SET counter = ? WHERE id = ?").run(result.authenticationInfo.newCounter, row.id);
  refuseBanned(db, row.profile_id);
  const token = addDeviceToken(db, row.profile_id, device || "another device");
  return { profile: getProfile(db, row.profile_id)!, token };
}

export function listPasskeys(db: DB, profileId: string): PasskeyInfo[] {
  return db
    .prepare("SELECT id, label, created_at AS createdAt FROM passkeys WHERE profile_id = ? ORDER BY created_at")
    .all(profileId)
    .map((r) => ({ ...r }) as unknown as PasskeyInfo);
}

export function removePasskey(db: DB, profileId: string, id: string) {
  db.prepare("DELETE FROM passkeys WHERE id = ? AND profile_id = ?").run(id, profileId);
}
