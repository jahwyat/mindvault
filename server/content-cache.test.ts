import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadContentCached } from "./content.ts";

test("the content cache is reused, and rebuilt when a content file changes", () => {
  const dir = mkdtempSync(join(tmpdir(), "mv-"));
  const content = join(dir, "content");
  const cache = join(dir, "cache.json");
  cpSync("content/categories.json", join(content, "categories.json"));
  const first = loadContentCached(content, cache);
  const saved = readFileSync(cache, "utf8");
  expect(loadContentCached(content, cache)).toEqual(first);
  writeFileSync(join(content, "categories.json"), "[]");
  expect(loadContentCached(content, cache).categories).toEqual([]);
  expect(readFileSync(cache, "utf8")).not.toBe(saved);
  rmSync(dir, { recursive: true });
});
