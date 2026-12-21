import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { PIN_MAX_FAILURES, authenticate, createProfile, loginWithPin, lookupPlayer } from "./profiles.ts";

const setup = () => {
  const db = openDb(":memory:");
  const josh = createProfile(db, "Josh", "4821", "PC");
  return { db, josh };
};
const fail = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "no error";
};

describe("name + PIN accounts", () => {
  it("names are unique regardless of case", () => {
    const { db } = setup();
    expect(fail(() => createProfile(db, "josh", "1111", "phone"))).toBe("name_taken");
    expect(lookupPlayer(db, "JOSH")).toEqual({ exists: true, name: "Josh", hasPin: true });
    expect(lookupPlayer(db, "Amy").exists).toBe(false);
  });

  it("signs in on a new device with the right PIN, and the old device stays signed in", () => {
    const { db, josh } = setup();
    const phone = loginWithPin(db, "josh", "4821", "iPhone", "10.0.0.2");
    expect(phone.profile.id).toBe(josh.profile.id);
    expect(authenticate(db, josh.profile.id, josh.token)).toBe(josh.profile.id);
    expect(authenticate(db, phone.profile.id, phone.token)).toBe(josh.profile.id);
  });

  it("wrong PINs count down, then lock only the guesser", () => {
    const { db } = setup();
    for (let i = 1; i < PIN_MAX_FAILURES; i++) expect(fail(() => loginWithPin(db, "Josh", "0000", "x", "6.6.6.6"))).toBe("wrong_pin");
    expect(fail(() => loginWithPin(db, "Josh", "0000", "x", "6.6.6.6"))).toBe("locked");
    // Even the right PIN is refused from the locked-out connection…
    expect(fail(() => loginWithPin(db, "Josh", "4821", "x", "6.6.6.6"))).toBe("locked");
    // …but the real owner, somewhere else, is not affected.
    expect(loginWithPin(db, "Josh", "4821", "iPhone", "10.0.0.2").profile.name).toBe("Josh");
  });
});

describe("display names", () => {
  it("changing your display name keeps the sign-in name, so name + PIN still works", async () => {
    const { db, josh } = setup();
    const { renameProfile, getProfile } = await import("./profiles.ts");
    renameProfile(db, josh.profile.id, "The Quizfather");
    const p = getProfile(db, josh.profile.id)!;
    expect(p.name).toBe("The Quizfather");
    expect(p.accountName).toBe("Josh");
    expect(loginWithPin(db, "josh", "4821", "phone", "10.0.0.9").profile.id).toBe(josh.profile.id);
    expect(lookupPlayer(db, "The Quizfather").exists).toBe(false);
  });
});
