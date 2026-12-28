import { describe, expect, it } from "vitest";
import { SignJWT, generateKeyPair } from "jose";
import { openDb } from "./db.ts";
import { createProfile, getAvatar, getProfile, loginWithPin, renameProfile, setAvatar } from "./profiles.ts";
import { initPasskeys } from "./passkeys.ts";
import { appleNonce, appleSignIn, appleCreate, appleLinkExisting, linkApple, verifyAppleToken, confirmDelete } from "./apple.ts";
import { deleteAccount, isAdmin, openReports, reportPlayer, resolveReport, setBanned } from "./safety.ts";

const AUD = "mindvault.lol";
const keys = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
const cfg = { audience: [AUD], keys: keys.publicKey };
const token = (sub: string, nonce: string, o: { aud?: string; iss?: string; key?: CryptoKey; exp?: string } = {}) =>
  new SignJWT({ nonce }).setProtectedHeader({ alg: "RS256" }).setSubject(sub).setIssuer(o.iss ?? "https://appleid.apple.com").setAudience(o.aud ?? AUD).setIssuedAt().setExpirationTime(o.exp ?? "5m").sign(o.key ?? keys.privateKey);
const setup = () => {
  const db = openDb(":memory:");
  initPasskeys(db);
  return db;
};
const signIn = async (db: ReturnType<typeof openDb>, sub: string) => appleSignIn(db, await token(sub, appleNonce()), "iPhone", cfg);
const code = (p: Promise<unknown>) => p.then(() => "no error", (e) => (e as { code?: string }).code);

describe("Sign in with Apple", () => {
  it("accepts only a fresh token that Apple signed for this app", async () => {
    const good = appleNonce();
    expect(await verifyAppleToken(await token("a1", good), cfg)).toBe("a1");
    expect(await code(verifyAppleToken(await token("a1", good), cfg))).toBe("apple_failed"); // replayed
    for (const bad of [{ aud: "com.evil.app" }, { iss: "https://evil.example" }, { key: other.privateKey }, { exp: "-1m" }])
      expect(await code(verifyAppleToken(await token("a1", appleNonce(), bad), cfg))).toBe("apple_failed");
    expect(await code(verifyAppleToken(await token("a1", "made-up"), cfg))).toBe("apple_failed");
  });

  it("an existing player links with name and PIN, then Apple alone signs them in", async () => {
    const db = setup();
    const josh = createProfile(db, "Josh", "4821", "PC").profile;
    const first = await signIn(db, "sub-josh");
    if (!("ticket" in first)) throw new Error("expected an unlinked sign-in");
    expect(() => appleLinkExisting(db, first.ticket, "Josh", "0000", "iPhone", "1.1.1.1")).toThrow(/Wrong PIN/);
    expect(appleLinkExisting(db, first.ticket, "Josh", "4821", "iPhone", "1.1.1.1").profile.id).toBe(josh.id);
    const again = await signIn(db, "sub-josh");
    expect("profile" in again && again.profile.id).toBe(josh.id);
    expect("profile" in again && again.profile.hasApple).toBe(true);
  });

  it("a new player picks a name and needs no PIN; the ticket works once", async () => {
    const db = setup();
    const r = await signIn(db, "sub-new");
    if (!("ticket" in r)) throw new Error("expected an unlinked sign-in");
    expect(appleCreate(db, r.ticket, "Newbie", "iPhone").profile).toMatchObject({ hasPin: false, hasApple: true });
    expect(() => appleCreate(db, r.ticket, "Another", "iPhone")).toThrow();
  });

  it("one Apple ID, one account", async () => {
    const db = setup();
    const a = createProfile(db, "Ann", "1111", "x").profile.id;
    const b = createProfile(db, "Bob", "2222", "x").profile.id;
    linkApple(db, a, "sub-1");
    expect(() => linkApple(db, b, "sub-1")).toThrow(/another account/);
    expect(() => linkApple(db, a, "sub-2")).toThrow();
  });

  it("banned players stay out, and deleting needs the same Apple ID when there's no PIN", async () => {
    const db = setup();
    const r = await signIn(db, "sub-z");
    if (!("ticket" in r)) throw new Error("expected an unlinked sign-in");
    const id = appleCreate(db, r.ticket, "Zed", "iPhone").profile.id;
    expect(await code(confirmDelete(db, id, {}, "ip", cfg))).toBe("need_apple");
    expect(await code(confirmDelete(db, id, { token: await token("someone-else", appleNonce()) }, "ip", cfg))).toBe("apple_failed");
    await confirmDelete(db, id, { token: await token("sub-z", appleNonce()) }, "ip", cfg);
    setBanned(db, id, true);
    expect(await code(signIn(db, "sub-z"))).toBe("banned");
    deleteAccount(db, id);
    expect("ticket" in (await signIn(db, "sub-z"))).toBe(true);
  });
});

describe("the owner's report inbox", () => {
  it("is open only to the admin flag, and acting on a report clears it", () => {
    const db = setup();
    const boss = createProfile(db, "Boss", "1111", "x").profile.id;
    const rude = createProfile(db, "Rude", "2222", "x").profile.id;
    expect(isAdmin(db, boss)).toBe(false);
    db.prepare("UPDATE profiles SET is_admin = 1 WHERE id = ?").run(boss);
    expect(isAdmin(db, boss)).toBe(true);
    reportPlayer(db, boss, rude, "Name");
    expect(openReports(db)).toMatchObject([{ id: rude, name: "Rude", reasons: "Name", count: 1 }]);
    resolveReport(db, rude, "name");
    expect(openReports(db)).toEqual([]);
    expect(getProfile(db, rude)!.name).not.toBe("Rude");
    reportPlayer(db, boss, rude, "Behavior");
    resolveReport(db, rude, "ban");
    expect(() => loginWithPin(db, "Rude", "2222", "x", "ip")).toThrow(/suspended/);
  });
});

describe("moderating a renamed player", () => {
  it("resets the name people see, keeps their sign-in, and fully removes the picture", () => {
    const db = setup();
    const boss = createProfile(db, "Boss", "1111", "x").profile.id;
    const id = createProfile(db, "Sam", "2222", "x").profile.id;
    renameProfile(db, id, "Something Rude");
    setAvatar(db, id, "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64"));
    reportPlayer(db, boss, id, "Name");
    expect(openReports(db)[0].name).toBe("Something Rude");
    resolveReport(db, id, "picture");
    expect(getAvatar(db, id)).toBeFalsy();
    expect(db.prepare("SELECT avatar_at FROM profiles WHERE id = ?").get(id)).toMatchObject({ avatar_at: null });
    reportPlayer(db, boss, id, "Name");
    resolveReport(db, id, "name");
    expect(getProfile(db, id)!.name).toBe(`Player ${id.slice(0, 6)}`);
    expect(loginWithPin(db, "Sam", "2222", "x", "ip").profile.id).toBe(id);
  });

  it("lets many Apple-only players exist side by side", async () => {
    const db = setup();
    for (const n of ["one", "two", "three"]) {
      const r = await signIn(db, `sub-${n}`);
      if (!("ticket" in r)) throw new Error("expected a ticket");
      appleCreate(db, r.ticket, n, "iPhone");
    }
    expect(db.prepare("SELECT COUNT(*) n FROM apple_ids").get()).toMatchObject({ n: 3 });
  });
});
