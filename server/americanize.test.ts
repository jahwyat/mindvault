import { describe, expect, it } from "vitest";
import { americanize } from "./americanize.ts";

describe("americanize", () => {
  it("uses American spelling for ordinary words", () => {
    expect(americanize("What colour was the first stamp?")).toBe("What color was the first stamp?");
    expect(americanize("Whom did Nero succeed as emperor?")).toBe("Who did Nero succeed as emperor?");
    expect(americanize("tested poisons on whom")).toBe("tested poisons on who");
    expect(americanize("the Vostok programme, 100 metres from the theatre's centre")).toBe("the Vostok program, 100 meters from the theater's center");
    expect(americanize("a civilisation organised in defence of its honour")).toBe("a civilization organized in defense of its honor");
    expect(americanize("they travelled to the neighbouring town, his favourite")).toBe("they traveled to the neighboring town, his favorite");
    expect(americanize("analysed and centred")).toBe("analyzed and centered");
    expect(americanize("the constructor of the valueOf toString")).toBe("the constructor of the valueOf toString");
  });

  it("leaves names and look-alike words alone", () => {
    for (const s of [
      "Lady Jane Grey", "Traveller's Tales", "The Favourite (2018)", "Indian Space Research Organisation",
      "Greek Theatre of Syracuse", "Settlers from Tyre founded it.", "analysis", "emphasis", "organisms",
      "characteristic", "Jean-Baptiste", "promise", "exercise", "cancellation",
    ]) expect(americanize(s)).toBe(s);
  });
});
