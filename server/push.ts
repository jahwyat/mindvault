// Apple push notifications, for co-op invites. Off until APNS_KEY_FILE, APNS_KEY_ID and APNS_TEAM_ID
// are set (deploy/pi/set-push.sh). Daily reminders don't come through here: the phone schedules those.
import { readFileSync } from "node:fs";
import { connect } from "node:http2";
import { SignJWT, importPKCS8 } from "jose";
import type { DB } from "./db.ts";
import { GameError } from "./engine.ts";

const TOPIC = "mindvault.lol";
const PER_PLAYER = 5;

export interface Alert { title: string; body: string; room: string }
export type Deliver = (token: string, alert: Alert) => Promise<{ status: number; reason: string }>;

export function savePushToken(db: DB, profileId: string, token: unknown) {
  if (typeof token !== "string" || !/^[0-9a-f]{32,200}$/i.test(token)) throw new GameError("That isn't a device token.");
  // One phone, one account: signing in as someone else moves the token.
  db.prepare("INSERT OR REPLACE INTO push_tokens (token, profile_id, updated_at) VALUES (?, ?, ?)").run(token, profileId, Date.now());
  db.prepare(
    "DELETE FROM push_tokens WHERE profile_id = ? AND token NOT IN (SELECT token FROM push_tokens WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?)",
  ).run(profileId, profileId, PER_PLAYER);
}

export const removePushToken = (db: DB, profileId: string, token: unknown) =>
  void db.prepare("DELETE FROM push_tokens WHERE profile_id = ? AND token = ?").run(profileId, String(token ?? ""));

export async function pushTo(db: DB, deliver: Deliver | null, profileId: string, alert: Alert) {
  if (!deliver) return;
  const rows = db.prepare("SELECT token FROM push_tokens WHERE profile_id = ?").all(profileId) as { token: string }[];
  for (const { token } of rows) {
    try {
      const { status, reason } = await deliver(token, alert);
      // Apple says this phone no longer has the app.
      if (status === 410 || reason === "BadDeviceToken") db.prepare("DELETE FROM push_tokens WHERE token = ?").run(token);
      else if (status !== 200) console.error(`[push] Apple refused: ${status} ${reason}`);
    } catch (err) {
      console.error("[push] send failed:", (err as Error).message);
    }
  }
}

export function apnsDeliver(env = process.env): Deliver | null {
  const { APNS_KEY_FILE: file, APNS_KEY_ID: kid, APNS_TEAM_ID: team } = env;
  if (!file || !kid || !team) return null;
  let jwt = { value: "", made: 0 };
  /** Apple rejects tokens older than an hour, and also ones renewed too often. */
  const bearer = async () => {
    if (Date.now() - jwt.made > 40 * 60_000) {
      const key = await importPKCS8(readFileSync(file, "utf8"), "ES256");
      jwt = { value: await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid }).setIssuer(team).setIssuedAt().sign(key), made: Date.now() };
    }
    return jwt.value;
  };
  return async (token, { title, body, room }) => {
    const auth = await bearer();
    // TestFlight and App Store builds both use the production address.
    const session = connect("https://api.push.apple.com");
    try {
      return await new Promise((resolve, reject) => {
        session.on("error", reject);
        const req = session.request({
          ":method": "POST",
          ":path": `/3/device/${token}`,
          authorization: `bearer ${auth}`,
          "apns-topic": TOPIC,
          "apns-push-type": "alert",
          "apns-expiration": String(Math.floor(Date.now() / 1000) + 10 * 60),
        });
        let status = 0;
        let text = "";
        req.setTimeout(15_000, () => reject(new Error("timed out")));
        req.on("response", (h) => (status = Number(h[":status"])));
        req.on("data", (d) => (text += d));
        req.on("end", () => resolve({ status, reason: text ? (JSON.parse(text) as { reason?: string }).reason ?? "" : "" }));
        req.on("error", reject);
        req.end(JSON.stringify({ aps: { alert: { title, body }, sound: "default" }, room }));
      });
    } finally {
      session.close();
    }
  };
}
