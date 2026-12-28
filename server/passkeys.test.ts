import { describe, expect, it, vi } from "vitest";
import { openDb } from "./db.ts";
import { createProfile } from "./profiles.ts";
import { initPasskeys, listPasskeys, loginFinish, loginOptions, registerFinish, registerOptions, removePasskey, rpFrom } from "./passkeys.ts";

const rp = { id: "mindvault.lol", origin: "https://mindvault.lol" };
const setup = () => {
  const db = openDb(":memory:");
  initPasskeys(db);
  const josh = createProfile(db, "Josh", "4821", "PC").profile.id;
  const amy = createProfile(db, "Amy", "1111", "PC").profile.id;
  return { db, josh, amy };
};
const code = (p: Promise<unknown>) => p.then(() => "no error", (e) => (e as { code?: string }).code);
const fake = { id: "nope", rawId: "nope", type: "public-key", clientExtensionResults: {}, response: {} } as never;
const addRow = (db: ReturnType<typeof openDb>, id: string, profile: string) =>
  db.prepare("INSERT INTO passkeys (id, profile_id, public_key, counter, transports, label, created_at) VALUES (?, ?, ?, 0, '[]', 'iPhone', 1)").run(id, profile, new Uint8Array([1]));

describe("passkeys", () => {
  it("is off for a bare IP address and defaults to the dev server", () => {
    expect(rpFrom("https://mindvault.lol")).toEqual(rp);
    expect(rpFrom("http://203.0.113.5:3001")).toBeNull();
    expect(rpFrom(null)).toEqual({ id: "localhost", origin: "http://localhost:5173" });
  });

  it("asks for a face/PIN check and a passkey that can be found without typing a name", async () => {
    const { db, josh } = setup();
    addRow(db, "abc", josh);
    const o = await registerOptions(db, josh, rp);
    expect(o.rp.id).toBe("mindvault.lol");
    expect(o.user.name).toBe("Josh");
    expect(o.authenticatorSelection).toMatchObject({ authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" });
    expect(o.excludeCredentials?.map((c) => c.id)).toEqual(["abc"]);
  });

  it("a registration challenge belongs to one account and works once", async () => {
    const { db, josh, amy } = setup();
    await registerOptions(db, josh, rp);
    expect(await code(registerFinish(db, amy, fake, "x", rp))).toBe("expired");
    expect(await code(registerFinish(db, josh, fake, "x", rp))).toBe("bad_passkey");
    expect(await code(registerFinish(db, josh, fake, "x", rp))).toBe("expired");
  });

  it("sign-in challenges expire", async () => {
    const { db } = setup();
    vi.useFakeTimers();
    const { id } = await loginOptions(rp);
    vi.advanceTimersByTime(6 * 60_000);
    expect(await code(loginFinish(db, id, fake, "x", rp))).toBe("expired");
    vi.useRealTimers();
  });

  it("refuses a passkey the server doesn't know", async () => {
    const { db } = setup();
    const { id } = await loginOptions(rp);
    expect(await code(loginFinish(db, id, fake, "x", rp))).toBe("unknown_passkey");
  });

  it("only the owner can see or remove a passkey", () => {
    const { db, josh, amy } = setup();
    addRow(db, "abc", josh);
    expect(listPasskeys(db, amy)).toEqual([]);
    removePasskey(db, amy, "abc");
    expect(listPasskeys(db, josh)).toEqual([{ id: "abc", label: "iPhone", createdAt: 1 }]);
    removePasskey(db, josh, "abc");
    expect(listPasskeys(db, josh)).toEqual([]);
  });
});
